import { newId } from '../core/ids.js';
import { isOperator, isOwner, resolveCapability, type PolicyConfig } from '../core/policy.js';
import { dayKey } from '../core/time.js';
import type { Message, Turn } from '../core/types.js';
import type { StickerPipeline } from '../stickers/pipeline.js';
import type { BilibiliReader } from '../adapters/bilibili/reader.js';
import { assertMessage } from '../core/validate.js';
import { PolicyEngine } from '../policy/engine.js';
import { DEFAULT_POLICY_CONFIG, type RouteDecision } from '../policy/types.js';
import type { ClockPort } from '../ports/clock.js';
import type { ContextBuilderPort } from '../ports/context.js';
import type { StoragePort } from '../ports/storage.js';
import type { VisionPort } from '../ports/vision.js';
import type { LocalAsr } from '../adapters/asr/local.js';
import type { SpeakerService } from '../adapters/speaker/piper.js';
import type { TransportPort } from '../ports/transport.js';
import { CostLedger } from './cost-ledger.js';
import type { AutonomyResult } from '../autonomy/loop.js';
import type { OpsHandler, OpsResult } from './ops.js';
import { deliverReply } from './deliver.js';
import { enrichMessage } from './enrich.js';
import { buildMemoryRecord } from './memory-write.js';
import { visibleMemories } from './memory-visibility.js';
import { newTurnId, runDoTask } from './do-task.js';
import type { AgentEvent, EventStore } from './event-store.js';
import { DefaultContextBuilder } from './default-context.js';
import type { RecentStore } from './recent-store.js';
import { ConversationLog } from './conversation-log.js';
import type { Glossary } from './glossary.js';
import type { MemoryRouter } from './memory-router.js';
import { ChatQueues } from './chat-queues.js';
import type { ModelRegistry } from './model-registry.js';
import { GENERIC_PERSONA } from '../persona/types.js';

export interface AgentDeps {
  transport: TransportPort;
  models: ModelRegistry;
  storage: StoragePort;
  clock: ClockPort;
  /** 身份：谁算主人 */
  identity: PolicyConfig;
  /** 策略引擎：峰谷、活跃度、限流、决策 */
  policy?: PolicyEngine;
  /** 不传则用通用人格 + 默认排序 */
  context?: ContextBuilderPort;
  /** 主人私聊的运维指令通道 */
  ops?: OpsHandler;
  /** 拟人投递：长回复拆段 + 打字间隔（测试可关） */
  humanize?: boolean;
  /** 运行事件日志（JSONL） */
  events?: EventStore;
  /** 识图（OCR / 本地 VLM / 云端） */
  vision?: VisionPort;
  /** 本地语音转写 */
  asr?: LocalAsr;
  /** 本地音箱 */
  speaker?: SpeakerService;
  /** 自主任务执行器；!do 用 */
  autonomy?: (task: string) => Promise<AutonomyResult>;
  /** 表情包流水线 */
  stickers?: StickerPipeline;
  /** B站链接读取 */
  bilibili?: BilibiliReader;
  /** 主人对好奇心消息的反应 */
  onOwnerText?: (text: string) => Promise<void>;
  /** 群聊被叫判断 */
  botId?: string;
  aliases?: readonly string[];
  /** 短期对话记录落盘；不传就只放内存 */
  recentStore?: RecentStore;
  glossary?: Glossary;
  /** 分层记忆：总记忆 + 每个群独立文件 */
  groupMemory?: MemoryRouter;
  /** 短期对话窗口（条数/毫秒），默认 24 条、45 分钟 */
  recent?: { limit: number; ttlMs: number };
  /** 已知的群，私聊时用来把群里的短期记录读回来 */
  knownGroups?: readonly string[];
}

export interface IgnoredMessage {
  message: Message;
  decision: RouteDecision;
}

/** 候选记忆的取数上限；排序与截断交给 ContextBuilder。 */
const MEMORY_CANDIDATES = 600;
/** 权重低于这个的记忆不用每轮都捞出来排序 */
const MEMORY_MIN_WEIGHT = 0.1;
/** 内存里留多少轮/多少条忽略记录，长跑不涨 */
const TURNS_LIMIT = 200;
const IGNORED_LIMIT = 200;

/**
 * 装配层：只负责接线、串行化、记账。
 * 是否该回、用什么档，全在 PolicyEngine；prompt 怎么拼，全在 ContextBuilder。
 */
export class Agent {
  readonly turns: Turn[] = [];
  readonly ledger = new CostLedger();
  readonly ignored: IgnoredMessage[] = [];

  private readonly deps: AgentDeps;
  private readonly policy: PolicyEngine;
  private readonly context: ContextBuilderPort;
  /** 短期对话记录 + 去重 */
  private readonly log: ConversationLog;
  /** 今天已经提醒过额度用完了 */
  private budgetNotifiedDay: string | undefined;
  /** 每个会话一条队列：同会话保序，不同会话并行（识图慢也不堵别人） */
  private readonly queues = new ChatQueues(2);
  private unsubscribe: (() => void) | undefined;
  private started = false;

  constructor(deps: AgentDeps) {
    this.deps = deps;
    this.policy = deps.policy ?? new PolicyEngine(DEFAULT_POLICY_CONFIG, { clock: deps.clock });
    this.context = deps.context ?? new DefaultContextBuilder({ persona: GENERIC_PERSONA });
    this.log = new ConversationLog({
      clock: deps.clock,
      identity: deps.identity,
      store: deps.recentStore,
      limit: deps.recent?.limit,
      ttlMs: deps.recent?.ttlMs,
    });
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.unsubscribe = this.deps.transport.onMessage((message) =>
      this.queues.run(message.chatId, () => this.handle(message)),
    );
    await this.deps.transport.start();
  }

  async stop(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    await this.queues.idle();
    await this.log.flush();
    await this.deps.transport.stop();
    this.started = false;
  }

  /** 面板/外部入口注入一条「主人私聊」消息，走和 QQ 一样的处理链路。 */
  async injectOwnerMessage(text: string): Promise<void> {
    const owner = this.deps.identity.ownerIds[0];
    const trimmed = text.trim();
    if (owner === undefined || trimmed.length === 0) return;
    const message: Message = {
      v: 1,
      id: newId('panel'),
      channel: 'qq',
      chatType: 'private',
      chatId: owner,
      senderId: owner,
      text: trimmed.slice(0, 1000),
      mentions: [],
      at: this.deps.clock.now().toISOString(),
    };
    await this.queues.run(message.chatId, () => this.handle(message));
  }

  private async handle(message: Message): Promise<void> {
    assertMessage(message);
    await this.log.hydrate(message.chatId, message.chatType);
    // 私聊也要知道群里刚发生的事：把已知群的短期记录读回来
    if (message.chatType === 'private') {
      await Promise.all(
        (this.deps.knownGroups ?? []).map((chatId) => this.log.hydrate(chatId, 'group')),
      );
    }
    if (this.log.isDuplicate(message)) {
      console.log(`[agent] duplicate chat=${message.chatId} id=${message.id}`);
      return;
    }
    this.log.appendIncoming(message);
    const capability = resolveCapability(message, this.deps.identity);

    // 主人私聊的 ! 指令：直接走运维通道，不调用模型
    const commandText = message.text.trimStart().replace(/^！/, '!');

    // 群白名单前置：不在名单的群，主人指令也不执行
    if (message.chatType === 'group' && !this.policy.isGroupAllowed(message.chatId)) {
      const decision: RouteDecision = {
        action: 'ignore',
        budgetTokens: 0,
        reason: 'group-not-allowed',
      };
      this.pushIgnored({ message, decision });
      await this.recordEvent({
        type: 'ignore',
        chatId: message.chatId,
        capability,
        reason: decision.reason,
        ...this.decisionContext(decision),
      });
      return;
    }

    // 群指令只有主人能用；别人发 ! 直接忽略
    if (
      message.chatType === 'group' &&
      commandText.startsWith('!') &&
      !isOperator(message, this.deps.identity)
    ) {
      const decision: RouteDecision = {
        action: 'ignore',
        budgetTokens: 0,
        reason: 'command-not-owner',
      };
      this.pushIgnored({ message, decision });
      await this.recordEvent({
        type: 'ignore',
        chatId: message.chatId,
        capability,
        reason: decision.reason,
        ...this.decisionContext(decision),
      });
      return;
    }

    if (capability === 'L3' && commandText.startsWith('!do ')) {
      const outcome = await runDoTask(
        { transport: this.deps.transport, clock: this.deps.clock, autonomy: this.deps.autonomy },
        message,
        commandText.slice(4).trim(),
      );
      if (outcome !== null) {
        const turn: Turn = {
          v: 1,
          id: newTurnId(),
          input: message,
          capability,
          output: outcome.text,
          usage: outcome.usage,
          startedAt: outcome.startedAt,
          endedAt: this.deps.clock.now().toISOString(),
        };
        this.pushTurn(turn);
        this.ledger.record(turn);
        await this.recordEvent({
          type: 'turn',
          chatId: message.chatId,
          capability,
          tier: 'fast',
          reason: 'owner-autonomy',
          costCny: outcome.usage.costCny,
          promptTokens: outcome.usage.promptTokens,
          completionTokens: outcome.usage.completionTokens,
        });
        console.log(
          `[agent] autonomy chat=${message.chatId} steps=${outcome.steps} cost=${outcome.usage.costCny}`,
        );
      }
      return;
    }

    if (capability === 'L3' && commandText.startsWith('!')) {
      const startedAt = this.deps.clock.now().toISOString();
      const result: OpsResult =
        this.deps.ops !== undefined
          ? await this.deps.ops.handle(commandText, { images: message.images })
          : { ok: false, text: '运维通道未配置' };
      await this.deps.transport.send({
        chatType: message.chatType,
        chatId: message.chatId,
        text: result.text,
        ...(result.images !== undefined ? { images: result.images } : {}),
      });
      const turn: Turn = {
        v: 1,
        id: newId('turn'),
        input: message,
        capability,
        output: result.text,
        usage: { promptTokens: 0, completionTokens: 0, costCny: 0 },
        startedAt,
        endedAt: this.deps.clock.now().toISOString(),
      };
      this.pushTurn(turn);
      this.ledger.record(turn);
      await this.recordEvent({ type: 'ops', chatId: message.chatId, capability, reason: 'ops' });
      console.log(`[agent] ops chat=${message.chatId} ok=${result.ok}`);
      return;
    }

    const decision = this.policy.decide({
      message,
      capability,
      spentTodayCny: this.ledger.spentOn(this.deps.clock.now()),
    });

    if (decision.action === 'ignore') {
      this.pushIgnored({ message, decision });
      await this.recordEvent({
        type: 'ignore',
        chatId: message.chatId,
        capability,
        reason: decision.reason,
        ...this.decisionContext(decision),
      });
      console.log(`[agent] ignore chat=${message.chatId} reason=${decision.reason}`);
      if (decision.reason === 'budget-exhausted' && capability === 'L2') {
        await this.notifyBudget();
      }
      return;
    }

    if (
      this.deps.speaker !== undefined &&
      this.deps.speaker.isEnabled() &&
      message.chatType === 'private' &&
      isOwner(message, this.deps.identity)
    ) {
      void this.deps.speaker.wakeNow();
    }

    if (this.deps.onOwnerText !== undefined && isOwner(message, this.deps.identity)) {
      await this.deps.onOwnerText(message.text).catch(() => undefined);
    }

    const enriched = await enrichMessage(
      {
        identity: this.deps.identity,
        vision: this.deps.vision,
        asr: this.deps.asr,
        bilibili: this.deps.bilibili,
        stickers: this.deps.stickers,
        botId: this.deps.botId,
        aliases: this.deps.aliases,
      },
      message,
    );
    if (enriched.skip) return;
    const modelMessage: Message =
      enriched.text === message.text ? message : { ...message, text: enriched.text };
    const imageDescription = enriched.imageDescription;

    const startedAt = this.deps.clock.now().toISOString();
    const now = this.deps.clock.now();
    // 群聊靠「刚说过什么」的记录：她被叫时能看见前面几个人聊的，而不是只看见自己回过的；
    // 私聊额外带上群里最近的事（群聊的私密信息不会反向进群，见 memory-visibility）。
    const ownLines = this.log.linesOf(message.chatId).filter((line) => line.id !== message.id);
    const transcript =
      message.chatType === 'private'
        ? [
            ...ownLines,
            ...this.log.groupLines().map((line) => ({
              ...line,
              who: `群·${line.who ?? '群友'}`,
            })),
          ]
            .sort((a, b) => a.at - b.at)
            .slice(-this.log.capacity)
        : ownLines;
    const rawCandidates = await (this.deps.groupMemory !== undefined
      ? this.deps.groupMemory.query(message.chatId, {
          limit: MEMORY_CANDIDATES,
          minWeight: MEMORY_MIN_WEIGHT,
        }, { allowPrivate: message.chatType === 'private' })
      : this.deps.storage.query({
          limit: MEMORY_CANDIDATES,
          minWeight: MEMORY_MIN_WEIGHT,
        }));
    // 群里只能看见群来源/已共享的记忆，私聊的原话不外泄
    const candidates = visibleMemories(rawCandidates, message.chatType);
    const glossaryHits = this.deps.glossary?.lookup(
      [message.text, ...transcript.map((line) => line.text)].join(' '),
    ) ?? [];
    const model = this.deps.models.resolve(decision.tier ?? 'fast');
    const result = await model.complete({
      messages: this.context.build({
        message: modelMessage,
        capability,
        memories: candidates,
        transcript,
        glossary: glossaryHits,
        now,
      }),
      budgetTokens: decision.budgetTokens,
      capability,
    });

    await deliverReply(
      {
        transport: this.deps.transport,
        identity: this.deps.identity,
        humanize: this.deps.humanize,
        stickers: this.deps.stickers,
        speaker: this.deps.speaker,
        onSent: (text: string) => this.log.appendSelf(message, text),
      },
      message,
      result.text,
      imageDescription,
    );

    const turn: Turn = {
      v: 1,
      id: newId('turn'),
      input: message,
      capability,
      output: result.text,
      usage: result.usage,
      startedAt,
      endedAt: this.deps.clock.now().toISOString(),
    };
    this.pushTurn(turn);
    this.ledger.record(turn);
    await this.recordEvent({
      type: 'turn',
      chatId: message.chatId,
      capability,
      tier: decision.tier,
      reason: decision.reason,
      costCny: result.usage.costCny,
      promptTokens: result.usage.promptTokens,
      completionTokens: result.usage.completionTokens,
      ...this.decisionContext(decision),
    });
    console.log(
      `[agent] reply chat=${message.chatId} cap=${capability} tier=${decision.tier} reason=${decision.reason} cost=${result.usage.costCny}`,
    );

    // 长期记忆写回：只记主人私聊的原话，避免群聊噪声
    const memoryText = [
      message.text.trim(),
      imageDescription.length > 0 ? `[图片] ${imageDescription}` : '',
    ]
      .filter((part) => part.length > 0)
      .join('\n');

    const record = buildMemoryRecord({
      message,
      capability,
      memoryText,
      imageDescription,
      candidates,
      turnId: turn.id,
      nowIso: this.deps.clock.now().toISOString(),
    });
    if (record !== null) {
      if (this.deps.groupMemory !== undefined && message.chatType === 'group') {
        await this.deps.groupMemory.append(message.chatId, record);
      } else {
        await this.deps.storage.append(record);
      }
    }
  }

  /** 把决策时的峰谷/倍率带进事件，事后能解释清楚。 */
  private decisionContext(decision: RouteDecision): {
    activity?: string;
    priceLabel?: string;
    multiplier?: number;
  } {
    const context = decision.context;
    if (context === undefined) return {};
    return { activity: context.activity, priceLabel: context.label, multiplier: context.multiplier };
  }

  /** 额度用完时别再装死：跟主人说一句，一天只提醒一次。 */
  private async notifyBudget(): Promise<void> {
    const day = dayKey(this.deps.clock.now());
    if (this.budgetNotifiedDay === day) return;
    this.budgetNotifiedDay = day;
    const owner = this.deps.identity.ownerIds[0];
    if (owner === undefined) return;
    try {
      await this.deps.transport.send({
        chatType: 'private',
        chatId: owner,
        text: '今天的额度用完了，我先安静着。明天再聊。',
      });
    } catch (error) {
      console.error('[agent] 预算提醒发送失败:', error);
    }
  }

  private pushTurn(turn: Turn): void {
    this.turns.push(turn);
    if (this.turns.length > TURNS_LIMIT) this.turns.splice(0, this.turns.length - TURNS_LIMIT);
  }

  private pushIgnored(entry: IgnoredMessage): void {
    this.ignored.push(entry);
    if (this.ignored.length > IGNORED_LIMIT) this.ignored.splice(0, this.ignored.length - IGNORED_LIMIT);
  }

  private async recordEvent(event: Omit<AgentEvent, 'v' | 'at'>): Promise<void> {
    try {
      await this.deps.events?.append(event);
    } catch (error) {
      console.error('[agent] 事件写入失败:', error);
    }
  }
}
