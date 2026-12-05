/** 接话率报表：把 outcomes.jsonl 聚合成能直接看的数字。 */
import type { OutcomeConfidence, ReplyOutcome } from './reply-outcome.js';

export interface OutcomeChatRow {
  chatId: string;
  total: number;
  replied: number;
  rate: number;
}

export interface OutcomeHourRow {
  hour: number;
  total: number;
  replied: number;
  rate: number;
}

export interface OutcomeReport {
  total: number;
  replied: number;
  /** 被接的比例，0–1 */
  rate: number;
  /** 被接的那些里，第一条回话延迟的中位数 */
  medianLatencyMs: number | null;
  byConfidence: Record<OutcomeConfidence, number>;
  byChat: OutcomeChatRow[];
  byHour: OutcomeHourRow[];
}

const EMPTY_CONFIDENCE: Record<OutcomeConfidence, number> = {
  high: 0,
  medium: 0,
  low: 0,
  none: 0,
};

function ratio(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? null;
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return Math.round((left + right) / 2);
}

export function summarizeOutcomes(records: readonly ReplyOutcome[]): OutcomeReport {
  const byConfidence: Record<OutcomeConfidence, number> = { ...EMPTY_CONFIDENCE };
  const chats = new Map<string, { total: number; replied: number }>();
  const hours = new Map<number, { total: number; replied: number }>();
  const latencies: number[] = [];

  for (const record of records) {
    byConfidence[record.confidence] += 1;

    const chat = chats.get(record.chatId) ?? { total: 0, replied: 0 };
    chat.total += 1;
    if (record.replies > 0) chat.replied += 1;
    chats.set(record.chatId, chat);

    const hour = new Date(record.sentAt).getHours();
    if (Number.isFinite(hour)) {
      const bucket = hours.get(hour) ?? { total: 0, replied: 0 };
      bucket.total += 1;
      if (record.replies > 0) bucket.replied += 1;
      hours.set(hour, bucket);
    }

    if (record.latencyMs !== null) latencies.push(record.latencyMs);
  }

  const total = records.length;
  const replied = records.filter((record) => record.replies > 0).length;

  return {
    total,
    replied,
    rate: ratio(replied, total),
    medianLatencyMs: median(latencies),
    byConfidence,
    byChat: [...chats.entries()]
      .map(([chatId, value]) => ({
        chatId,
        total: value.total,
        replied: value.replied,
        rate: ratio(value.replied, value.total),
      }))
      .sort((a, b) => b.total - a.total),
    byHour: [...hours.entries()]
      .map(([hour, value]) => ({
        hour,
        total: value.total,
        replied: value.replied,
        rate: ratio(value.replied, value.total),
      }))
      .sort((a, b) => a.hour - b.hour),
  };
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

export function formatOutcomeReport(report: OutcomeReport, limit = 10): string {
  if (report.total === 0) return '还没有结论数据（outcomes.jsonl 是空的）。';
  const lines: string[] = [];
  lines.push(`总计 ${report.total} 次发言，被接 ${report.replied} 次（${pct(report.rate)}）`);
  if (report.medianLatencyMs !== null) {
    lines.push(`第一条接话延迟中位数：${(report.medianLatencyMs / 1000).toFixed(0)} 秒`);
  }
  lines.push('');
  lines.push('置信度分布：');
  for (const key of ['high', 'medium', 'low', 'none'] as const) {
    lines.push(`  ${key.padEnd(7)} ${String(report.byConfidence[key]).padStart(5)}`);
  }
  if (report.byChat.length > 0) {
    lines.push('');
    lines.push(`按会话（前 ${limit}）：`);
    for (const row of report.byChat.slice(0, limit)) {
      lines.push(`  ${row.chatId.padEnd(14)} ${String(row.total).padStart(4)} 次  被接 ${pct(row.rate)}`);
    }
  }
  if (report.byHour.length > 0) {
    lines.push('');
    lines.push('按小时：');
    for (const row of report.byHour) {
      lines.push(`  ${String(row.hour).padStart(2, '0')} 点  ${String(row.total).padStart(4)} 次  被接 ${pct(row.rate)}`);
    }
  }
  return lines.join('\n');
}
