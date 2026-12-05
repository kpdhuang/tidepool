import { dayKey, hourInZone } from '../core/time.js';
import { explainReason } from '../app/decision-text.js';

/** 仪表盘用的纯聚合逻辑：不碰 I/O，方便单测。 */

export interface EventRow {
  type?: string;
  at?: string;
  chatId?: string;
  capability?: string;
  tier?: string;
  reason?: string;
  costCny?: number;
  promptTokens?: number;
  completionTokens?: number;
  /** 判断来源：policy/humanize/schedule/safety/governor */
  source?: string;
  /** 0–1 判断把握 */
  confidence?: number;
  /** 决策时的时段（peak/offpeak/quiet），新事件才有 */
  activity?: string;
  priceLabel?: string;
  multiplier?: number;
}

export interface AuditRow {
  at?: string;
  tool?: string;
  decision?: string;
  reason?: string;
  ok?: boolean;
}

export interface MemoryRow {
  id?: string;
  text?: string;
  kind?: string;
  weight?: number;
  createdAt?: string;
  status?: string;
}

export interface TimerRow {
  unit?: string;
  activates?: string;
  next?: number;
  last?: number;
}

export function parseJsonl<T>(text: string): T[] {
  const rows: T[] = [];
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    try {
      rows.push(JSON.parse(trimmed) as T);
    } catch {
      // 坏行跳过，仪表盘不能因为一行脏数据挂掉
    }
  }
  return rows;
}

export function parseTimers(text: string): { unit: string; activates?: string; nextAt?: string }[] {
  let rows: TimerRow[] = [];
  try {
    const parsed = JSON.parse(text) as unknown;
    if (Array.isArray(parsed)) rows = parsed as TimerRow[];
  } catch {
    return [];
  }
  return rows
    .filter((row) => typeof row.unit === 'string' && row.unit.startsWith('tidepool-'))
    .map((row) => ({
      unit: row.unit as string,
      activates: row.activates,
      nextAt:
        typeof row.next === 'number' && row.next > 0
          ? new Date(row.next / 1000).toISOString()
          : undefined,
    }))
    .sort((a, b) => (a.nextAt ?? '9999').localeCompare(b.nextAt ?? '9999'));
}

export interface EventSummary {
  date: string;
  costCny: number;
  budgetCny: number;
  budgetPct: number;
  turns: number;
  ignores: number;
  ops: number;
  proactive: number;
  tokens: { prompt: number; completion: number };
  byReason: { reason: string; label: string; count: number }[];
  byTier: { tier: string; count: number }[];
  hourly: number[];
  recent: {
    at: string;
    type: string;
    chatId?: string;
    reason?: string;
    reasonText?: string;
    activity?: string;
    tier?: string;
    costCny: number;
  }[];
}

export function summarizeEvents(
  events: readonly EventRow[],
  now: Date,
  budgetCny: number,
): EventSummary {
  const today = dayKey(now);
  const valid = events.filter(
    (event): event is EventRow & { at: string } =>
      typeof event.at === 'string' && Number.isFinite(Date.parse(event.at)),
  );

  const isToday = (at: string): boolean => dayKey(new Date(at)) === today;
  const todayEvents = valid.filter((event) => isToday(event.at));
  const turns = todayEvents.filter((event) => event.type === 'turn');

  const costCny = turns.reduce((sum, event) => sum + (event.costCny ?? 0), 0);
  const prompt = turns.reduce((sum, event) => sum + (event.promptTokens ?? 0), 0);
  const completion = turns.reduce((sum, event) => sum + (event.completionTokens ?? 0), 0);

  const reasonCounts = new Map<string, number>();
  for (const event of todayEvents) {
    const reason = event.reason ?? '(unknown)';
    reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
  }

  const tierCounts = new Map<string, number>();
  for (const event of turns) {
    const tier = event.tier ?? '(unknown)';
    tierCounts.set(tier, (tierCounts.get(tier) ?? 0) + 1);
  }

  const hourly = Array.from({ length: 24 }, () => 0);
  const dayAgo = now.getTime() - 24 * 3_600_000;
  for (const event of valid) {
    if (event.type !== 'turn') continue;
    if (Date.parse(event.at) < dayAgo) continue;
    const hour = hourInZone(new Date(event.at));
    hourly[hour] = (hourly[hour] ?? 0) + 1;
  }

  const recent = [...valid]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 20)
    .map((event) => ({
      at: event.at,
      type: event.type ?? '?',
      chatId: event.chatId,
      reason: event.reason,
      reasonText: explainReason(event.reason).label,
      activity: event.activity,
      tier: event.tier,
      costCny: event.costCny ?? 0,
    }));

  return {
    date: today,
    costCny,
    budgetCny,
    budgetPct: budgetCny > 0 ? Math.min(100, (costCny / budgetCny) * 100) : 0,
    turns: turns.length,
    ignores: todayEvents.filter((event) => event.type === 'ignore').length,
    ops: todayEvents.filter((event) => event.type === 'ops').length,
    proactive: todayEvents.filter((event) => event.type === 'proactive').length,
    tokens: { prompt, completion },
    byReason: [...reasonCounts.entries()]
      .map(([reason, count]) => ({ reason, label: explainReason(reason).label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    byTier: [...tierCounts.entries()]
      .map(([tier, count]) => ({ tier, count }))
      .sort((a, b) => b.count - a.count),
    hourly,
    recent,
  };
}

export interface MemorySummary {
  total: number;
  byKind: { kind: string; count: number }[];
  avgWeight: number;
  recent: { text: string; kind: string; weight: number; createdAt?: string }[];
}

export function summarizeMemory(rows: readonly MemoryRow[]): MemorySummary {
  const active = rows.filter((row) => row.status !== 'archived');
  const counts = new Map<string, number>();
  for (const row of active) {
    const kind = row.kind ?? 'unknown';
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const weights = active
    .map((row) => row.weight ?? 0)
    .filter((weight) => Number.isFinite(weight));

  const recent = [...active]
    .filter((row) => typeof row.createdAt === 'string')
    .sort((a, b) => Date.parse(b.createdAt as string) - Date.parse(a.createdAt as string))
    .slice(0, 5)
    .map((row) => ({
      text: (row.text ?? '').replace(/\s+/g, ' ').slice(0, 90),
      kind: row.kind ?? 'unknown',
      weight: row.weight ?? 0,
      createdAt: row.createdAt,
    }));

  return {
    total: active.length,
    byKind: [...counts.entries()]
      .map(([kind, count]) => ({ kind, count }))
      .sort((a, b) => b.count - a.count),
    avgWeight:
      weights.length > 0 ? weights.reduce((sum, weight) => sum + weight, 0) / weights.length : 0,
    recent,
  };
}

export interface AuditSummary {
  deniedToday: number;
  totalToday: number;
  recentDenied: { at: string; tool: string; reason: string }[];
}

export function summarizeAudit(rows: readonly AuditRow[], now: Date): AuditSummary {
  const today = dayKey(now);
  const valid = rows.filter(
    (row): row is AuditRow & { at: string } =>
      typeof row.at === 'string' && Number.isFinite(Date.parse(row.at)),
  );
  const todayRows = valid.filter((row) => dayKey(new Date(row.at)) === today);
  const denied = todayRows.filter((row) => row.decision === 'deny');

  return {
    deniedToday: denied.length,
    totalToday: todayRows.length,
    recentDenied: [...denied]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 5)
      .map((row) => ({
        at: row.at,
        tool: row.tool ?? '?',
        reason: row.reason ?? '',
      })),
  };
}
