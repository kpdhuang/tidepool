import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ExecFn } from './collect.js';

export interface RiskSnapshot {
  paused: boolean;
  pausedReason: string;
  sentToday: number;
  dailyCap: number;
  failures: number;
  coolMinutes: number;
  reconnectsLastHour: number;
  flags: { flapping: boolean; risk: boolean };
}

async function fresh(file: string, ttlMs: number, now: number): Promise<boolean> {
  try {
    const info = await stat(file);
    return now - info.mtimeMs < ttlMs;
  } catch {
    return false;
  }
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

/** 风控状态：给仪表盘一块看得懂的灯。 */
export async function collectRisk(deps: {
  root: string;
  exec: ExecFn;
  now?: () => Date;
}): Promise<RiskSnapshot> {
  const now = (deps.now ?? (() => new Date()))().getTime();
  const data = join(deps.root, 'data');
  const state = await readJson<{ count?: number }>(join(data, 'send-state.json'));
  const health = await readJson<{ failures?: number; coolUntil?: number }>(join(data, 'send-health.json'));
  const flapping = await fresh(join(data, 'qq-flapping'), 6 * 3_600_000, now);
  const risk = await fresh(join(data, 'qq-risk-controlled'), 6 * 3_600_000, now);
  const coolUntil = Number(health?.coolUntil ?? 0);

  let reconnects = 0;
  try {
    const { stdout } = await deps.exec('journalctl', ['-u', 'tidepool', '--since', '-1h', '--no-pager']);
    reconnects = (stdout.match(/\[onebot\] closed/g) ?? []).length;
  } catch {
    reconnects = 0;
  }

  const reasons: string[] = [];
  if (risk) reasons.push('账号被风控');
  if (flapping) reasons.push('会话频繁掉线');
  if (coolUntil > now) reasons.push('发送连续失败冷却中');
  if (reconnects >= 2) reasons.push('近 1 小时重连 ≥2 次');

  return {
    paused: reasons.length > 0,
    pausedReason: reasons.join('，'),
    sentToday: Number(state?.count ?? 0),
    dailyCap: 150,
    failures: Number(health?.failures ?? 0),
    coolMinutes: coolUntil > now ? Math.ceil((coolUntil - now) / 60_000) : 0,
    reconnectsLastHour: reconnects,
    flags: { flapping, risk },
  };
}
