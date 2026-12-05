import { explainReason } from '../app/decision-text.js';
import { loadEventRows } from './collect.js';
import type { EventRow } from './summary.js';

export interface DecisionItem {
  at: string;
  action: 'reply' | 'silent';
  type: string;
  chatId?: string;
  reason?: string;
  /** 原因的中文短标签 */
  label: string;
  /** 一句话解释 */
  why: string;
  activity?: string;
  multiplier?: number;
  tier?: string;
  /** 判断来源（policy/humanize/schedule/safety/governor） */
  source?: string;
  /** 0–1 判断把握 */
  confidence?: number;
  costCny: number;
}

/** 只保留「她决定说话/不说话」的事件；ops 之类不算判断。 */
export function toDecision(row: EventRow): DecisionItem | null {
  if (row.type !== 'turn' && row.type !== 'ignore') return null;
  if (row.at === undefined || Number.isNaN(Date.parse(row.at))) return null;
  const reason = explainReason(row.reason);
  return {
    at: row.at,
    action: row.type === 'turn' ? 'reply' : 'silent',
    type: row.type,
    ...(row.chatId !== undefined ? { chatId: row.chatId } : {}),
    ...(row.reason !== undefined ? { reason: row.reason } : {}),
    label: reason.label,
    why: reason.why,
    ...(row.activity !== undefined ? { activity: row.activity } : {}),
    ...(row.multiplier !== undefined ? { multiplier: row.multiplier } : {}),
    ...(row.tier !== undefined ? { tier: row.tier } : {}),
    ...(row.source !== undefined ? { source: row.source } : {}),
    ...(row.confidence !== undefined ? { confidence: row.confidence } : {}),
    costCny: row.costCny ?? 0,
  };
}

/** 最近的判断，新的在前。 */
export function pickDecisions(rows: readonly EventRow[], limit: number): DecisionItem[] {
  const capped = Math.min(200, Math.max(1, Math.floor(limit)));
  return rows
    .map(toDecision)
    .filter((item): item is DecisionItem => item !== null)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, capped);
}

export async function loadDecisions(root: string, limit: number): Promise<DecisionItem[]> {
  return pickDecisions(await loadEventRows(root), limit);
}
