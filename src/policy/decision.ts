/**
 * 判断对象（领域层）：Agent 每次「说 / 不说 / 推迟 / 离开」都产出它。
 * 放在 policy 层，策略引擎可以直接返回；app/decision.ts 再做中文解释与聚合。
 */
import type { Capability } from '../core/types.js';
import type { DecisionContext, ModelTier, RouteDecision } from './types.js';

export type DecisionAction = 'speak' | 'ignore' | 'defer' | 'leave';

export type DecisionSource =
  | 'policy' // 策略引擎：峰谷/被叫/白名单/预算
  | 'humanize' // 拟人化：故意漏回
  | 'schedule' // 作息：离线/上班/潜水/人不在
  | 'safety' // 安全边界：陌生人/白名单/指令权限
  | 'governor' // 风控暂停
  | 'command'; // 主人指令

export interface Decision {
  action: DecisionAction;
  /** 机器可读原因码（见 decision-text 的中文映射） */
  reason: string;
  source: DecisionSource;
  /** 0–1，越低越像「随手掷骰子」 */
  confidence: number;
  at: string;
  chatId: string;
  capability?: Capability;
  messageId?: string;
  /** 说的时候用哪档模型、多少 token 预算 */
  tier?: ModelTier;
  budgetTokens?: number;
  /** 输出长度要求：brief = 这条只想要短答 */
  style?: 'brief' | 'normal';
  /** 推迟/沉默的失效时间，过期后不该再补 */
  expiresAt?: string;
  /** 决策时的时段/价格环境 */
  context?: DecisionContext;
  evidence?: Record<string, string | number | boolean>;
}

export interface DecisionInput {
  action: DecisionAction;
  reason: string;
  source: DecisionSource;
  chatId: string;
  confidence?: number;
  at?: string;
  capability?: Capability;
  messageId?: string;
  tier?: ModelTier;
  budgetTokens?: number;
  style?: 'brief' | 'normal';
  expiresAt?: string;
  context?: DecisionContext;
  evidence?: Record<string, string | number | boolean>;
}

export function decide(input: DecisionInput): Decision {
  const confidence = Math.max(0, Math.min(1, input.confidence ?? 0.8));
  const decision: Decision = {
    action: input.action,
    reason: input.reason,
    source: input.source,
    confidence: Math.round(confidence * 100) / 100,
    at: input.at ?? new Date().toISOString(),
    chatId: input.chatId,
  };
  if (input.capability !== undefined) decision.capability = input.capability;
  if (input.messageId !== undefined) decision.messageId = input.messageId;
  if (input.tier !== undefined) decision.tier = input.tier;
  if (input.budgetTokens !== undefined) decision.budgetTokens = input.budgetTokens;
  if (input.style !== undefined) decision.style = input.style;
  if (input.expiresAt !== undefined) decision.expiresAt = input.expiresAt;
  if (input.context !== undefined) decision.context = input.context;
  if (input.evidence !== undefined) decision.evidence = input.evidence;
  return decision;
}

/** 原因码 → 默认把握；策略层的「没掷中」天然低把握。 */
export function confidenceFor(reason: string): number {
  if (reason.endsWith('-miss') || reason === 'casual-miss' || reason === 'missed') return 0.5;
  if (reason === 'budget-exhausted' || reason === 'stranger-blocked' || reason === 'group-not-allowed') return 0.99;
  if (reason === 'quiet-hours' || reason === 'offline-hours' || reason === 'work-hours' || reason === 'away') return 0.95;
  return 0.85;
}

/** 把策略引擎内部的 RouteDecision 适配成统一 Decision。 */
export function fromRoute(
  route: RouteDecision,
  base: { chatId: string; capability?: Capability; messageId?: string },
): Decision {
  return decide({
    action: route.action === 'model' ? 'speak' : 'ignore',
    reason: route.reason,
    source: 'policy',
    chatId: base.chatId,
    ...(base.capability !== undefined ? { capability: base.capability } : {}),
    ...(base.messageId !== undefined ? { messageId: base.messageId } : {}),
    ...(route.tier !== undefined ? { tier: route.tier } : {}),
    budgetTokens: route.budgetTokens,
    confidence: confidenceFor(route.reason),
    ...(route.context !== undefined ? { context: route.context } : {}),
  });
}
