import { readFile, writeFile } from 'node:fs/promises';

/** 发送失败熔断：连续失败就退避，别在风控时继续撞。 */
export interface SendHealth {
  failures: number;
  coolUntil: number;
}

/** 第 1/2/3 次失败分别冷却 5 / 15 / 60 分钟。 */
export const SEND_BACKOFF_MS = [5 * 60_000, 15 * 60_000, 60 * 60_000] as const;

export async function readSendHealth(path: string): Promise<SendHealth> {
  try {
    const raw = JSON.parse(await readFile(path, 'utf8')) as Partial<SendHealth>;
    return { failures: Number(raw.failures ?? 0), coolUntil: Number(raw.coolUntil ?? 0) };
  } catch {
    return { failures: 0, coolUntil: 0 };
  }
}

export async function isSendCooling(path: string, now = Date.now()): Promise<boolean> {
  const health = await readSendHealth(path);
  return health.coolUntil > now;
}

export async function recordSendFailure(path: string, now = Date.now()): Promise<SendHealth> {
  const health = await readSendHealth(path);
  const failures = Math.min(health.failures + 1, SEND_BACKOFF_MS.length);
  const backoff = SEND_BACKOFF_MS[failures - 1] ?? SEND_BACKOFF_MS[SEND_BACKOFF_MS.length - 1] ?? 60 * 60_000;
  const next: SendHealth = { failures, coolUntil: now + backoff };
  try {
    await writeFile(path, JSON.stringify(next));
  } catch {
    // 写不了就只影响熔断，不影响主流程
  }
  return next;
}

export async function recordSendSuccess(path: string): Promise<void> {
  try {
    await writeFile(path, JSON.stringify({ failures: 0, coolUntil: 0 }));
  } catch {
    // 同上
  }
}
