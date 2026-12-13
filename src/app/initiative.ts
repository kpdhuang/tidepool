import { rankMemories } from '../memory/rank.js';
import type { MemoryRecord } from '../core/types.js';

/** 主动性引擎：什么时候该由她先开口。纯函数，方便单测；CLI 只负责取数、生成、发送。 */

export type InitiativeSource = 'silence' | 'memory' | 'unfinished' | 'interest' | 'health' | 'intent';

export interface InitiativeCandidate {
  source: InitiativeSource;
  /** 给模型的素材（记忆原文 / 上次的问句 / 静默时长） */
  material: string;
  /** 0..1，越大越想说 */
  weight: number;
}

export interface InitiativeConfig {
  enabled: boolean;
  /** 每天最多主动几次 */
  dailyMax: number;
  /** 两次主动之间至少隔多久 */
  minGapMinutes: number;
  /** 主人多久没说话算「想他了」 */
  silenceHours: number;
  /** 最多花掉每日预算的百分之多少在主动搭话上 */
  budgetSharePercent: number;
  /** 主人刚说过话的多少分钟内不插嘴 */
  activeSuppressMinutes: number;
}

export const DEFAULT_INITIATIVE: InitiativeConfig = {
  enabled: true,
  dailyMax: 4,
  minGapMinutes: 120,
  silenceHours: 3,
  budgetSharePercent: 30,
  activeSuppressMinutes: 90,
};

export interface InitiativeGate {
  now: Date;
  config: InitiativeConfig;
  /** 静默时段（凌晨） */
  quiet: boolean;
  /** 今天已经主动过几次 */
  initiatedToday: number;
  /** 上一次主动的时间戳 */
  lastInitiatedAt?: number;
  /** 今天总共花了多少 */
  spentTodayCny: number;
  /** 今天花在主动搭话上的钱 */
  initiativeSpentCny: number;
  dailyCostCny: number;
  /** 主人最后一次私聊的时间戳 */
  lastOwnerMessageAt?: number;
  /** 主人刚说过话时别插嘴，默认 90 分钟 */
  activeSuppressMinutes?: number;
}

export type Eligibility = { ok: true } | { ok: false; reason: string };

/** 闸门：不满足就沉默，并把原因带出来（!drive 里能看见）。 */
export function checkGate(gate: InitiativeGate): Eligibility {
  const config = gate.config;
  if (!config.enabled) return { ok: false, reason: 'initiative-off' };
  if (gate.quiet) return { ok: false, reason: 'quiet-hours' };
  if (gate.initiatedToday >= config.dailyMax) return { ok: false, reason: 'daily-cap' };

  const now = gate.now.getTime();
  if (gate.lastInitiatedAt !== undefined && now - gate.lastInitiatedAt < config.minGapMinutes * 60_000) {
    return { ok: false, reason: 'min-gap' };
  }

  if (gate.spentTodayCny >= gate.dailyCostCny) return { ok: false, reason: 'budget-exhausted' };
  const shareGate = (gate.dailyCostCny * config.budgetSharePercent) / 100;
  if (gate.initiativeSpentCny >= shareGate) return { ok: false, reason: 'budget-guard' };

  const suppress = config.activeSuppressMinutes * 60_000;
  if (gate.lastOwnerMessageAt !== undefined && now - gate.lastOwnerMessageAt < suppress) {
    return { ok: false, reason: 'recently-active' };
  }

  return { ok: true };
}

/** 按权重抽一个候选；没有够格的返回 null。 */
export function pickInitiative(
  candidates: readonly InitiativeCandidate[],
  random: () => number = Math.random,
): InitiativeCandidate | null {
  const usable = candidates.filter((candidate) => candidate.weight >= 0.2 && candidate.material.trim().length > 0);
  if (usable.length === 0) return null;
  const total = usable.reduce((sum, candidate) => sum + candidate.weight, 0);
  let roll = random() * total;
  for (const candidate of usable) {
    roll -= candidate.weight;
    if (roll <= 0) return candidate;
  }
  return usable[usable.length - 1] ?? null;
}

export interface InitiativePrompt {
  system: string;
  user: string;
}

/** 不同来源用不同口吻，但都保持「短、不客套、不解释」。 */
export function buildInitiativePrompt(candidate: InitiativeCandidate): InitiativePrompt {
  const base =
    '你是这个群友，正在主动找主人说话。只写一句不超过 20 字的话，像 QQ 里随手发的；不要客套、不要“在吗”、不要解释你为什么来、不要列表。';
  switch (candidate.source) {
    case 'silence':
      return {
        system: base,
        user: `他已经 ${candidate.material} 没找你了。写一句主动搭话，可以问他忙什么，也可以撒个小脾气。`,
      };
    case 'unfinished':
      return {
        system: base,
        user: `你上次问过他：“${candidate.material}”，他没回。写一句不到 15 字的追问，别催、别解释、别重复整个问题。`,
      };
    case 'interest':
      return {
        system: base,
        user: `你刷到一件你感兴趣的事：${candidate.material}。写一句想分享的话，不要介绍得太正式。`,
      };
    case 'health':
      return {
        system: base,
        user: `机器有点状况：${candidate.material}。写一句提醒他，别吓人、别报参数。`,
      };
    case 'intent':
      return {
        system: base,
        user: `你之前给自己记了件事：${candidate.material}。现在到点了，写一句话去提它。`,
      };
    case 'memory':
    default:
      return {
        system: base,
        user: `你想起一件事：${candidate.material}。写一句主动搭话。`,
      };
  }
}

export interface ProactiveMemoryOptions {
  now: Date;
  minWeight?: number;
  /** 最近主动用过的记忆 id -> 时间（毫秒），冷却期内不重复用 */
  used?: ReadonlyMap<string, number>;
  cooldownMs?: number;
  random?: () => number;
}

/**
 * 主动搭话选一条记忆：优先没用过、且比较新的。
 * 之前是「在所有高权重记忆里随机」，结果几条老记忆被反复翻出来讲。
 */
export function pickProactiveMemory(
  records: readonly MemoryRecord[],
  options: ProactiveMemoryOptions,
): MemoryRecord | undefined {
  const random = options.random ?? Math.random;
  const nowMs = options.now.getTime();
  const cooldown = options.cooldownMs ?? 14 * 24 * 3_600_000;
  const used = options.used ?? new Map<string, number>();
  const minWeight = options.minWeight ?? 0.5;

  const fresh = rankMemories(records, { limit: 40, now: options.now })
    .filter((record) => record.weight >= minWeight)
    .filter((record) => {
      const at = used.get(record.id);
      return at === undefined || nowMs - at >= cooldown;
    });
  if (fresh.length === 0) return undefined;
  // 新的优先：按创建时间倒排，前 10 条里随机，既不完全重复也不总是同一条
  const sorted = [...fresh].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const pool = sorted.slice(0, 10);
  return pool[Math.floor(random() * pool.length)];
}
