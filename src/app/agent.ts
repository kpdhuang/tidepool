import { newId } from '../core/ids.js';
import { isAdmin, isOperator, isOwner, resolveCapability, type PolicyConfig } from '../core/policy.js';
import { dayKey } from '../core/time.js';
import type { Capability, Message, Turn } from '../core/types.js';
import type { StickerPipeline } from '../stickers/pipeline.js';
import type { BilibiliPort } from '../ports/bilibili.js';
import { assertMessage } from '../core/validate.js';
import { PolicyEngine } from '../policy/engine.js';
import { DEFAULT_POLICY_CONFIG, type RouteDecision } from '../policy/types.js';
import type { ClockPort } from '../ports/clock.js';
import type { ContextBuilderPort } from '../ports/context.js';
import type { StoragePort } from '../ports/storage.js';
import type { VisionPort } from '../ports/vision.js';
import type { AsrPort } from '../ports/asr.js';
import type { SpeakerPort } from '../ports/speaker.js';
import type { TransportPort } from '../ports/transport.js';
import { CostLedger } from './cost-ledger.js';
import type { AutonomyResult } from '../autonomy/loop.js';
import type { OpsHandler, OpsResult } from './ops.js';
import type { BodyClient } from './body-client.js';
import { readFile, writeFile } from 'node:fs/promises';
import { pickCanned } from './canned.js';
import { conversationDelayMs, firstReplyDelayMs } from './humanizer.js';
import { PATHS, type DataPaths } from './paths.js';
import type { WebSearchPort } from '../ports/web-search.js';
import type { DeferQueue } from './defer-queue.js';
import type { IntentStore } from './intents.js';
import { isComplexText, isMicroOffline, periodAt, type ScheduleConfig } from './schedule.js';
import { deliverReply } from './deliver.js';
import type { ReplyOutcomeTracker } from './reply-outcome.js';
import type { SendGovernor } from './send-governor.js';
import { enrichMessage } from './enrich.js';
import { buildMemoryRecord } from './memory-write.js';
import { learnFromOwnerTurn } from './memory-learn.js';
import { newTurnId, runDoTask } from './do-task.js';
import type { Decision, DecisionSource } from './decision.js';
import { recordIgnoreDecision } from './decision-journal.js';
import { prepareReply } from './reply-pipeline.js';
import type { DecisionContext, SocialContext } from '../policy/types.js';
import { buildSocialContext } from './social-context.js';
import { runBodyCommand } from './body-commands.js';
import type { SilenceOutcomeTracker } from './silence-outcome.js';
import type { RelationStore } from './relations.js';
import type { AgentEvent, EventStore } from './event-store.js';
import { DefaultContextBuilder } from './default-context.js';
import type { RecentStore } from './recent-store.js';
import { ConversationLog } from './conversation-log.js';
import type { Glossary } from './glossary.js';
import type { MemoryRouter } from './memory-router.js';
import { SerialScheduler } from './serial-scheduler.js';

const GROUP_CHAT_REASONS = new Set(['owner-question', 'owner-chat', 'owner-followup', 'group-called', 'topic-follow']);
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
  /** 身体服务客户端；不传则 !body 和身体在场摘要都不可用 */
  body?: BodyClient;
  /** 拟人投递：长回复拆段 + 打字间隔（测试可关） */
  humanize?: boolean;
  /** 随机源（测试/评测可注入确定性序列） */
  random?: () => number;
  /** 发送治理：限速/去重/风控暂停 */
  governor?: SendGovernor;
  /** 关系状态（熟悉度）；不传则策略层按默认 */
  relations?: RelationStore;
  /** 沉默后结果观测（只记录，不改变策略） */
  silenceOutcomes?: SilenceOutcomeTracker;
  /** 运行事件日志（JSONL） */
  events?: EventStore;
  /** 说完之后的接话观测（只记录，不改策略） */
  outcomes?: ReplyOutcomeTracker;
  /** 识图（OCR / 本地 VLM / 云端） */
  vision?: VisionPort;
  /** 本地语音转写 */
  asr?: AsrPort;
  /** 本地音箱 */
  speaker?: SpeakerPort;
  /** 自主任务执行器；!do 用 */
  autonomy?: (task: string) => Promise<AutonomyResult>;
  /** 表情包流水线 */
  stickers?: StickerPipeline;
  /** B站链接读取 */
  bilibili?: BilibiliPort;
  /** 主人对好奇心消息的反应 */
  onOwnerText?: (text: string) => Promise<void>;
  /** 群聊被叫判断 */
  botId?: string;
  aliases?: readonly string[];
  /** 时段表；不传就不启用上下班行为 */
  schedule?: ScheduleConfig;
  /** 上班时攒下的问题 */
  deferQueue?: DeferQueue;
  /** 她自己记的「以后要做的事」 */
  intents?: IntentStore;
  /** 运行数据路径（不传用默认） */
  paths?: DataPaths;
  /** 联网搜索（主人私聊里说「搜一下」时用） */
  webSearch?: WebSearchPort;
  /** 开机/重连后先潜水多少分钟（只影响群聊） */
  wakeQuietMinutes?: number;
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
  private readonly scheduler = new SerialScheduler();
  private activeGroup: string | undefined;
  private botId: string | undefined;
  private unsubscribe: (() => void) | undefined;
  private started = false;
  /** 打断计数：只有「正在投递」的会话被新消息顶掉时才 +1 */
  private readonly interrupts = new Map<string, number>();
  /** 当前正在投递的会话 */
  private readonly delivering = new Set<string>();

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
    this.unsubscribe = this.deps.transport.onMessage((message) => {
      this.noteArrival(message.chatId);
      void this.scheduler.enqueue(message.chatId, this.priorityOf(message), () => this.handle(message));
    });
    await this.deps.transport.start();
  }

  async stop(): Promise<void> {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    await this.scheduler.idle();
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
    this.noteArrival(message.chatId);
    await this.scheduler.enqueue(message.chatId, 0, () => this.handle(message));
  }

  /** 「正在输入」只是拟人提示，失败了也不能影响发消息。 */
  private noteTyping(message: Message, on: boolean): void {
    const setTyping = this.deps.transport.setTyping;
    if (setTyping === undefined) return;
    void setTyping.call(this.deps.transport, message.chatId, message.chatType, on).catch(() => undefined);
  }

  /** 新消息到达：只有当这个会话正在投递时，才算一次打断。 */
  private noteArrival(chatId: string): void {
    if (!this.delivering.has(chatId)) return;
    this.interrupts.set(chatId, (this.interrupts.get(chatId) ?? 0) + 1);
  }

  /** 私聊 0，当前活跃群 1，其他群 2。 */
  private priorityOf(message: Message): number {
    if (message.chatType === 'private') return 0;
    return message.chatId === this.activeGroup ? 1 : 2;
  }

  private async handle(message: Message): Promise<void> {
    assertMessage(message);
    if (message.selfId !== undefined && message.selfId !== this.botId) {
      console.log(`[agent] bot account: ${this.botId ?? '?'} -> ${message.selfId}`);
      this.botId = message.selfId;
      this.deps.botId = message.selfId;
      this.policy.setBotId(message.selfId);
    }
    // 屏蔽而不是处理：白名单外的群、陌生人的私聊，连上下文都不读
    if (message.chatType === 'group' && !this.policy.isGroupAllowed(message.chatId)) {
      const decision: RouteDecision = { action: 'ignore', budgetTokens: 0, reason: 'group-not-allowed' };
      this.pushIgnored({ message, decision });
      await this.recordIgnore(message, { reason: 'group-not-allowed', source: 'safety', confidence: 1 });
      return;
    }
    if (
      message.chatType === 'private' &&
      !isOwner(message, this.deps.identity) &&
      !isAdmin(message, this.deps.identity)
    ) {
      const decision: RouteDecision = { action: 'ignore', budgetTokens: 0, reason: 'stranger-blocked' };
      this.pushIgnored({ message, decision });
      await this.recordIgnore(message, { reason: 'stranger-blocked', source: 'safety', confidence: 1 });
      return;
    }
    await this.log.hydrate(message.chatId, message.chatType);
    if (this.log.isDuplicate(message)) {
      console.log(`[agent] duplicate chat=${message.chatId} id=${message.id}`);
      return;
    }
    this.log.appendIncoming(message);
    // 先记账再决策：上一条的接话情况到这里就结算，不影响本次判断
    this.deps.outcomes?.observe(message.chatId, message.text, message.mentions.length);
    await this.deps.outcomes?.sweep();
    await this.deps.silenceOutcomes?.observe(message.chatId, message.text, message.mentions.length);
    await this.deps.silenceOutcomes?.sweep();
    if (message.chatType === 'group' && message.mentions.length > 0) {
      console.log(`[agent] group-mention chat=${message.chatId} mentions=${message.mentions.join(',')}`);
    }
    const capability = resolveCapability(message, this.deps.identity);
    const role: 'owner' | 'admin' | 'stranger' = isOwner(message, this.deps.identity)
      ? 'owner'
      : isAdmin(message, this.deps.identity)
        ? 'admin'
        : 'stranger';

    // 主人私聊的 ! 指令：直接走运维通道，不调用模型
    const commandText = message.text.trimStart().replace(/^！/, '!');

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
      await this.recordIgnore(message, {
        reason: decision.reason,
        source: 'safety',
        confidence: 1,
        ...(decision.context !== undefined ? { context: decision.context } : {}),
      });
      return;
    }

    if (capability === 'L3' && commandText.startsWith('!do ')) {
      const outcome = await runDoTask(
        {
          transport: this.deps.transport,
          clock: this.deps.clock,
          autonomy: this.deps.autonomy,
          onSent: (text) => this.log.appendSelf(message, text),
        },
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

    if (capability === 'L3' && (commandText === '!body' || commandText.startsWith('!body '))) {
      const answer = await this.handleBodyCommand(commandText.replace(/^!body\s*/u, '').trim());
      await this.say(message, answer);
      await this.recordEvent({ type: 'ops', chatId: message.chatId, capability, reason: 'body' });
      return;
    }

    if (capability === 'L3' && commandText.startsWith('!')) {
      if (role === 'admin' && /^!(mem|quote|why|drive|intents)\b/u.test(commandText)) {
        await this.say(message, '这个只有主人能看。');
        await this.recordEvent({ type: 'ops', chatId: message.chatId, capability, reason: 'ops' });
        return;
      }
      const startedAt = this.deps.clock.now().toISOString();
      const result: OpsResult =
        this.deps.ops !== undefined
          ? await this.deps.ops.handle(commandText, { images: message.images })
          : { ok: false, text: '运维通道未配置' };
      await this.say(message, result.text, result.images);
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

    // 风控/频繁掉线期间：连模型都不调，直接记一笔沉默
    if (this.deps.governor !== undefined && (await this.deps.governor.isPaused())) {
      const pausedDecision: RouteDecision = { action: 'ignore', budgetTokens: 0, reason: 'risk-paused' };
      this.pushIgnored({ message, decision: pausedDecision });
      await this.recordIgnore(message, { reason: 'risk-paused', source: 'governor', confidence: 1 });
      console.log(`[agent] pause chat=${message.chatId} reason=risk-paused`);
      return;
    }

    const now0 = this.deps.clock.now();
    const period = this.deps.schedule !== undefined ? periodAt(now0, this.deps.schedule) : null;
    if (this.deps.schedule !== undefined && period === null) {
      await this.recordIgnore(message, { reason: 'offline-hours', source: 'schedule', confidence: 0.95, action: 'leave' });
      console.log(`[agent] ignore chat=${message.chatId} reason=offline-hours`);
      return;
    }
    const localHour = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: this.deps.schedule?.timezone ?? 'Asia/Shanghai',
        hour: '2-digit',
        hour12: false,
      }).format(now0),
    );
    if (
      message.chatType === 'group' &&
      localHour < 10 &&
      (this.deps.wakeQuietMinutes ?? 0) > 0 &&
      process.uptime() * 1000 < (this.deps.wakeQuietMinutes ?? 0) * 60_000 &&
      !this.mentionsBot(message)
    ) {
      await this.recordIgnore(message, { reason: 'waking', source: 'schedule', confidence: 0.95 });
      console.log(`[agent] ignore chat=${message.chatId} reason=waking`);
      return;
    }
    if (
      period !== null &&
      message.chatType === 'group' &&
      isMicroOffline(now0, this.deps.schedule) &&
      !this.mentionsBot(message)
    ) {
      await this.recordIgnore(message, { reason: 'away', source: 'schedule', confidence: 0.95, action: 'leave' });
      console.log(`[agent] ignore chat=${message.chatId} reason=away`);
      return;
    }
    if (
      period !== null &&
      message.chatType === 'group' &&
      period.defer &&
      !this.mentionsBot(message)
    ) {
      await this.recordIgnore(message, { reason: 'work-hours', source: 'schedule', confidence: 0.95 });
      console.log(`[agent] ignore chat=${message.chatId} reason=work-hours`);
      return;
    }
    if (
      period !== null &&
      message.chatType === 'private' &&
      isOwner(message, this.deps.identity) &&
      period.defer &&
      this.deps.schedule?.defer.enabled === true &&
      (role !== 'owner' || this.deps.schedule?.defer.applyToOwner === true) &&
      isComplexText(message.text)
    ) {
      await this.deferQuestion(message, capability);
      return;
    }

    await this.deps.relations?.observe(message, role);
    const social = await this.socialContext(message);
    const decision = this.policy.decide({
      message,
      capability,
      spentTodayCny: this.ledger.spentOn(this.deps.clock.now()),
      social,
    });

    if (decision.action === 'ignore') {
      this.pushIgnored({ message, decision: { action: 'ignore', budgetTokens: 0, reason: decision.reason } });
      await this.recordIgnore(message, {
        reason: decision.reason,
        source: decision.source,
        confidence: decision.confidence,
        ...(decision.context !== undefined ? { context: decision.context } : {}),
      });
      console.log(`[agent] ignore chat=${message.chatId} reason=${decision.reason}`);
      if (decision.reason === 'budget-exhausted' && capability === 'L2') {
        await this.notifyBudget();
      }
      return;
    }

    const called = message.chatType === 'private' || this.mentionsBot(message);
    if (this.deps.humanize === true) {
      const skipChance = role === 'owner' ? 0 : message.chatType === 'private' ? 0.04 : called ? 0.05 : 0;
      const roll = this.deps.random?.() ?? Math.random();
      if (skipChance > 0 && roll < skipChance) {
        const skipped: RouteDecision = { action: 'ignore', budgetTokens: 0, reason: 'missed' };
        this.pushIgnored({ message, decision: skipped });
        await this.recordIgnore(message, {
          reason: 'missed',
          source: 'humanize',
          confidence: 0.5,
          evidence: { skipChance },
        });
        console.log(`[agent] ignore chat=${message.chatId} reason=missed`);
        return;
      }
    }

    if (
      this.deps.speaker !== undefined &&
      this.deps.speaker.isEnabled?.() === true &&
      message.chatType === 'private' &&
      isOwner(message, this.deps.identity)
    ) {
      void this.deps.speaker.wakeNow?.();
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

    const prepared = await prepareReply(
      {
        clock: this.deps.clock,
        models: this.deps.models,
        context: this.context,
        storage: this.deps.storage,
        log: this.log,
        ...(this.deps.groupMemory !== undefined ? { groupMemory: this.deps.groupMemory } : {}),
        ...(this.deps.glossary !== undefined ? { glossary: this.deps.glossary } : {}),
        ...(this.deps.webSearch !== undefined ? { webSearch: this.deps.webSearch } : {}),
        ...(this.deps.body !== undefined ? { body: this.deps.body } : {}),
      },
      { message, modelMessage, capability, role, decision, period },
    );
    const { result, tier, candidates, startedAt } = prepared;

    const ownerPrivate = role === 'owner' && message.chatType === 'private';
    const recentLines = this.log.linesOf(message.chatId).filter((line) => line.id !== message.id);
    const lastExchangeAt = recentLines.reduce((max, line) => Math.max(max, line.at), 0);
    const engaged = lastExchangeAt > 0 && this.deps.clock.now().getTime() - lastExchangeAt < 120_000;

    const token = this.interrupts.get(message.chatId) ?? 0;
    const isCurrent = (): boolean => (this.interrupts.get(message.chatId) ?? 0) === token;
    let delivered = false;
    this.delivering.add(message.chatId);
    try {
      delivered = await deliverReply(
      {
        transport: this.deps.transport,
        identity: this.deps.identity,
        humanize: this.deps.humanize,
        stickers: this.deps.stickers,
        speaker: this.deps.speaker,
        ...(this.deps.governor !== undefined ? { governor: this.deps.governor } : {}),
        ...(this.deps.humanize === true
          ? {
              initialDelayMs: ownerPrivate || (role === 'owner' && message.chatType === 'group' && called)
                ? conversationDelayMs(engaged)
                : firstReplyDelayMs({ chatType: message.chatType, called }),
              ...(ownerPrivate ? { bypassSoftCaps: true, segmentGapMs: [2_500, 4_500] as [number, number] } : {}),
              ...(message.chatType === 'group' && GROUP_CHAT_REASONS.has(decision.reason)
                ? { gapMs: [15_000, 45_000] as [number, number], maxWaitMs: 60_000 }
                : {}),
              ...(ownerPrivate && engaged ? { gapMs: [1_200, 2_000] as [number, number] } : {}),
              ...(ownerPrivate && !engaged ? { gapMs: [1_500, 3_000] as [number, number] } : {}),
            }
          : {}),
        onSent: (text: string) => this.log.appendSelf(message, text),
        shouldAbort: () => !isCurrent(),
        ...(this.deps.transport.setTyping !== undefined
          ? { typing: (on: boolean) => this.noteTyping(message, on) }
          : {}),
      },
      message,
      result.text,
      imageDescription,
      );
    } finally {
      this.delivering.delete(message.chatId);
    }
    if (!delivered) {
      const reason = isCurrent() ? (this.deps.governor?.skipReason?.() ?? 'send-failed') : 'superseded';
      // 被打断也要进「为什么不回」列表，否则 !why 里看不到
      if (reason === 'superseded') {
        this.pushIgnored({ message, decision: { action: 'ignore', budgetTokens: 0, reason } });
      }
      await this.recordIgnore(message, {
        reason,
        source: reason === 'superseded' ? 'policy' : 'governor',
        confidence: reason === 'superseded' ? 0.9 : 1,
      });
      console.warn(`[agent] not delivered chat=${message.chatId} reason=${reason}`);
      return;
    }

    // 发出去了才开观察窗口；没发出去的那条上面已经按 ignore 记过了
    this.deps.outcomes?.recordSent(message.chatId, message.chatType, result.text);

    // 谷价实际半价：账本按真实价格记，预算判断才准
    const multiplier = decision.context?.multiplier ?? 1;
    const usage = { ...result.usage, costCny: result.usage.costCny * multiplier };
    const turn: Turn = {
      v: 1,
      id: newId('turn'),
      input: message,
      capability,
      output: result.text,
      usage,
      startedAt,
      endedAt: this.deps.clock.now().toISOString(),
    };
    this.pushTurn(turn);
    this.ledger.record(turn);
    await this.recordEvent({
      type: 'turn',
      chatId: message.chatId,
      capability,
      tier,
      reason: decision.reason,
      action: 'speak',
      source: decision.source,
      confidence: decision.confidence,
      costCny: usage.costCny,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      ...this.decisionContext(decision),
    });
    console.log(
      `[agent] reply chat=${message.chatId} cap=${capability} tier=${tier} reason=${decision.reason} cost=${usage.costCny}`,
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
      role,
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
    if (role === 'owner' && message.chatType === 'private') {
      await learnFromOwnerTurn(this.deps.storage, message, this.deps.clock.now().toISOString()).catch(
        (error: unknown) => console.error('[memory-learn] 学习失败:', error),
      );
    }
  }

  /** 把决策时的峰谷/倍率带进事件，事后能解释清楚。 */
  /** 关系 + 场合：给策略层的「这时候适不适合开口」信号。 */
  private async socialContext(message: Message): Promise<SocialContext> {
    return buildSocialContext({
      message,
      now: this.deps.clock.now(),
      timezone: this.deps.schedule?.timezone,
      lines: this.log.linesOf(message.chatId).slice(-12).map((line) => ({
        at: line.at,
        text: line.text,
        ...(line.who !== undefined ? { who: line.who } : {}),
      })),
      ...(this.deps.relations !== undefined ? { relations: this.deps.relations } : {}),
    });
  }

  private decisionContext(decision: { context?: DecisionContext }): {
    activity?: string;
    priceLabel?: string;
    multiplier?: number;
  } {
    const context = decision.context;
    if (context === undefined) return {};
    return { activity: context.activity, priceLabel: context.label, multiplier: context.multiplier };
  }

  /**
   * 带外说一句（运维回复 / !do / 预算提醒……）。
   * 统一从这里发：发完必须回填短期上下文，否则下一轮她会忘了自己说过什么。
   */
  /** 主人 !body：状态 / 停 / why / 一句话意图。 */
  private async handleBodyCommand(arg: string): Promise<string> {
    const body = this.deps.body;
    if (body === undefined) return '身体接口没配（dashboard 没开 TIDEPOOL_BODY）';
    return runBodyCommand(body, arg);
  }

  private async say(
    message: { chatType: Message['chatType']; chatId: string },
    text: string,
    images?: Message['images'],
  ): Promise<void> {
    await this.deps.transport.send({
      chatType: message.chatType,
      chatId: message.chatId,
      text,
      ...(images !== undefined ? { images } : {}),
    });
    this.log.appendSelf(message, text);
  }

  /** 额度用完时别再装死：跟主人说一句，一天只提醒一次。 */
  private async notifyBudget(): Promise<void> {
    const day = dayKey(this.deps.clock.now());
    if (this.budgetNotifiedDay === day) return;
    this.budgetNotifiedDay = day;
    const owner = this.deps.identity.ownerIds[0];
    if (owner === undefined) return;
    try {
      const text = await pickCanned('budget', { statePath: this.deps.paths?.cannedState ?? PATHS.cannedState });
      if (this.deps.governor !== undefined && !(await this.deps.governor.gate('private', owner, text))) {
        return;
      }
      await this.deps.transport.send({ chatType: 'private', chatId: owner, text });
      this.log.appendSelf({ chatId: owner }, text);
      await this.deps.governor?.record('private', owner, text);
    } catch (error) {
      console.error('[agent] 预算提醒发送失败:', error);
    }
  }

  /** 上班时段把复杂问题攒起来，回一句「下班回你」。 */
  private async deferQuestion(message: Message, capability: Capability): Promise<void> {
    const queue = this.deps.deferQueue;
    if (queue === undefined) return;
    const item = await queue.enqueue({ chatId: message.chatId, text: message.text });

    // 同一波里只说一次「下班回你」，别每条都回
    const replyStatePath = this.deps.paths?.deferReplyState ?? PATHS.deferReplyState;
    let lastReplyAt = 0;
    try {
      lastReplyAt = Number(JSON.parse(await readFile(replyStatePath, 'utf8')).lastReplyAt ?? 0);
    } catch {
      lastReplyAt = 0;
    }
    if (this.deps.clock.now().getTime() - lastReplyAt < 30 * 60_000) {
      console.log(`[agent] defer-quiet chat=${message.chatId} id=${item.id}`);
      return;
    }

    const text = await pickCanned('defer', { statePath: this.deps.paths?.cannedState ?? PATHS.cannedState });
    if (
      this.deps.governor !== undefined &&
      !(await this.deps.governor.gate('private', message.chatId, text, {}, { maxWaitMs: 10_000 }))
    ) {
      console.log(`[agent] defer-gated chat=${message.chatId}`);
      return;
    }
    await this.deps.transport.send({ chatType: 'private', chatId: message.chatId, text });
    await this.deps.governor?.record('private', message.chatId, text);
    this.log.appendSelf(message, text);
    await writeFile(replyStatePath, JSON.stringify({ lastReplyAt: this.deps.clock.now().getTime() })).catch(() => undefined);
    await this.recordEvent({
      type: 'defer',
      chatId: message.chatId,
      capability,
      reason: 'defer-queued',
      action: 'defer',
      source: 'schedule',
      confidence: 0.9,
      expiresAt: new Date(this.deps.clock.now().getTime() + 6 * 3_600_000).toISOString(),
    });
    console.log(`[agent] defer chat=${message.chatId} id=${item.id}`);
  }

  private mentionsBot(message: Message): boolean {
    if (this.botId !== undefined && message.mentions.includes(this.botId)) return true;
    return (this.deps.aliases ?? []).some((alias) => message.text.includes(alias));
  }

  private pushTurn(turn: Turn): void {
    this.turns.push(turn);
    if (this.turns.length > TURNS_LIMIT) this.turns.splice(0, this.turns.length - TURNS_LIMIT);
  }

  private pushIgnored(entry: IgnoredMessage): void {
    this.ignored.push(entry);
    if (this.ignored.length > IGNORED_LIMIT) this.ignored.splice(0, this.ignored.length - IGNORED_LIMIT);
  }

  /** 统一记录一次沉默判断（带来源/置信度/失效时间），!why 与仪表盘共用。 */
  private async recordIgnore(
    message: Message,
    input: {
      reason: string;
      source: DecisionSource;
      action?: 'ignore' | 'defer' | 'leave' | 'speak';
      confidence?: number;
      expiresAt?: string;
      context?: DecisionContext;
      evidence?: Record<string, string | number | boolean>;
    },
  ): Promise<Decision> {
    return recordIgnoreDecision(
      {
        ...(this.deps.events !== undefined ? { events: this.deps.events } : {}),
        ...(this.deps.silenceOutcomes !== undefined ? { silenceOutcomes: this.deps.silenceOutcomes } : {}),
      },
      message,
      input,
    );
  }

  private async recordEvent(event: Omit<AgentEvent, 'v' | 'at'>): Promise<void> {
    try {
      await this.deps.events?.append(event);
    } catch (error) {
      console.error('[agent] 事件写入失败:', error);
    }
  }
}
