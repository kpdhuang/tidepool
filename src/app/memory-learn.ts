import type { Message, MemoryRecord } from '../core/types.js';
import type { StoragePort } from '../ports/storage.js';

/** 零成本的即时学习：主人明确说出的偏好/事实，直接写进长期记忆。 */
export interface LearnedFact {
  text: string;
  kind: 'preference' | 'fact';
}

const RULES: Array<{ re: RegExp; kind: 'preference' | 'fact'; build?: (match: RegExpMatchArray) => string }> = [
  { re: /(?:我|本人)(?:比较|挺|很|超|最|不太|不)?(?:喜欢|爱|讨厌|怕|习惯|受不了)([^，。！？,.!?\n]{2,24})/u, kind: 'preference' },
  { re: /记住[，,:：]?\s*([^，。！？,.!?\n]{2,40})/u, kind: 'fact' },
  { re: /以后(?:都|别|不要|就)([^，。！？,.!?\n]{2,30})/u, kind: 'preference' },
  { re: /叫我([^，。！？,.!?\n]{1,10})/u, kind: 'fact', build: (match) => `称呼：${match[1] ?? ''}` },
  { re: /我(?:是|在做|在搞)([^，。！？,.!?\n]{2,24})/u, kind: 'fact' },
];

export function normalizeFact(text: string): string {
  return text.replace(/[\s，。！？,.!?、；;:：""''（）()~～]/gu, '');
}

export function extractQuickFacts(text: string): LearnedFact[] {
  const trimmed = text.trim();
  if (trimmed.length === 0 || /[？?]$/u.test(trimmed) || trimmed.includes('吗')) return [];
  const facts: LearnedFact[] = [];
  const seen = new Set<string>();
  for (const rule of RULES) {
    const match = trimmed.match(rule.re);
    if (match === null) continue;
    const raw = rule.build !== undefined ? rule.build(match) : match[0];
    const fact = raw.trim().replace(/[。！？!?，,]+$/u, '');
    if (fact.length < 3 || fact.length > 60) continue;
    const key = normalizeFact(fact);
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({ text: fact, kind: rule.kind });
    if (facts.length >= 2) break;
  }
  return facts;
}

export async function learnFromOwnerTurn(
  storage: StoragePort,
  message: Message,
  nowIso: string,
): Promise<number> {
  if (message.chatType !== 'private') return 0;
  const facts = extractQuickFacts(message.text);
  if (facts.length === 0) return 0;
  const existing = await storage.query({ limit: 500, minWeight: 0 });
  const seen = new Set(
    existing.filter((record) => record.status === 'active').map((record) => normalizeFact(record.text).slice(0, 40)),
  );
  let added = 0;
  for (const fact of facts) {
    const key = normalizeFact(fact.text).slice(0, 40);
    if (seen.has(key)) continue;
    seen.add(key);
    const record: MemoryRecord = {
      v: 1,
      id: `learn_${Date.now().toString(36)}_${added}`,
      text: fact.text,
      kind: fact.kind,
      tags: ['owner', 'private', `chat:${message.chatId}`, 'learn', 'auto'],
      weight: fact.kind === 'preference' ? 0.82 : 0.78,
      source: 'memory-learn',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await storage.append(record);
    added += 1;
  }
  return added;
}
