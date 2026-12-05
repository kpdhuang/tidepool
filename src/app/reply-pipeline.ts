/**
 * 回复准备：把「取上下文 → 选记忆 → 拼风格/联网/身体摘要 → 调模型」从 Agent 编排里拆出来。
 * 只准备，不投递；投递仍由 Agent 管（打断、治理、记账都在那边）。
 */
import type { Capability, Message } from '../core/types.js';
import type { ClockPort } from '../ports/clock.js';
import type { ModelResult } from '../ports/model.js';
import type { ContextBuilderPort } from '../ports/context.js';
import type { StoragePort } from '../ports/storage.js';
import type { WebSearchPort } from '../ports/web-search.js';
import type { Decision } from './decision.js';
import type { ModelRegistry } from './model-registry.js';
import type { MemoryRouter } from './memory-router.js';
import type { Glossary } from './glossary.js';
import type { BodyClient } from './body-client.js';
import type { ConversationLog } from './conversation-log.js';
import type { MemoryRecord } from '../core/types.js';
import type { RecentLine } from '../ports/context.js';
import { budgetForLength, type PeriodInfo } from './schedule.js';
import type { ModelTier } from '../policy/types.js';
import { buildStyleHint } from './reply-shape.js';
import { collectWebContext } from './web-context.js';
import { visibleForChannel } from './memory-visibility.js';

const MEMORY_CANDIDATES = 600;
const MEMORY_MIN_WEIGHT = 0.1;

export interface ReplyPipelineDeps {
  clock: ClockPort;
  models: ModelRegistry;
  context: ContextBuilderPort;
  storage: StoragePort;
  groupMemory?: MemoryRouter;
  glossary?: Glossary;
  webSearch?: WebSearchPort;
  body?: BodyClient;
  log: ConversationLog;
}

export interface ReplyPipelineInput {
  message: Message;
  modelMessage: Message;
  capability: Capability;
  role: 'owner' | 'admin' | 'stranger';
  decision: Decision;
  period: PeriodInfo | null;
}

export interface PreparedReply {
  result: ModelResult;
  tier: ModelTier;
  candidates: readonly MemoryRecord[];
  transcript: readonly RecentLine[];
  glossaryHits: readonly { term: string; meaning: string }[];
  startedAt: string;
}

export async function prepareReply(deps: ReplyPipelineDeps, input: ReplyPipelineInput): Promise<PreparedReply> {
  const { message, modelMessage, capability, role, decision, period } = input;
  const startedAt = deps.clock.now().toISOString();
  const now = deps.clock.now();

  // 群聊靠「刚说过什么」的记录；私聊额外带上群里最近的事（隐私单向门）
  const ownLines = deps.log.linesOf(message.chatId).filter((line) => line.id !== message.id);
  const transcript: RecentLine[] =
    message.chatType === 'private'
      ? [
          ...ownLines,
          ...deps.log.groupLines().map((line) => ({
            ...line,
            who: `群·${line.who ?? '群友'}`,
          })),
        ]
          .sort((a, b) => a.at - b.at)
          .slice(-deps.log.capacity)
      : ownLines;

  const rawCandidates = await (deps.groupMemory !== undefined
    ? deps.groupMemory.query(
        message.chatId,
        { limit: MEMORY_CANDIDATES, minWeight: MEMORY_MIN_WEIGHT },
        { allowPrivate: message.chatType === 'private' },
      )
    : deps.storage.query({ limit: MEMORY_CANDIDATES, minWeight: MEMORY_MIN_WEIGHT }));
  const candidates = visibleForChannel(rawCandidates, message, role);
  const glossaryHits = deps.glossary?.lookup([message.text, ...transcript.map((line) => line.text)].join(' ')) ?? [];

  const tier: ModelTier = period?.tier ?? decision.tier ?? 'fast';
  const length =
    role === 'owner' && message.chatType === 'private' && period?.length === 'very_short'
      ? 'short'
      : period?.length;

  const historyLines = deps.log.linesOf(message.chatId).filter((line) => line.id !== message.id);
  const recentSelf = historyLines
    .filter((line) => line.who === undefined)
    .slice(-2)
    .map((line) => line.text);
  const lastUser = historyLines.filter((line) => line.who !== undefined).at(-1)?.text;
  const styleHint = buildStyleHint({ recentSelf, lastUser, hasHistory: historyLines.length >= 3 });
  const webResults =
    role === 'owner' && message.chatType === 'private'
      ? await collectWebContext(message.text, deps.webSearch)
      : undefined;
  const bodySummary = deps.body === undefined ? undefined : await deps.body.summary().catch(() => undefined);

  const model = deps.models.resolve(tier);
  const result = await model.complete({
    messages: deps.context.build({
      message: modelMessage,
      capability,
      memories: candidates,
      transcript,
      glossary: glossaryHits,
      now,
      senderRole: role,
      ...(webResults !== undefined ? { webResults } : {}),
      ...(styleHint !== undefined ? { styleHint } : {}),
      ...(bodySummary !== undefined ? { bodySummary } : {}),
    }),
    budgetTokens: length !== undefined ? budgetForLength(length) : (decision.budgetTokens ?? 512),
    capability,
  });

  return { result, tier, candidates, transcript, glossaryHits, startedAt };
}
