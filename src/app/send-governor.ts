import { readFile, stat, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { PATHS } from './paths.js';
import { isSendCooling, recordSendFailure, recordSendSuccess } from './send-health.js';
import { countInWindow } from '../core/rate-window.js';
import { allow, defer, deny, type GovernanceVerdict } from '../core/governance.js';

/** 发送治理：限速、去重、冷却。目标不是省钱，是别让 QQ 觉得这是个机器人。 */
export interface GovernorConfig {
  /** 私聊两条之间的最小间隔（随机范围） */
  privateGapMs: [number, number];
  /** 群聊最小间隔 */
  groupGapMs: [number, number];
  /** 全局每分钟上限 */
  perMinute: number;
  /** 同一个会话在 burstWindowMs 内最多发多少条（防连珠炮；按会话算，别串台） */
  burstMax: number;
  burstWindowMs: number;
  /** 每天上限 */
  dailyCap: number;
  /** 同一条文本多久内不重复（只对 ≥8 字生效） */
  dedupeMs: number;
  minDedupeChars: number;
  /** 风控/掉线标记文件，出现即暂停发送 */
  pausedFlags: string[];
  /** 标记文件多久内有效 */
  pausedTtlMs: number;
  /** 每窗口条数里最多几张图 */
  imageWindow: number;
  /** 每窗口条数里最多几个链接 */
  linkWindow: number;
  /** 每个会话每小时上限 */
  chatHourlyCap: { private: number; group: number };
}

export const DEFAULT_GOVERNOR: GovernorConfig = {
  privateGapMs: [40_000, 240_000],
  groupGapMs: [180_000, 600_000],
  perMinute: 2,
  burstMax: 12,
  burstWindowMs: 10 * 60_000,
  dailyCap: 500,
  dedupeMs: 7 * 24 * 3_600_000,
  minDedupeChars: 8,
  pausedFlags: ['data/qq-flapping', 'data/qq-risk-controlled'],
  pausedTtlMs: 6 * 3_600_000,
  imageWindow: 20,
  linkWindow: 20,
  chatHourlyCap: { private: 40, group: 12 },
};

interface SendState {
  day: string;
  count: number;
  lastByChat: Record<string, number>;
  global: number[];
  texts: Record<string, number>;
  /** 最近 10 条发送的记录，用来限图片/链接 */
  recent: Array<{ at: number; image: boolean; link: boolean }>;
  /** 每个会话最近一小时的发送时间 */
  hourly: Record<string, number[]>;
}

function emptyState(): SendState {
  return { day: '', count: 0, lastByChat: {}, global: [], texts: {}, recent: [], hourly: {} };
}

/** 一次发送的附加标记。 */
export interface SendFlags {
  hasImage?: boolean;
  hasLink?: boolean;
  /**
   * 同一条回复拆出来的后续分段/表情：不套用「两条独立消息之间」的间隔，
   * 但仍然计入限速、去重和图片/链接上限。
   */
  burst?: boolean;
}

export type Decision =
  | { action: 'send' }
  | { action: 'wait'; waitMs: number; reason: 'per-minute' | 'chat-gap' }
  | { action: 'skip'; reason: 'paused' | 'duplicate' | 'daily-cap' | 'image-cap' | 'link-cap' | 'chat-hourly' | 'burst-cap' };

/**
 * 治理内核视图：发送侧三态 → allow / defer / deny。
 * 行为不变，只给统一内核一个入口；send-governor 的主逻辑仍是纯函数。
 */
export function toGovernanceVerdict(decision: Decision): GovernanceVerdict {
  if (decision.action === 'send') return allow();
  if (decision.action === 'wait') return defer(decision.waitMs, decision.reason);
  return deny(decision.reason);
}

export interface DecideInput {
  now: number;
  chatType: 'private' | 'group';
  chatId: string;
  text: string;
  day: string;
  paused: boolean;
  hasImage?: boolean;
  hasLink?: boolean;
  burst?: boolean;
  config: GovernorConfig;
  random: () => number;
}

/** 纯决策：给定状态和这条消息，返回发 / 等 / 不发。 */
export function decideSend(state: SendState, input: DecideInput): Decision {
  if (input.paused) return { action: 'skip', reason: 'paused' };

  const config = input.config;
  if (input.text.length >= config.minDedupeChars) {
    const last = state.texts[input.text];
    if (last !== undefined && input.now - last < config.dedupeMs) {
      return { action: 'skip', reason: 'duplicate' };
    }
  }

  if (input.hasImage === true) {
    const window = state.recent.slice(-(config.imageWindow - 1));
    if (window.some((item) => item.image)) return { action: 'skip', reason: 'image-cap' };
  }
  if (input.hasLink === true) {
    const window = state.recent.slice(-(config.linkWindow - 1));
    if (window.some((item) => item.link)) return { action: 'skip', reason: 'link-cap' };
  }

  if (state.day === input.day && state.count >= config.dailyCap) {
    return { action: 'skip', reason: 'daily-cap' };
  }

  // 同一条回复拆出来的后续分段不算「新的一条」：首段已经过闸门，
  // 这里再按分钟/突发卡，会把一句话拆成几十秒才说完。
  if (input.burst !== true) {
    // 每小时上限只算「新开一条回复」；同一条回复拆出来的后续分段不重复计数，
    // 否则她自己把额度发完，对话中间就突然沉默了。
    const hourly = countInWindow(state.hourly[input.chatId] ?? [], input.now, 3_600_000);
    if (hourly >= config.chatHourlyCap[input.chatType]) {
      return { action: 'skip', reason: 'chat-hourly' };
    }
    const inMinute = state.global.filter((ts) => input.now - ts < 60_000);
    if (inMinute.length >= config.perMinute) {
      const oldest = Math.min(...inMinute);
      return { action: 'wait', waitMs: oldest + 60_000 - input.now, reason: 'per-minute' };
    }

    // 按会话算：私聊连聊十几句，不该把群里的回复额度一起吃掉。
    const chatBurst = countInWindow(state.hourly[input.chatId] ?? [], input.now, config.burstWindowMs);
    if (chatBurst >= config.burstMax) {
      return { action: 'skip', reason: 'burst-cap' };
    }
  }

  if (input.burst !== true) {
    const range = input.chatType === 'private' ? config.privateGapMs : config.groupGapMs;
    const lastChat = state.lastByChat[input.chatId];
    if (lastChat !== undefined) {
      const gap = range[0] + Math.floor(input.random() * (range[1] - range[0]));
      if (input.now - lastChat < gap) {
        return { action: 'wait', waitMs: gap - (input.now - lastChat), reason: 'chat-gap' };
      }
    }
  }

  return { action: 'send' };
}

export class SendGovernor {
  private state: SendState | null = null;
  private readonly config: GovernorConfig;

  constructor(
    private readonly options: {
      statePath?: string;
      /** 发送失败熔断状态文件 */
      healthPath?: string;
      config?: Partial<GovernorConfig>;
      now?: () => number;
      random?: () => number;
      /** 测试用：把 sleep 换掉 */
      pause?: (ms: number) => Promise<void>;
    } = {},
  ) {
    this.config = { ...DEFAULT_GOVERNOR, ...options.config };
  }

  private now(): number {
    return this.options.now?.() ?? Date.now();
  }

  private day(): string {
    const date = new Date(this.now());
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  private async paused(): Promise<boolean> {
    const now = this.now();
    if (await isSendCooling(this.options.healthPath ?? PATHS.sendHealth, now)) return true;
    for (const flag of this.config.pausedFlags) {
      try {
        const info = await stat(flag);
        if (now - info.mtimeMs < this.config.pausedTtlMs) return true;
      } catch {
        // 没有标记就是没暂停
      }
    }
    return false;
  }

  private async load(): Promise<SendState> {
    if (this.state !== null) return this.state;
    const path = this.options.statePath;
    if (path === undefined) {
      this.state = emptyState();
      return this.state;
    }
    try {
      const raw = JSON.parse(await readFile(path, 'utf8')) as Partial<SendState>;
      this.state = {
        day: raw.day ?? '',
        count: raw.count ?? 0,
        lastByChat: raw.lastByChat ?? {},
        global: (raw.global ?? []).filter((ts) => this.now() - ts < 300_000),
        texts: raw.texts ?? {},
        recent: (raw.recent ?? []).slice(-10),
        hourly: Object.fromEntries(
          Object.entries(raw.hourly ?? {}).map(([key, list]) => [
            key,
            (list as number[]).filter((ts) => this.now() - ts < 3_600_000),
          ]),
        ),
      };
    } catch {
      this.state = emptyState();
    }
    return this.state;
  }

  private async save(): Promise<void> {
    const path = this.options.statePath;
    if (path === undefined || this.state === null) return;
    await writeFile(path, JSON.stringify(this.state));
  }

  /**
   * 等够间隔再放行；重复/超限返回 false。
   * waitMs 上限 5 分钟，避免一个对话卡死太久。
   */
  async isPaused(): Promise<boolean> {
    return this.paused();
  }

  /** 发送失败时记一笔，连续失败会进冷却。 */
  async noteFailure(): Promise<void> {
    await recordSendFailure(this.options.healthPath ?? PATHS.sendHealth, this.now());
  }

  /** 发送成功清空失败计数（没失败就不写盘）。 */
  async noteSuccess(): Promise<void> {
    const path = this.options.healthPath ?? PATHS.sendHealth;
    try {
      const raw = JSON.parse(await readFile(path, 'utf8')) as { failures?: number };
      if ((raw.failures ?? 0) === 0) return;
    } catch {
      return;
    }
    await recordSendSuccess(path);
  }

  private skipReasonValue: string | undefined;

  /** 上一次 gate 被跳过的原因（用于事件里说明「为什么没发」）。 */
  skipReason(): string | undefined {
    return this.skipReasonValue;
  }

  async gate(
    chatType: 'private' | 'group',
    chatId: string,
    text: string,
    flags: SendFlags = {},
    options: {
      maxWaitMs?: number;
      gapMs?: [number, number];
      bypassSoftCaps?: boolean;
      /** 连「同一句话不重发」也跳过（主人私聊不限） */
      bypassDedupe?: boolean;
    } = {},
  ): Promise<boolean> {
    const state = await this.load();
    // 会话间隔只抽一次：等待后重试时若重新抽到更大的间隔，会被误判成「等不到」而丢消息。
    const gapRandom = (this.options.random ?? Math.random)();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const now = this.now();
      const bypass = options.bypassSoftCaps === true;
      const effectiveConfig = {
        ...this.config,
        ...(bypass
          ? {
              // 主人私聊要快，但不能没有聚合上限：0.2 秒一条连发是机器特征
              perMinute: Math.max(this.config.perMinute, 30),
              burstMax: Math.max(this.config.burstMax, 300),
              dailyCap: Math.max(this.config.dailyCap, 600),
              dedupeMs: options.bypassDedupe === true ? 0 : this.config.dedupeMs,
              chatHourlyCap: {
                private: Math.max(this.config.chatHourlyCap.private, 300),
                group: this.config.chatHourlyCap.group,
              },
            }
          : {}),
        ...(options.gapMs === undefined
          ? {}
          : {
              privateGapMs: chatType === 'private' ? options.gapMs : this.config.privateGapMs,
              groupGapMs: chatType === 'group' ? options.gapMs : this.config.groupGapMs,
            }),
      };
      const decision = decideSend(state, {
        now,
        chatType,
        chatId,
        text,
        day: this.day(),
        paused: await this.paused(),
        ...flags,
        config: effectiveConfig,
        random: () => gapRandom,
      });
      if (decision.action === 'skip') {
        this.skipReasonValue = decision.reason;
        console.warn(`[governor] skip chat=${chatId} reason=${decision.reason}`);
        return false;
      }
      if (decision.action === 'send') return true;
      if (decision.waitMs > (options.maxWaitMs ?? 600_000)) return true;
      if (decision.reason !== undefined) {
        console.log(`[governor] wait chat=${chatId} reason=${decision.reason} ${Math.round(decision.waitMs / 1000)}s`);
      }
      const wait = Math.min(decision.waitMs, 300_000);
      await (this.options.pause ?? ((ms: number) => sleep(ms)))(wait);
      // 会话间隔只差时间：等这一次就够了，别因为随机重算又等一轮
      if (decision.reason === 'chat-gap') return true;
    }
    return false;
  }

  /** 发送成功后调用，记账。 */
  async record(
    _chatType: 'private' | 'group',
    chatId: string,
    text: string,
    flags: SendFlags = {},
  ): Promise<void> {
    const state = await this.load();
    const now = this.now();
    const day = this.day();
    if (state.day !== day) {
      state.day = day;
      state.count = 0;
    }
    state.count += 1;
    state.lastByChat[chatId] = now;
    state.global = [...state.global.filter((ts) => now - ts < 300_000), now];
    if (text.length >= this.config.minDedupeChars) state.texts[text] = now;
    state.recent = [...state.recent, { at: now, image: flags.hasImage === true, link: flags.hasLink === true }].slice(-10);
    state.hourly[chatId] = [...(state.hourly[chatId] ?? []).filter((ts) => now - ts < 3_600_000), now];
    const cutoff = now - this.config.dedupeMs;
    for (const [key, ts] of Object.entries(state.texts)) {
      if (ts < cutoff) delete state.texts[key];
    }
    await this.save();
  }
}
