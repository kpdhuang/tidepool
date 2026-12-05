import type { LedgerSummary } from '../app/cost-ledger.js';
import type { MachineProfile } from '../system/profile.js';

export interface WeeklyReportInput {
  generatedAt: Date;
  periodStart: Date;
  periodEnd: Date;
  summary: LedgerSummary;
  ignoredCount: number;
  machine?: MachineProfile;
  notes?: readonly string[];
  suggestions?: readonly string[];
}

export function isoWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

function dateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** 纯函数：输入是数据，输出是 markdown，方便测试与换模板。 */
export function buildWeeklyReport(input: WeeklyReportInput): string {
  const total = input.summary.turns + input.ignoredCount;
  const silenceRate = total === 0 ? 0 : (input.ignoredCount / total) * 100;
  const { byCapability } = input.summary;
  const week = isoWeek(input.periodEnd);

  const lines: string[] = [
    `# 潮池周报 · ${input.periodEnd.getUTCFullYear()}-W${String(week).padStart(2, '0')}`,
    '',
    `周期：${dateOnly(input.periodStart)} → ${dateOnly(input.periodEnd)}`,
    `生成：${input.generatedAt.toISOString()}`,
    '',
    '## 关键数字',
    '',
    '| 指标 | 数值 |',
    '| --- | --- |',
    `| 推理轮次 | ${input.summary.turns} |`,
    `| 沉默消息 | ${input.ignoredCount} |`,
    `| 沉默率 | ${silenceRate.toFixed(1)}% |`,
    `| 花费 | ${input.summary.costCny.toFixed(4)} 元 |`,
    `| 输入 token | ${input.summary.promptTokens} |`,
    `| 输出 token | ${input.summary.completionTokens} |`,
    '',
    '## 能力分布',
    '',
    '| 级别 | 轮次 |',
    '| --- | --- |',
    `| L0 | ${byCapability.L0} |`,
    `| L1 | ${byCapability.L1} |`,
    `| L2 | ${byCapability.L2} |`,
    `| L3 | ${byCapability.L3} |`,
  ];

  if (input.machine !== undefined) {
    const machine = input.machine;
    lines.push(
      '',
      '## 机器',
      '',
      `- 档位：${machine.tier}`,
      `- 内存：${machine.memTotalGiB} GiB`,
      `- 剩余磁盘：${machine.diskFreeGiB} GiB`,
      `- 估算电费：${machine.estimate.powerCostCnyPerYear} 元/年`,
    );
  }

  if (input.notes !== undefined && input.notes.length > 0) {
    lines.push('', '## 备注', '', ...input.notes.map((note) => `- ${note}`));
  }

  if (input.suggestions !== undefined && input.suggestions.length > 0) {
    lines.push('', '## 下周', '', ...input.suggestions.map((item) => `- ${item}`));
  }

  return `${lines.join('\n')}\n`;
}
