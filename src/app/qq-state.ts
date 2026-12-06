/**
 * QQ 账号状态机：把「掉线/扫码/冷却/风控」变成显式状态，供 dashboard 和自愈共用。
 * 纯函数，方便测试；文件读写由调用方负责。
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export type QqState = 'logged-in' | 'qr-pending' | 'cooling' | 'risk' | 'offline';

export interface QqStateSnapshot {
  state: QqState;
  at: string;
  reason?: string;
  /** 冷却结束时间（毫秒时间戳） */
  cooldownUntil?: number;
}

export interface QqStateInput {
  connected: boolean;
  loginNeeded: boolean;
  risk: boolean;
  now: number;
  /** 最近一次被踢下线的时间，没有就不传 */
  kickedAt?: number;
  /** 冷却时长，默认 6 小时 */
  cooldownMs?: number;
}

export function resolveQqState(input: QqStateInput): QqStateSnapshot {
  const at = new Date(input.now).toISOString();
  if (input.connected) return { state: 'logged-in', at };
  if (input.risk) return { state: 'risk', at, reason: '账号被风控' };
  const cooldownMs = input.cooldownMs ?? 6 * 3_600_000;
  if (input.kickedAt !== undefined && input.now - input.kickedAt < cooldownMs) {
    return {
      state: 'cooling',
      at,
      reason: '刚被踢下线，冷却中',
      cooldownUntil: input.kickedAt + cooldownMs,
    };
  }
  if (input.loginNeeded) return { state: 'qr-pending', at, reason: '等待扫码' };
  return { state: 'offline', at, reason: '未连接' };
}

/** 读 net-heal/dashboard 共享的状态文件；没有或坏掉返回 undefined。 */
export async function readQqState(root: string): Promise<QqStateSnapshot | undefined> {
  try {
    const raw = JSON.parse(await readFile(join(root, 'data', 'qq-state.json'), 'utf8')) as unknown;
    if (typeof raw !== 'object' || raw === null) return undefined;
    const record = raw as Partial<QqStateSnapshot>;
    if (record.state === undefined || typeof record.at !== 'string') return undefined;
    return record as QqStateSnapshot;
  } catch {
    return undefined;
  }
}
