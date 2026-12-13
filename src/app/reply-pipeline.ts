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
import type { MemoryMode } from './memory-mode.js';
import { traceOperation } from '../telemetry/trace.js';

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
  /** 强档预占花费（可选），避免并发调用同时越过日上限 */
  router?: { reserveStrong(): (() => void) | undefined };
}

export interface ReplyPipelineInput {
  message: Message;
  modelMessage: Message;
  capability: Capability;
  role: 'owner' | 'admin' | 'stranger';
  decision: Decision;
  period: PeriodInfo | null;
  /** 私聊/群聊记忆模式：safe 完全隔离，chat 双向互通短期记录。 */
  memoryMode: MemoryMode;
  /** 主人的私聊会话 id：聊天模式下群里也要能看到这段私聊的近期内容 */
  privateChatId?: string;
  /** 最近用过的记忆 id（避免每轮重复同一批旧事） */
  excludeMemoryIds?: readonly string[];
  /** 本轮选中了哪些记忆（用于记账） */
  onMemoriesSelected?: (ids: readonly string[]) => void;
  /** 这条消息允不允许当场联网查（主人私聊 / 群里被叫） */
  allowWebSearch?: boolean;
  /** 主人当助手用：完整作答，不像闲聊那样拆碎 */
  assistantTask?: boolean;
  /** 「找张图」：找到/没找到的说明 */
  imageNote?: string;
}

export interface PreparedReply {
  result: ModelResult;
  tier: ModelTier;
  /** 实际调用的模型名（强档失败降级时是便宜档） */
  model: string;
  /** 强档调用失败、这轮改用便宜档重试过 */
  fallback: boolean;
  candidates: readonly MemoryRecord[];
  transcript: readonly RecentLine[];
  glossaryHits: readonly { term: string; meaning: string }[];
  startedAt: string;
}

export async function prepareReply(deps: ReplyPipelineDeps, input: ReplyPipelineInput): Promise<PreparedReply> {
  const { message, modelMessage, capability, role, decision, period } = input;
  const startedAt = deps.clock.now().toISOString();
  const now = deps.clock.now();

  // 群聊靠「刚说过什么」的记录；聊天模式下私聊/群聊双向互通短期记录，
  // 安全模式下两边完全隔离。互通的内容都带「群·」「私·」前缀，避免张冠李戴。
  const ownLines = deps.log.linesOf(message.chatId).filter((line) => line.id !== message.id);
  const crossChat = input.memoryMode === 'chat';
  const extra: RecentLine[] = !crossChat
    ? []
    : message.chatType === 'private'
      ? deps.log.groupLines().map((line) => ({
          ...line,
          who: `群·${line.who ?? '群友'}`,
        }))
      : input.privateChatId === undefined
        ? []
        : deps.log
            .linesOf(input.privateChatId)
            .filter((line) => line.id !== message.id)
            .map((line) => ({ ...line, who: line.self === true ? '私·她' : '私·主人' }));
  const transcript: RecentLine[] =
    extra.length === 0
      ? ownLines
      : [...ownLines, ...extra].sort((a, b) => a.at - b.at).slice(-deps.log.capacity);

  // 聊天模式下群聊也召回主人私聊来源的记忆；安全模式保持原样。
  const sharePrivateMemories = input.memoryMode === 'chat';
  const rawCandidates = await (deps.groupMemory !== undefined
    ? deps.groupMemory.query(
        message.chatId,
        { limit: MEMORY_CANDIDATES, minWeight: MEMORY_MIN_WEIGHT },
        { allowPrivate: message.chatType === 'private' || sharePrivateMemories },
      )
    : deps.storage.query({ limit: MEMORY_CANDIDATES, minWeight: MEMORY_MIN_WEIGHT }));
  const visible = visibleForChannel(rawCandidates, message, role, sharePrivateMemories);
  // 安全模式：私聊连「群来源」的记忆也不带，避免把群里的信息串进私聊。
  const candidates =
    message.chatType === 'private' && input.memoryMode === 'safe'
      ? visible.filter((record) => !record.tags.some((tag) => tag === 'group' || tag.startsWith('group:')))
      : visible;
  const glossaryHits = deps.glossary?.lookup([message.text, ...transcript.map((line) => line.text)].join(' ')) ?? [];

  // 档位以策略/路由为准：作息只负责长度与是否推迟。
  // 之前 period.tier 会覆盖路由（周末晚上整段是 strong），等于绕过升级配额。
  const tier: ModelTier = decision.tier ?? period?.tier ?? 'fast';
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

  const messages = await traceOperation('qq.context', () => deps.context.build({
      message: modelMessage,
      capability,
      memories: candidates,
      transcript,
      ...(input.excludeMemoryIds !== undefined ? { excludeMemoryIds: input.excludeMemoryIds } : {}),
      ...(input.onMemoriesSelected !== undefined ? { onMemoriesSelected: input.onMemoriesSelected } : {}),
      ...(input.assistantTask === true ? { assistantTask: true } : {}),
      ...(input.imageNote !== undefined ? { imageNote: input.imageNote } : {}),
      glossary: glossaryHits,
      now,
      senderRole: role,
      ...(webResults !== undefined ? { webResults } : {}),
      ...(styleHint !== undefined ? { styleHint } : {}),
      ...(bodySummary !== undefined ? { bodySummary } : {}),
  }));
  const budget =
    input.assistantTask === true
      ? Math.max(900, length !== undefined ? budgetForLength(length) : 0)
      : length !== undefined
        ? budgetForLength(length)
        : (decision.budgetTokens ?? 512);
  // 「简单说」约束的是输出长度，不是非换模型不可；预算在这里封顶。
  const request = {
    messages,
    budgetTokens: decision.style === 'brief' ? Math.min(budget, 200) : budget,
    capability,
  };
  // 强档是"锦上添花"，不是可用性依赖：贵模型挂了就退回便宜档，别让消息没人回。
  let activePort = deps.models.resolve(tier);
  let usedTier: ModelTier = tier;
  let fallback = false;
  let result: ModelResult;
  const release = tier === 'strong' ? deps.router?.reserveStrong() : undefined;
  try {
    result = await traceOperation('qq.model', () => activePort.complete(request));
  } catch (error) {
    if (tier !== 'strong') throw error;
    activePort = deps.models.resolve('fast');
    usedTier = 'fast';
    fallback = true;
    result = await traceOperation('qq.model', () => activePort.complete(request));
  } finally {
    release?.();
  }

  return {
    result,
    tier: usedTier,
    model: activePort.label ?? activePort.name,
    fallback,
    candidates,
    transcript,
    glossaryHits,
    startedAt,
  };
}
