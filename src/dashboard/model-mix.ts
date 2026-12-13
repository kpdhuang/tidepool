import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dayKey } from '../core/time.js';
import type { ModelRoutingConfig } from '../policy/types.js';
import { readNeedLevel } from '../app/need-level.js';

/** 今日模型分布：只读本地事件与路由状态，不碰网络，面板挂了也不影响聊天。 */
export interface ModelMixRow {
  model: string;
  tier: string;
  turns: number;
  costCny: number;
  promptTokens: number;
  completionTokens: number;
}

export interface ModelMixSummary {
  generatedAt: string;
  day: string;
  rows: ModelMixRow[];
  total: { turns: number; costCny: number };
  /** 当前需求档位（省钱/标准/认真） */
  needLevel: string;
  quota?: { strongCalls: number; strongLimit: number; strongCostCny: number; strongCostCapCny: number };
}

interface TurnEvent {
  type?: string;
  at?: string;
  tier?: string;
  model?: string;
  costCny?: number;
  promptTokens?: number;
  completionTokens?: number;
}

const TIER_LABEL: Record<string, string> = {
  fast: '便宜档',
  strong: '强档',
  local: '本地',
};

export async function collectModelMix(root: string): Promise<ModelMixSummary> {
  const now = new Date();
  const today = dayKey(now);
  const rows = new Map<string, ModelMixRow>();
  try {
    const raw = await readFile(join(root, 'data', 'events.jsonl'), 'utf8');
    for (const line of raw.split('\n')) {
      if (line.trim().length === 0) continue;
      let event: TurnEvent;
      try {
        event = JSON.parse(line) as TurnEvent;
      } catch {
        continue;
      }
      if (event.type !== 'turn' || typeof event.at !== 'string') continue;
      const at = new Date(event.at);
      if (Number.isNaN(at.getTime()) || dayKey(at) !== today) continue;
      const tier = event.tier ?? 'fast';
      const model = event.model ?? '未知';
      const key = `${tier}|${model}`;
      const row = rows.get(key) ?? {
        model,
        tier: TIER_LABEL[tier] ?? tier,
        turns: 0,
        costCny: 0,
        promptTokens: 0,
        completionTokens: 0,
      };
      row.turns += 1;
      row.costCny += event.costCny ?? 0;
      row.promptTokens += event.promptTokens ?? 0;
      row.completionTokens += event.completionTokens ?? 0;
      rows.set(key, row);
    }
  } catch {
    // 没有事件文件就当今天还没说话。
  }

  const list = [...rows.values()].sort((a, b) => b.costCny - a.costCny);
  const total = list.reduce(
    (sum, row) => ({ turns: sum.turns + row.turns, costCny: sum.costCny + row.costCny }),
    { turns: 0, costCny: 0 },
  );

  const quota = await readQuota(root, now);
  return {
    generatedAt: now.toISOString(),
    day: today,
    rows: list,
    total: { turns: total.turns, costCny: Math.round(total.costCny * 1e6) / 1e6 },
    needLevel: await readNeedLevel(join(root, 'data', 'need-level.json')),
    ...(quota !== undefined ? { quota } : {}),
  };
}

async function readQuota(
  root: string,
  now: Date,
): Promise<ModelMixSummary['quota']> {
  try {
    const state = JSON.parse(await readFile(join(root, 'data', 'model-router.json'), 'utf8')) as {
      day?: string;
      strongCalls?: number;
      strongCostCny?: number;
    };
    if (state.day !== dayKey(now)) return undefined;
    const config = JSON.parse(await readFile(join(root, 'config', 'tidepool.json'), 'utf8')) as {
      routing?: Partial<ModelRoutingConfig>;
    };
    const routing = config.routing ?? {};
    return {
      strongCalls: Number(state.strongCalls ?? 0),
      strongLimit: Number(routing.strongDailyLimit ?? 3),
      strongCostCny: Math.round(Number(state.strongCostCny ?? 0) * 1e6) / 1e6,
      strongCostCapCny: Number(routing.strongCostCapCny ?? 0.5),
    };
  } catch {
    return undefined;
  }
}
