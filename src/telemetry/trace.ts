import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { Usage } from '../core/types.js';

type Trace = { traceId: string; channel: 'qq'; chatType: 'private' | 'group' };
type Stage = 'qq.receive' | 'qq.policy' | 'qq.context' | 'qq.model' | 'qq.send' | 'qq.turn';
type Status = 'start' | 'ok' | 'skip' | 'error';
export type TraceRecord = Partial<Trace> & {
  v: 1;
  at: string;
  event: Stage | 'model.usage';
  status: Status;
  adapter?: 'openai';
  attempts?: number;
  promptTokens?: number;
  completionTokens?: number;
  cachedPromptTokens?: number;
  costCny?: number;
};
const store = new AsyncLocalStorage<Trace>();
const records: TraceRecord[] = [];

export function traceSnapshot(): TraceRecord[] {
  return records.map((record) => ({ ...record }));
}

function emit(fields: Omit<TraceRecord, 'v' | 'at'>): void {
  const record: TraceRecord = { v: 1, at: new Date().toISOString(), ...store.getStore(), ...fields };
  records.push(record);
  if (records.length > 500) records.shift();
  try {
    console.log(JSON.stringify(record));
  } catch {
    // Logging must not change delivery or model outcomes.
  }
}

export function traceQQ<T>(chatType: Trace['chatType'], run: () => T): T {
  return store.run({ traceId: randomUUID(), channel: 'qq', chatType: chatType === 'group' ? 'group' : 'private' }, () => {
    traceStage('qq.receive', 'ok');
    return run();
  });
}

export function traceStage(event: Stage, status: Status): void {
  if (store.getStore() !== undefined) emit({ event, status });
}

export async function traceOperation<T>(event: Stage, run: () => T | Promise<T>): Promise<T> {
  traceStage(event, 'start');
  try {
    const result = await run();
    traceStage(event, 'ok');
    return result;
  } catch (error) {
    traceStage(event, 'error');
    throw error;
  }
}

export function traceModelUsage(usage: Usage, attempts: number): void {
  const numeric = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
  emit({
    event: 'model.usage', status: 'ok', adapter: 'openai', attempts,
    promptTokens: numeric(usage.promptTokens),
    completionTokens: numeric(usage.completionTokens),
    cachedPromptTokens: numeric(usage.cachedPromptTokens),
    costCny: numeric(usage.costCny),
  });
}
