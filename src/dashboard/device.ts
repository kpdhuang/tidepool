import { randomBytes } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** ESP32 等外接设备用的小接口：只读状态、最近消息，和一个发消息入口。 */

export interface DeviceMessage {
  at: string;
  from: 'owner' | 'fish';
  text: string;
}

export interface DeviceStatus {
  at: string;
  online: boolean;
  paused: boolean;
  pausedReason: string;
  todaySent: number;
  lastMessage: DeviceMessage | null;
}

const ownerCache = new Map<string, string>();

async function ownerId(root: string): Promise<string> {
  const cached = ownerCache.get(root);
  if (cached !== undefined) return cached;
  try {
    const config = JSON.parse(await readFile(join(root, 'config', 'tidepool.json'), 'utf8')) as {
      ownerIds?: string[];
    };
    const owner = config.ownerIds?.[0] ?? 'owner';
    ownerCache.set(root, owner);
    return owner;
  } catch {
    return 'owner';
  }
}

/** 设备 token：没有就生成一个（600），ESP32 用 x-device-token 头带上。 */
export async function readDeviceToken(root: string): Promise<string> {
  const file = join(root, 'data', 'device-token');
  try {
    const token = (await readFile(file, 'utf8')).trim();
    if (token.length > 0) return token;
  } catch {
    // 下面生成
  }
  const token = randomBytes(16).toString('hex');
  await mkdir(join(root, 'data'), { recursive: true });
  await writeFile(file, `${token}\n`, { mode: 0o600 });
  return token;
}

async function fresh(file: string, ttlMs: number, now: number): Promise<boolean> {
  try {
    const info = await stat(file);
    return now - info.mtimeMs < ttlMs;
  } catch {
    return false;
  }
}

export async function readRecentMessages(root: string, limit = 8): Promise<DeviceMessage[]> {
  const owner = await ownerId(root);
  try {
    const raw = JSON.parse(
      await readFile(join(root, 'data', 'recent', `${owner}.json`), 'utf8'),
    ) as Array<{ at: number; text: string; self?: boolean }>;
    return raw.slice(-Math.max(1, Math.min(20, limit))).map((line) => ({
      at: new Date(line.at).toISOString(),
      from: line.self === true ? 'fish' : 'owner',
      text: line.text,
    }));
  } catch {
    return [];
  }
}

export async function readDeviceStatus(root: string, now = Date.now()): Promise<DeviceStatus> {
  const paused = await fresh(join(root, 'data', 'login-paused'), 365 * 24 * 3_600_000, now);
  const flapping = await fresh(join(root, 'data', 'qq-flapping'), 6 * 3_600_000, now);
  const risk = await fresh(join(root, 'data', 'qq-risk-controlled'), 6 * 3_600_000, now);
  let todaySent = 0;
  try {
    const state = JSON.parse(await readFile(join(root, 'data', 'send-state.json'), 'utf8')) as {
      count?: number;
    };
    todaySent = Number(state.count ?? 0);
  } catch {
    todaySent = 0;
  }
  const reasons: string[] = [];
  if (paused) reasons.push('登录暂停');
  if (risk) reasons.push('账号风控');
  if (flapping) reasons.push('会话掉线');
  const recent = await readRecentMessages(root, 1);
  return {
    at: new Date(now).toISOString(),
    online: reasons.length === 0,
    paused: reasons.length > 0,
    pausedReason: reasons.join('，'),
    todaySent,
    lastMessage: recent[0] ?? null,
  };
}

export async function sayThroughAgent(
  root: string,
  text: string,
  fetchImpl: typeof fetch = fetch,
  agentUrl = process.env.TIDEPOOL_AGENT_URL ?? 'http://127.0.0.1:3111/say',
): Promise<{ ok: boolean; error?: string }> {
  let token: string | undefined;
  try {
    token = (await readFile(join(root, 'data', 'panel-token'), 'utf8')).trim();
  } catch {
    token = undefined;
  }
  try {
    const response = await fetchImpl(agentUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token !== undefined ? { 'x-panel-token': token } : {}),
      },
      body: JSON.stringify({ text: text.slice(0, 300) }),
      signal: AbortSignal.timeout(10_000),
    });
    return response.ok ? { ok: true } : { ok: false, error: `agent ${response.status}` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
