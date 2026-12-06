import type { BodyRuntime } from './body-runtime.js';
import type { QqBackend } from './qq-backend.js';
import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { promisify } from 'node:util';
import { parseJsonl, parseTimers, summarizeAudit, summarizeEvents, summarizeMemory } from './summary.js';
import type { AuditRow, EventRow, MemoryRow } from './summary.js';
import type { QqSnapshot } from './qq-feed.js';

const execFileAsync = promisify(execFile);

export type ExecFn = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;

export const defaultExec: ExecFn = async (file, args) => {
  const { stdout, stderr } = await execFileAsync(file, args, {
    timeout: 4_000,
    maxBuffer: 2_000_000,
  });
  return { stdout, stderr };
};

export interface DashboardDeps {
  root?: string;
  exec?: ExecFn;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  /** 只读 QQ 聊天流（NapCat WebSocket）；不传则面板留空。 */
  qq?: { snapshot(): Promise<QqSnapshot>; sendPrivate?(text: string): Promise<boolean>; appendLocal?(text: string): void };
  /** 面板消息注入地址（默认 tidepool 的 /say），测试可覆盖 */
  agentUrl?: string;
  /** 身体运行时；不传则 /api/body/* 返回 503 */
  body?: BodyRuntime;
  /** QQ 协议端；不传默认 NapCat */
  qqBackend?: QqBackend;
}

interface RawConfig {
  model?: { model?: string };
  vision?: { provider?: string; baseUrl?: string };
  policy?: { dailyCostCny?: number; allowedGroups?: string[] };
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8');
  } catch {
    return undefined;
  }
}

async function readJson<T>(path: string): Promise<T | undefined> {
  const text = await readText(path);
  if (text === undefined) return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

async function safeExec(exec: ExecFn, file: string, args: string[]): Promise<string> {
  try {
    return (await exec(file, args)).stdout;
  } catch {
    return '';
  }
}

export interface DashboardSummary {
  generatedAt: string;
  host: { hostname: string; uptimeSec: number; load1: number; memUsedPct: number };
  config: { model: string; visionProvider: string; dailyCostCny: number; allowedGroups: number };
  services: { tidepool: string; dshWeb: string; wifi: string; qqConnections: number };
  vision: { ok: boolean; model?: string } | null;
  today: ReturnType<typeof summarizeEvents>;
  memory: ReturnType<typeof summarizeMemory>;
  audit: ReturnType<typeof summarizeAudit>;
  timers: { unit: string; activates?: string; nextAt?: string }[];
  interests: { likes: string[]; dislikes: string[]; sentToday: number; lastItem: { title: string; url: string; at?: string } | null };
  devInbox: { total: number; last: { text: string; status: string; at?: string }[] };
  proposals: number;
  health: { ok: boolean; at?: string; checks: { name: string; ok: boolean; detail: string }[] } | null;
  qq: QqSnapshot;
}

const DEFAULT_LIKES = ['科技', '编程', '游戏', '音乐', '猫', '动画'];

const memoryCache = new Map<string, { mtimeMs: number; records: MemoryRow[] }>();
const eventsCache = new Map<string, { mtimeMs: number; size: number; rows: EventRow[] }>();

/** 按 root 做短 TTL 缓存：子进程/网络探测每次轮询都跑太浪费。 */
function ttlCache<T>(ttlMs: number): (key: string, load: () => Promise<T>) => Promise<T> {
  const store = new Map<string, { at: number; value: Promise<T> }>();
  return (key, load) => {
    const hit = store.get(key);
    const now = Date.now();
    if (hit !== undefined && now - hit.at < ttlMs) return hit.value;
    const value = load();
    store.set(key, { at: now, value });
    value.catch(() => store.delete(key));
    return value;
  };
}

const timersCache = ttlCache<string>(30_000);
const servicesCache = ttlCache<string>(10_000);
const socketsCache = ttlCache<string>(10_000);
const visionCache = ttlCache<{ ok: boolean; model?: string } | null>(20_000);

/** 记忆文件很大，按 mtime 缓存，避免每 5 秒重复解析。 */
async function readMemoryRecords(root: string): Promise<MemoryRow[]> {
  const file = `${root}/data/memory.json`;
  try {
    const info = await stat(file);
    const cached = memoryCache.get(file);
    if (cached !== undefined && cached.mtimeMs === info.mtimeMs) return cached.records;
    const doc = JSON.parse(await readFile(file, 'utf8')) as { records?: MemoryRow[] };
    const records = doc.records ?? [];
    memoryCache.set(file, { mtimeMs: info.mtimeMs, records });
    return records;
  } catch {
    return [];
  }
}

/** 事件文件涨得快，但内容只在写入时变，按 mtime+size 缓存。 */
async function readEvents(file: string): Promise<EventRow[]> {
  try {
    const info = await stat(file);
    const cached = eventsCache.get(file);
    if (cached !== undefined && cached.mtimeMs === info.mtimeMs && cached.size === info.size) {
      return cached.rows;
    }
    const rows = parseJsonl<EventRow>(await readFile(file, 'utf8'));
    eventsCache.set(file, { mtimeMs: info.mtimeMs, size: info.size, rows });
    return rows;
  } catch {
    return [];
  }
}

/** 给决策时间轴用：读事件并做 mtime 缓存。 */
export async function loadEventRows(root: string): Promise<EventRow[]> {
  return readEvents(`${root}/data/events.jsonl`);
}

/** 只在没注入 exec/fetch 时用缓存（测试注入的 fake 必须每次生效）。 */
function cachedExec(exec: ExecFn, deps: DashboardDeps, cache: typeof timersCache) {
  return (file: string, args: string[]): Promise<string> => {
    if (deps.exec !== undefined) return safeExec(exec, file, args);
    return cache(`${file} ${args.join(' ')}`, () => safeExec(exec, file, args));
  };
}

export async function collectSummary(deps: DashboardDeps = {}): Promise<DashboardSummary> {
  const root = deps.root ?? process.cwd();
  const exec = deps.exec ?? defaultExec;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now?.() ?? new Date();
  const dataDir = `${root}/data`;

  const config = (await readJson<RawConfig>(`${root}/config/tidepool.json`)) ?? {};
  const dailyCostCny = config.policy?.dailyCostCny ?? 1;

  const events = await readEvents(`${dataDir}/events.jsonl`);
  const auditRows = parseJsonl<AuditRow>((await readText(`${dataDir}/audit.jsonl`)) ?? '');
  const health = await readJson<{ ok?: boolean; at?: string; checks?: { name: string; ok: boolean; detail: string }[] }>(
    `${dataDir}/reports/health-latest.json`,
  );
  const interest = await readJson<{ likes?: string[]; dislikes?: string[] }>(`${dataDir}/interests.json`);
  const curiosity = await readJson<{
    sentToday?: number;
    lastSentAt?: string;
    lastItem?: { title?: string; url?: string };
  }>(`${dataDir}/curiosity-state.json`);
  const inboxRows = parseJsonl<{ at?: string; text?: string; status?: string }>(
    (await readText(`${dataDir}/dev-inbox.jsonl`)) ?? '',
  );
  const proposalRows = parseJsonl<unknown>((await readText(`${dataDir}/proposals.jsonl`)) ?? '');

  const runCached = cachedExec(exec, deps, timersCache);
  const timerJson = await runCached('systemctl', [
    'list-timers',
    '--all',
    '--no-pager',
    '--output=json',
    'tidepool-*',
  ]);
  const timers = parseTimers(timerJson);

  const active = (
    await cachedExec(exec, deps, servicesCache)('systemctl', [
      'is-active',
      'tidepool',
      'dsh-web',
    ])
  )
    .trim()
    .split('\n');

  // wifi 不再看某个单元是否 active（单元活着 != 能上网），改用 networkd 的在线判定：
  // 断网时 networkctl 给出 offline / degraded，而不是让 wpa_supplicant 一直 active 骗人。
  // 面板判据仍是 svc.wifi === 'active'，这里把 online 映射成 active 保持接口不变。
  const onlineState =
    (await cachedExec(exec, deps, servicesCache)('networkctl', ['status', '--no-pager']))
      .match(/^Online state:\s*(\S+)/m)?.[1] ?? 'unknown';

  const connections = (await cachedExec(exec, deps, socketsCache)('ss', ['-tnH']))
    .split('\n')
    .filter((line) => line.includes(':3001') && line.includes('ESTAB')).length;

  let vision: { ok: boolean; model?: string } | null = null;
  if ((config.vision?.provider ?? 'off') !== 'off') {
    const baseUrl = config.vision?.baseUrl ?? 'http://127.0.0.1:11435';
    const probe = async (): Promise<{ ok: boolean; model?: string }> => {
      try {
        const response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/health`, {
          signal: AbortSignal.timeout(2_000),
        });
        if (!response.ok) return { ok: false };
        const body = (await response.json()) as { ok?: boolean; model?: string };
        return { ok: body.ok !== false, ...(body.model !== undefined ? { model: body.model } : {}) };
      } catch {
        return { ok: false };
      }
    };
    vision =
      deps.fetchImpl !== undefined
        ? await probe()
        : await visionCache(`vision ${baseUrl}`, probe);
  }

  const qq: QqSnapshot =
    deps.qq === undefined
      ? { connected: false, messages: [] }
      : await deps.qq.snapshot();

  const memoryRows = await readMemoryRecords(root);
  const host = {
    hostname: os.hostname(),
    uptimeSec: os.uptime(),
    load1: os.loadavg()[0] ?? 0,
    memUsedPct: os.totalmem() > 0 ? ((os.totalmem() - os.freemem()) / os.totalmem()) * 100 : 0,
  };

  return {
    generatedAt: now.toISOString(),
    host,
    config: {
      model: config.model?.model ?? 'unknown',
      visionProvider: config.vision?.provider ?? 'off',
      dailyCostCny,
      allowedGroups: config.policy?.allowedGroups?.length ?? 0,
    },
    services: {
      tidepool: active[0] ?? 'unknown',
      dshWeb: active[1] ?? 'unknown',
      wifi: onlineState === 'online' ? 'active' : onlineState,
      qqConnections: connections,
    },
    vision,
    today: summarizeEvents(events, now, dailyCostCny),
    memory: summarizeMemory(memoryRows),
    audit: summarizeAudit(auditRows, now),
    timers,
    interests: {
      likes: interest?.likes ?? DEFAULT_LIKES,
      dislikes: interest?.dislikes ?? [],
      sentToday: curiosity?.sentToday ?? 0,
      lastItem:
        typeof curiosity?.lastItem?.title === 'string'
          ? {
              title: curiosity.lastItem.title,
              url: curiosity.lastItem.url ?? '',
              at: curiosity.lastSentAt,
            }
          : null,
    },
    devInbox: {
      total: inboxRows.length,
      last: inboxRows.slice(-3).reverse().map((row) => ({
        text: (row.text ?? '').replace(/\s+/g, ' ').slice(0, 90),
        status: row.status ?? 'unknown',
        at: row.at,
      })),
    },
    proposals: proposalRows.length,
    qq,
    health:
      health === undefined
        ? null
        : {
            ok: health.ok === true,
            at: health.at,
            checks: (health.checks ?? []).map((check) => ({
              name: check.name,
              ok: check.ok === true,
              detail: check.detail,
            })),
          },
  };
}
