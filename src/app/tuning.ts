import type { AgentEvent } from './event-store.js';
import type { ReplyOutcome } from './reply-outcome.js';

/** 自优化闭环：读最近 7 天的决策/结果，给下一轮参数一个**有界**的建议。 */

export interface TuningCurrent {
  followUpProbability: number;
  maxEngagedTurns: number;
  followUpMs: number;
}

export interface TuningOverrides {
  followUpProbability?: number;
  maxEngagedTurns?: number;
  followUpMs?: number;
}

export interface TuningMetrics {
  windowDays: number;
  events: number;
  follow: number;
  followMiss: number;
  closed: number;
  outcomes: number;
  outcomeNoneRate: number;
}

export interface TuningResult {
  metrics: TuningMetrics;
  overrides: TuningOverrides;
  notes: string[];
}

const DAY = 24 * 3_600_000;

export function computeTuning(input: {
  events: readonly AgentEvent[];
  outcomes: readonly ReplyOutcome[];
  current: TuningCurrent;
  now: Date;
  windowDays?: number;
}): TuningResult {
  const days = input.windowDays ?? 7;
  const since = input.now.getTime() - days * DAY;
  const events = input.events.filter((event) => Date.parse(event.at) >= since);
  const outcomes = input.outcomes.filter((outcome) => Date.parse(outcome.at) >= since);

  const count = (reason: string): number => events.filter((event) => event.reason === reason).length;
  const follow = count('topic-follow') + count('owner-followup');
  const followMiss = count('topic-follow-miss');
  const closed = count('topic-closed');
  const noneRate = outcomes.length === 0
    ? 0
    : outcomes.filter((outcome) => outcome.confidence === 'none').length / outcomes.length;

  const notes: string[] = [];
  const overrides: TuningOverrides = {};
  let probability = input.current.followUpProbability;
  let turns = input.current.maxEngagedTurns;
  let windowMs = input.current.followUpMs;

  const attempts = follow + followMiss;
  if (attempts >= 20) {
    const missRatio = followMiss / attempts;
    if (missRatio > 0.4) {
      probability = Math.min(0.95, Math.round((probability + 0.1) * 100) / 100);
      notes.push(`跟话命中率低（miss ${(missRatio * 100).toFixed(0)}%），跟随概率 → ${probability}`);
    } else if (missRatio < 0.15 && probability > 0.5) {
      probability = Math.max(0.5, Math.round((probability - 0.05) * 100) / 100);
      notes.push(`跟话命中率足够（miss ${(missRatio * 100).toFixed(0)}%），跟随概率 → ${probability}`);
    }
  } else {
    notes.push(`跟话样本不足（${attempts} 次），本轮不动跟随概率`);
  }

  if (closed > 0 && closed >= Math.max(2, follow * 0.5) && turns < 14) {
    turns += 2;
    notes.push(`话题收尾偏多（${closed} 次），最大轮数 → ${turns}`);
  }

  if (outcomes.length >= 30 && noneRate > 0.6) {
    windowMs = Math.max(120_000, windowMs - 60_000);
    notes.push(`说完没人接的比例高（${(noneRate * 100).toFixed(0)}%），话题窗口 → ${Math.round(windowMs / 1000)}s`);
  }

  if (probability !== input.current.followUpProbability) overrides.followUpProbability = probability;
  if (turns !== input.current.maxEngagedTurns) overrides.maxEngagedTurns = turns;
  if (windowMs !== input.current.followUpMs) overrides.followUpMs = windowMs;

  return {
    metrics: {
      windowDays: days,
      events: events.length,
      follow,
      followMiss,
      closed,
      outcomes: outcomes.length,
      outcomeNoneRate: Math.round(noneRate * 100) / 100,
    },
    overrides,
    notes,
  };
}
