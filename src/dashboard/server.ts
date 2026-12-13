import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { collectSummary, type DashboardDeps, type DashboardSummary } from './collect.js';
import { collectOperationalHealth } from './operational-health.js';
import { collectModelMix, type ModelMixSummary } from './model-mix.js';
import { PAGE_HTML } from './page.js';
import { assetUrl, loadAsset, readOwnedImage, saveOwnedImage } from './asset-store.js';
import { assetPath, sniffImage } from './assets.js';
import { json, readBody, send } from './http.js';
import { countGroupMemory, loadMemoryDoc, saveMemoryDoc, searchMemory, type MemoryRow } from './memory-store.js';
import { loadDecisions } from './decisions.js';
import { collectRisk } from './risk.js';
import { runCommand } from './terminal.js';
import { defaultExec } from './collect.js';
import { isLocalHost, isLocalOrigin, isLoopbackHost } from './security.js';
import { withFileLock } from '../core/file-lock.js';
import { handleSettings } from './settings.js';
import { handleDeviceApi } from './device-api.js';
import { handleDshApi } from './dsh-api.js';
import { handleChatApi } from './chat-api.js';
import { handleBodyApi } from './body-api.js';
import { BODY_PAGE_HTML } from './page/body-page.js';
import { dshPage } from './page/dsh-page.js';

const summaryCache = new Map<string, { at: number; value: Promise<DashboardSummary> }>();
/** kiosk 每 5 秒拉一次，浏览器也可能同时开着；5 秒内复用同一份结果。 */
const SUMMARY_TTL_MS = 5_000;

/**
 * 面板每 5 秒轮询：先回上一次的结果，过期了就在后台重算。
 * `?fresh=1` 才同步等一次新数据（排查问题用）。
 */
const decisionsCache = new Map<string, { at: number; value: Promise<unknown> }>();

// 远程终端固定走 Tailscale HTTPS 入口（tailscale serve --https=8444）。
// 用请求里的 MagicDNS 名拼端口，避免写死；IP 访问时退回环境变量/默认。
function remoteTermUrl(hostHeader?: string): string {
  const configured = process.env.TIDEPOOL_TERM_REMOTE_URL?.trim();
  if (configured !== undefined && configured.length > 0) return configured;
  const host = (hostHeader ?? '').split(':')[0] ?? '';
  if (host.endsWith('.ts.net')) return `https://${host}:8444/`;
  return 'https://your-device.example-tailnet.ts.net:8444/';
}

/** 时间轴数据只读事件文件，3 秒内复用。 */
function decisionsFor(root: string, limit: number): Promise<unknown> {
  const key = `${root}:${limit}`;
  const hit = decisionsCache.get(key);
  const now = Date.now();
  if (hit !== undefined && now - hit.at < 3_000) return hit.value;
  const value = loadDecisions(root, limit).then((items) => ({ generatedAt: new Date().toISOString(), items }));
  decisionsCache.set(key, { at: now, value });
  value.catch(() => decisionsCache.delete(key));
  return value;
}

function summaryFor(deps: DashboardDeps, fresh = false): Promise<DashboardSummary> {
  const root = deps.root ?? process.cwd();
  const now = Date.now();
  const hit = summaryCache.get(root);

  const refresh = (): Promise<DashboardSummary> => {
    const value = collectSummary(deps);
    summaryCache.set(root, { at: now, value });
    value.catch(() => summaryCache.delete(root));
    return value;
  };

  if (fresh) return refresh();
  if (hit === undefined) return refresh();
  if (now - hit.at >= SUMMARY_TTL_MS) {
    // 后台刷新，这次仍返回旧值——别让面板等 200ms
    const value = collectSummary(deps);
    summaryCache.set(root, { at: now, value });
    value.catch(() => summaryCache.delete(root));
  }
  return hit.value;
}

/** 只读仪表盘 + 伙伴小屋的几个写接口（聊天发送），全部仅本机。 */
export function createDashboardServer(deps: DashboardDeps = {}): Server {
  const root = deps.root ?? process.cwd();
  let healthCache: { expires: number; value: ReturnType<typeof collectOperationalHealth> } | undefined;
  let modelMixCache: { expires: number; value: Promise<ModelMixSummary> } | undefined;

  return createServer((request, response) => {
    // 防 DNS rebinding / 跨站：只认本机 Host 与本机 Origin
    if (!isLocalHost(request.headers.host)) {
      json(response, 403, { error: 'forbidden host' });
      return;
    }
    if (request.method !== 'GET' && !isLocalOrigin(request.headers.origin)) {
      json(response, 403, { error: 'forbidden origin' });
      return;
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      send(response, 200, 'text/html; charset=utf-8', PAGE_HTML);
      return;
    }

    if (request.method === 'GET' && url.pathname === '/body') {
      send(response, 200, 'text/html; charset=utf-8', BODY_PAGE_HTML);
      return;
    }

    if (request.method === 'GET' && url.pathname === '/dsh') {
      send(response, 200, 'text/html; charset=utf-8', dshPage({
        kiosk: url.searchParams.get('kiosk') === '1',
      }));
      return;
    }

    if (request.method === 'GET' && url.pathname === '/term') {
      // 统一整页跳转：WebKitGTK 的 iframe 不绘制（DSH/ttyd 都白屏），
      // 本机直接连 127.0.0.1:7681，远程走独立的 Tailscale HTTPS 入口。
      const port = process.env.TIDEPOOL_TERM_PORT ?? '7681';
      response.writeHead(302, {
        location: isLoopbackHost(request.headers.host)
          ? `http://127.0.0.1:${port}/`
          : remoteTermUrl(request.headers.host),
        'cache-control': 'no-store',
      });
      response.end();
      return;
    }

    if (request.method === 'GET' && url.pathname === '/assets/fishy.webp') {
      readFile(assetPath(root, 'fishy.webp'))
        .then((buffer) => {
          response.writeHead(200, {
            'content-type': 'image/webp',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          });
          response.end(buffer);
        })
        .catch(() => send(response, 404, 'text/plain; charset=utf-8', 'asset not found'));
      return;
    }

    if (request.method === 'GET' && url.pathname === '/favicon.ico') {
      response.writeHead(204);
      response.end();
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/asset') {
      loadAsset(root)
        .then((meta) => json(response, 200, { url: meta === null ? null : assetUrl(meta) }))
        .catch(() => json(response, 200, { url: null }));
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/asset') {
      readBody(request, 12 * 1024 * 1024)
        .then(async (raw) => {
          let data = '';
          try {
            const body = JSON.parse(raw) as { data?: unknown };
            data = typeof body.data === 'string' ? body.data : '';
          } catch {
            json(response, 400, { ok: false, error: 'bad json' });
            return;
          }
          const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/.exec(data);
          if (match === null) {
            json(response, 400, { ok: false, error: '只支持 png/jpeg/webp/gif 的 data URL' });
            return;
          }
          const buffer = Buffer.from((match[2] ?? '').replace(/\s+/g, ''), 'base64');
          const sniffed = sniffImage(buffer);
          if (sniffed === undefined || sniffed !== match[1]) {
            json(response, 400, { ok: false, error: '文件内容不是图片或与声明格式不符' });
            return;
          }
          const meta = await saveOwnedImage(root, buffer, sniffed);
          if (meta === null) {
            json(response, 400, { ok: false, error: '图片太大或格式不支持' });
            return;
          }
          json(response, 200, { ok: true, url: assetUrl(meta) });
        })
        .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
      return;
    }

    if (request.method === 'GET' && url.pathname.startsWith('/assets/custom.')) {
      const name = url.pathname.slice('/assets/'.length);
      readOwnedImage(root, name)
        .then((buffer) => {
          if (buffer === null) {
            send(response, 404, 'text/plain; charset=utf-8', 'asset not found');
            return;
          }
          response.writeHead(200, {
            'content-type': name.endsWith('.png') ? 'image/png'
              : name.endsWith('.gif') ? 'image/gif'
                : name.endsWith('.webp') ? 'image/webp' : 'image/jpeg',
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
          });
          response.end(buffer);
        })
        .catch(() => send(response, 404, 'text/plain; charset=utf-8', 'asset not found'));
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/operational-health') {
      const now = Date.now();
      if (!healthCache || healthCache.expires <= now) {
        healthCache = { expires: now + 10_000, value: collectOperationalHealth(deps) };
      }
      healthCache.value.then(
        (health) => json(response, 200, health),
        () => json(response, 503, { error: 'operational health unavailable' }),
      );
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/model-mix') {
      const now = Date.now();
      if (!modelMixCache || modelMixCache.expires <= now) {
        modelMixCache = { expires: now + 5_000, value: collectModelMix(deps.root ?? process.cwd()) };
      }
      modelMixCache.value.then(
        (mix) => json(response, 200, mix),
        () => json(response, 503, { error: 'model mix unavailable' }),
      );
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/summary') {
      summaryFor(deps, url.searchParams.get('fresh') === '1')
        .then((summary) => json(response, 200, summary))
        .catch((error: unknown) =>
          json(response, 500, { error: error instanceof Error ? error.message : String(error) }),
        );
      return;
    }

    if (handleDeviceApi(request, response, url, { root, now: deps.now, fetchImpl: deps.fetchImpl })) return;

    if (request.method === 'POST' && url.pathname === '/api/exec') {
      const marker = request.headers['x-requested-with'];
      const origin = request.headers.origin;
      const sameOrigin = origin === undefined || /^http:\/\/127\.0\.0\.1(:\d+)?$/u.test(String(origin));
      if (marker !== 'tidepool-terminal' || !sameOrigin) {
        json(response, 403, { ok: false, error: 'forbidden' });
        return;
      }
      readBody(request, 8 * 1024)
        .then((raw) => {
          const body = JSON.parse(raw) as { cmd?: unknown };
          const cmd = typeof body.cmd === 'string' ? body.cmd.trim() : '';
          if (cmd.length === 0) {
            json(response, 400, { ok: false, error: 'empty command' });
            return;
          }
          return runCommand(deps.root ?? process.cwd(), cmd.slice(0, 2000)).then((result) => {
            json(response, 200, result);
          });
        })
        .catch((error: unknown) => json(response, 400, { ok: false, error: String(error) }));
      return;
    }

    if (handleDshApi(request, response, url, deps)) return;

    if (request.method === 'GET' && url.pathname === '/api/risk') {
      collectRisk({ root: deps.root ?? process.cwd(), exec: deps.exec ?? defaultExec, now: deps.now })
        .then((payload) => json(response, 200, payload))
        .catch((error: unknown) =>
          json(response, 500, { error: error instanceof Error ? error.message : String(error) }),
        );
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/why') {
      const asked = Number(url.searchParams.get('limit') ?? 40);
      const limit = Number.isFinite(asked) ? Math.min(100, Math.max(1, Math.floor(asked))) : 40;
      decisionsFor(deps.root ?? process.cwd(), limit)
        .then((payload) => json(response, 200, payload))
        .catch((error: unknown) =>
          json(response, 500, { error: error instanceof Error ? error.message : String(error) }),
        );
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/memory') {
      const query = url.searchParams.get('q') ?? '';
      Promise.all([searchMemory(root, query), countGroupMemory(root)])
        .then(([rows, groupsCount]) => json(response, 200, { query, count: rows.length, items: rows, groupsCount }))
        .catch((error: unknown) => json(response, 500, { error: String(error) }));
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/inbox') {
      readFile(join(root, 'data', 'dev-inbox.jsonl'), 'utf8')
        .then((raw) => {
          const items = raw
            .split('\n')
            .filter((line) => line.trim().length > 0)
            .map((line) => {
              try {
                return JSON.parse(line) as { text?: string; status?: string; at?: string };
              } catch {
                return undefined;
              }
            })
            .filter((item): item is { text?: string; status?: string; at?: string } => item !== undefined)
            .slice(-10)
            .reverse()
            .map((item) => ({
              text: (item.text ?? '').slice(0, 200),
              status: item.status ?? 'unknown',
              at: item.at,
            }));
          json(response, 200, { count: items.length, items });
        })
        .catch(() => json(response, 200, { count: 0, items: [] }));
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/tasks') {
      loadMemoryDoc(root)
        .then((doc) => {
          const items = doc.records
            .filter((row) => row.kind === 'task' && row.status !== 'archived')
            .sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0))
            .slice(0, 50)
            .map((row) => ({
              id: row.id,
              text: (row.text ?? '').slice(0, 200),
              createdAt: row.createdAt,
            }));
          json(response, 200, { count: items.length, items });
        })
        .catch((error: unknown) => json(response, 500, { error: String(error) }));
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/tasks') {
      readBody(request)
        .then(async (raw) => {
          let text = '';
          try {
            const body = JSON.parse(raw) as { text?: unknown };
            text = typeof body.text === 'string' ? body.text.trim() : '';
          } catch {
            json(response, 400, { ok: false, error: 'bad json' });
            return;
          }
          if (text.length === 0) {
            json(response, 400, { ok: false, error: '空内容' });
            return;
          }
          if (text.length > 140) {
            json(response, 400, { ok: false, error: '太长' });
            return;
          }
          let id = '';
          await withFileLock(join(root, 'data', 'memory.json'), async () => {
          const doc = await loadMemoryDoc(root);
          const now = new Date().toISOString();
          id = `task_${Date.now().toString(36)}`;
          doc.records.push({
            v: 1,
            id,
            text,
            kind: 'task',
            tags: ['task', 'owner'],
            weight: 0.8,
            source: 'dashboard:task',
            status: 'active',
            createdAt: now,
            updatedAt: now,
          } as MemoryRow);
          await saveMemoryDoc(root, doc);
          });
          json(response, 200, { ok: true, id });
        })
        .catch((error: unknown) => json(response, 500, { ok: false, error: String(error) }));
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/tasks/done') {
      readBody(request)
        .then(async (raw) => {
          let id = '';
          try {
            const body = JSON.parse(raw) as { id?: unknown };
            id = typeof body.id === 'string' ? body.id : '';
          } catch {
            json(response, 400, { ok: false, error: 'bad json' });
            return;
          }
          const done = await withFileLock(join(root, 'data', 'memory.json'), async () => {
            const doc = await loadMemoryDoc(root);
            const row = doc.records.find((item) => item.id === id && item.kind === 'task');
            if (row === undefined) return false;
            row.status = 'archived';
            row.updatedAt = new Date().toISOString();
            await saveMemoryDoc(root, doc);
            return true;
          });
          if (!done) {
            json(response, 404, { ok: false, error: '没找到这条交代' });
            return;
          }
          json(response, 200, { ok: true });
        })
        .catch((error: unknown) => json(response, 500, { ok: false, error: String(error) }));
      return;
    }

    if (request.method === 'GET' && url.pathname === '/api/companion') {
      summaryFor(deps)
        .then((summary) => {
          const online = summary.services.tidepool === 'active' && summary.services.qqConnections > 0;
          const lastAt = summary.today.recent[0]?.at;
          const idleMinutes =
            lastAt === undefined ? 999 : (Date.now() - Date.parse(lastAt)) / 60_000;
          const status = !online
            ? '离线'
            : idleMinutes < 3
              ? '在陪你'
              : idleMinutes < 30
                ? '在发呆'
                : '打盹中';
          json(response, 200, {
            online,
            status,
            greeting: summary.today.turns > 0 ? '今天聊过 ' + summary.today.turns + ' 次了' : '还没聊过',
            budgetPct: summary.today.budgetPct,
            costCny: summary.today.costCny,
            budgetCny: summary.today.budgetCny,
            turns: summary.today.turns,
            memoryTotal: summary.memory.total,
            lastChatAt: lastAt,
            qq: { connected: summary.qq.connected, count: summary.qq.messages.length },
          });
        })
        .catch((error: unknown) => json(response, 500, { error: String(error) }));
      return;
    }

    if (handleChatApi(request, response, url, { root, agentUrl: deps.agentUrl, qq: deps.qq })) return;
    if (handleBodyApi(request, response, url, deps.body)) return;

    if (handleSettings(request, response, url, deps)) return;

    if (request.method !== 'GET') {
      json(response, 405, { error: 'method not allowed' });
      return;
    }

    json(response, 404, { error: 'not found' });
  });
}
