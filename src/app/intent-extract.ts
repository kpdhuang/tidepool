import { readFile, writeFile } from 'node:fs/promises';
import type { ModelPort } from '../ports/model.js';
import type { IntentStore } from './intents.js';

interface ExtractState {
  lastAt: number;
}

/**
 * 私聊结束后，偶尔抽一条「以后要做的事」。
 * 6 小时最多抽一次、每次最多 80 token，避免把便宜的好处吃掉。
 */
export async function maybeExtractIntent(input: {
  model: ModelPort;
  ownerText: string;
  replyText: string;
  store: IntentStore;
  statePath?: string;
  now?: Date;
  intervalHours?: number;
}): Promise<{ intent: string; dueAt: string } | null> {
  const now = input.now ?? new Date();
  const statePath = input.statePath ?? 'data/intent-state.json';
  const interval = (input.intervalHours ?? 6) * 3_600_000;
  let state: ExtractState = { lastAt: 0 };
  try {
    state = JSON.parse(await readFile(statePath, 'utf8')) as ExtractState;
  } catch {
    // 第一次
  }
  if (now.getTime() - state.lastAt < interval) return null;

  const prompt = `对话：主人说「${input.ownerText.slice(0, 200)}」，你回「${input.replyText.slice(0, 200)}」。
如果这里有值得"以后主动问他"的具体事（比如他提到要做的项目、要看的病、要决定的事），输出 JSON：{"intent":"一句话","dueInHours":数字}。
否则输出 {"intent":""}。只输出 JSON。`;
  const result = await input.model.complete({
    messages: [{ role: 'system', content: '你只输出 JSON，不要解释。' }, { role: 'user', content: prompt }],
    budgetTokens: 80,
    capability: 'L2',
  });
  state.lastAt = now.getTime();
  await writeFile(statePath, JSON.stringify(state)).catch(() => undefined);

  let parsed: { intent?: unknown; dueInHours?: unknown };
  try {
    parsed = JSON.parse(result.text.replace(/```json|```/g, '').trim()) as typeof parsed;
  } catch {
    return null;
  }
  const text = typeof parsed.intent === 'string' ? parsed.intent.trim() : '';
  if (text.length === 0) return null;
  const hours = typeof parsed.dueInHours === 'number' && Number.isFinite(parsed.dueInHours) ? parsed.dueInHours : 12;
  const dueAt = new Date(now.getTime() + Math.min(72, Math.max(1, hours)) * 3_600_000);
  await input.store.add(text, dueAt);
  return { intent: text, dueAt: dueAt.toISOString() };
}
