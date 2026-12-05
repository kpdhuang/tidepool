/** 判断落账：把一次沉默写成 Decision、事件和沉默观测，Agent 只负责调用。 */
import type { Message } from '../core/types.js';
import type { DecisionContext } from '../policy/types.js';
import { decide, type Decision, type DecisionAction, type DecisionSource } from './decision.js';
import type { EventStore } from './event-store.js';
import type { SilenceOutcomeTracker } from './silence-outcome.js';

export interface JournalDeps {
  events?: EventStore;
  silenceOutcomes?: SilenceOutcomeTracker;
}

export interface IgnoreInput {
  reason: string;
  source: DecisionSource;
  action?: DecisionAction;
  confidence?: number;
  expiresAt?: string;
  context?: DecisionContext;
  evidence?: Record<string, string | number | boolean>;
}

export async function recordIgnoreDecision(
  deps: JournalDeps,
  message: Message,
  input: IgnoreInput,
): Promise<Decision> {
  const decision = decide({
    action: input.action ?? 'ignore',
    chatId: message.chatId,
    reason: input.reason,
    source: input.source,
    ...(input.confidence !== undefined ? { confidence: input.confidence } : {}),
    ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
    ...(input.context !== undefined ? { context: input.context } : {}),
    ...(input.evidence !== undefined ? { evidence: input.evidence } : {}),
  });

  deps.silenceOutcomes?.recordSilence({
    chatId: message.chatId,
    chatType: message.chatType,
    reason: decision.reason,
    source: decision.source,
    text: message.text,
  });

  if (deps.events !== undefined) {
    try {
      await deps.events.append({
        type: 'ignore',
        chatId: message.chatId,
        reason: decision.reason,
        action: decision.action,
        source: decision.source,
        confidence: decision.confidence,
        ...(decision.expiresAt !== undefined ? { expiresAt: decision.expiresAt } : {}),
        ...(input.context !== undefined
          ? { activity: input.context.activity, priceLabel: input.context.label, multiplier: input.context.multiplier }
          : {}),
      });
    } catch (error) {
      console.error('[agent] 事件写入失败:', error);
    }
  }
  return decision;
}
