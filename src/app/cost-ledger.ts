import type { Capability, Turn } from '../core/types.js';
import type { LedgerSnapshot } from './ledger-snapshot.js';
import { dayKey } from '../core/time.js';

export interface LedgerSummary {
  turns: number;
  costCny: number;
  promptTokens: number;
  completionTokens: number;
  byCapability: Record<Capability, number>;
}

/** 记账：所有推理轮次都落在这里，路由靠它判断是否超预算。 */
export class CostLedger {
  private readonly entries: Turn[] = [];
  private readonly seeded = new Map<string, number>();

  record(turn: Turn): void {
    this.entries.push(turn);
  }

  /** 启动时从事件日志恢复当天已花成本，避免重启后预算清零。 */
  seedSpent(day: Date, amount: number): void {
    const key = dayKey(day);
    this.seeded.set(key, (this.seeded.get(key) ?? 0) + amount);
  }

  snapshot(): LedgerSnapshot {
    return { v: 1, turns: [...this.entries] };
  }

  static fromSnapshot(snapshot: LedgerSnapshot): CostLedger {
    if (snapshot.v !== 1 || !Array.isArray(snapshot.turns)) {
      throw new Error('账本快照格式非法');
    }
    const ledger = new CostLedger();
    for (const turn of snapshot.turns) ledger.record(turn);
    return ledger;
  }

  get all(): readonly Turn[] {
    return this.entries;
  }

  totalCostCny(): number {
    return this.entries.reduce((sum, t) => sum + t.usage.costCny, 0);
  }

  spentOn(day: Date): number {
    const key = dayKey(day);
    const recorded = this.entries
      .filter((t) => dayKey(new Date(t.endedAt)) === key)
      .reduce((sum, t) => sum + t.usage.costCny, 0);
    return (this.seeded.get(key) ?? 0) + recorded;
  }

  summary(): LedgerSummary {
    const byCapability: Record<Capability, number> = { L0: 0, L1: 0, L2: 0, L3: 0 };
    let promptTokens = 0;
    let completionTokens = 0;
    let costCny = 0;
    for (const turn of this.entries) {
      byCapability[turn.capability] += 1;
      promptTokens += turn.usage.promptTokens;
      completionTokens += turn.usage.completionTokens;
      costCny += turn.usage.costCny;
    }
    return {
      turns: this.entries.length,
      costCny,
      promptTokens,
      completionTokens,
      byCapability,
    };
  }
}
