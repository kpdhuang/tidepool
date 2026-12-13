import type { Capability, Message } from '../core/types.js';
import type { ClockPort } from '../ports/clock.js';
import type {
  ActivitySnapshot,
  TierRouter,
  DecisionContext,
  ModelTier,
  PolicyEngineConfig,
  RouteDecision,
  SocialContext,
} from './types.js';
import { confidenceFor, decide, type Decision } from './decision.js';
import { DEFAULT_POLICY_CONFIG } from './types.js';

const formatterCache = new Map<string, Intl.DateTimeFormat>();

/** 取指定时区的「当天第几分钟」，用于价格窗口与静默时段。 */
export function minuteOfDay(date: Date, timezone: string): number {
  let formatter = formatterCache.get(timezone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
    });
    formatterCache.set(timezone, formatter);
  }
  const parts = formatter.formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

export function parseClock(value: string): number {
  const [hour, minute] = value.split(':');
  const h = Number(hour);
  const m = Number(minute);
  if (!Number.isFinite(h) || !Number.isFinite(m)) throw new Error(`非法时间: ${value}`);
  return h * 60 + m;
}

/** 支持跨午夜，例如 22:00 → 06:00。 */
export function inWindow(minute: number, from: string, to: string): boolean {
  const start = parseClock(from);
  const end = parseClock(to);
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end;
}

export function nameMentioned(text: string, aliases: readonly string[]): boolean {
  const normalized = text.trim();
  return aliases.some((alias) => alias.length > 0 && normalized.includes(alias));
}

const QUESTION_HINTS = [
  '吗', '怎么', '为什么', '如何', '能不能', '是不是', '多少', '哪',
  '谁', '什么', '几点', '行不行', '有没有', '可不可以',
];

export function looksLikeQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;
  return /[?？]\s*$/.test(trimmed) || QUESTION_HINTS.some((hint) => trimmed.includes(hint));
}

export function isMentioned(message: Message, botId: string): boolean {
  return botId.length > 0 && message.mentions.includes(botId);
}

export interface PolicyEngineDeps {
  clock?: ClockPort;
  /** 注入随机数，测试才能复现「谷底接话」 */
  random?: () => number;
  /** 模型升级路由（不传就沿用策略层自己的档位） */
  router?: TierRouter;
}

export interface DecideInput {
  message: Message;
  capability: Capability;
  spentTodayCny: number;
  /** 关系与场合信号（agent 提供；不传就按默认） */
  social?: SocialContext;
  /** 主人打开了「沉默时段群聊」：静默时段的群聊按谷时规则处理 */
  allowQuietGroup?: boolean;
}

/**
 * 策略引擎：价格窗口、静默时段、称呼识别、限流、决策，全在一个门面后面。
 * Agent 只依赖 decide()，不关心里面怎么算。
 */
export class PolicyEngine {
  private config: PolicyEngineConfig;
  private readonly clock: ClockPort;
  private readonly random: () => number;
  private readonly router: TierRouter | undefined;
  private readonly casualHistory = new Map<string, number[]>();
  private readonly engagedUntil = new Map<string, number>();
  private readonly engagedTurns = new Map<string, number>();

  constructor(config: PolicyEngineConfig = DEFAULT_POLICY_CONFIG, deps: PolicyEngineDeps = {}) {
    this.config = config;
    this.clock = deps.clock ?? { now: () => new Date() };
    this.random = deps.random ?? Math.random;
    this.router = deps.router;
  }

  /** 她刚被叫过、话题还没散：这段时间里算「正在参与对话」。 */
  inEngagedWindow(chatId: string, now: Date = this.clock.now()): boolean {
    return (this.engagedUntil.get(chatId) ?? 0) > now.getTime();
  }

  /** 换 bot 账号后更新识别目标，不用重启。 */
  setBotId(botId: string): void {
    this.config = { ...this.config, botId };
  }

  activityAt(now: Date = this.clock.now()): ActivitySnapshot {
    const minute = minuteOfDay(now, this.config.timezone);
    const quiet = this.config.quietHours;
    if (quiet !== undefined && inWindow(minute, quiet.from, quiet.to)) {
      return {
        level: 'quiet',
        label: 'quiet-hours',
        priceMultiplier: 1,
        profile: this.config.profiles.peak,
        minuteOfDay: minute,
      };
    }

    const weekday = new Intl.DateTimeFormat('en-GB', {
      timeZone: this.config.timezone,
      weekday: 'short',
    }).format(now);
    const isWeekday = !['Sat', 'Sun'].includes(weekday);
    const window = this.config.priceCalendar.find(
      (w) => inWindow(minute, w.from, w.to) && (w.weekdaysOnly !== true || isWeekday),
    );
    const priceMultiplier = window?.multiplier ?? 0.5;
    const level = priceMultiplier < 0.75 ? 'offpeak' : 'peak';
    return {
      level,
      label: window?.label ?? 'offpeak',
      priceMultiplier,
      profile: this.config.profiles[level],
      minuteOfDay: minute,
    };
  }

  /** 群白名单：未配置或为空时不做限制。 */
  isGroupAllowed(chatId: string): boolean {
    const allowed = this.config.allowedGroups;
    return allowed === undefined || allowed.length === 0 || allowed.includes(chatId);
  }

  decide(input: DecideInput): Decision {
    const now = this.clock.now();
    const base = this.activityAt(now);
    // 沉默时段放行群聊：把「静默」按谷时处理（价格不动，只放开接话规则）。
    const activity =
      base.level === 'quiet' && input.allowQuietGroup === true && input.message.chatType === 'group'
        ? { ...base, level: 'offpeak' as const, profile: this.config.profiles.offpeak }
        : base;
    const route = this.route(input, now, activity);
    const routed = this.applyRouter(input, route, now);
    const context: DecisionContext = {
      activity: activity.level,
      label: activity.label,
      multiplier: activity.priceMultiplier,
    };
    return decide({
      action: routed.action === 'model' ? 'speak' : 'ignore',
      reason: routed.reason,
      source: 'policy',
      confidence: confidenceFor(route.reason),
      chatId: input.message.chatId,
      capability: input.capability,
      messageId: input.message.id,
      ...(routed.tier !== undefined ? { tier: routed.tier } : {}),
      ...(routed.style !== undefined ? { style: routed.style } : {}),
      budgetTokens: routed.budgetTokens,
      context,
    });
  }

  /**
   * 路由层只做一件事：把策略层给的档位换成更便宜/更贵的档。
   * 群聊一律 fast；私聊里明确要求升级、或追问上一轮没答好，才可能上强档。
   */
  private applyRouter(input: DecideInput, route: RouteDecision, now: Date): RouteDecision {
    if (this.router === undefined || route.action !== 'model') return route;
    const decision = this.router.route({
      text: input.message.text,
      chatId: input.message.chatId,
      chatType: input.message.chatType,
      capability: input.capability,
      ...(route.tier !== undefined ? { tier: route.tier } : {}),
      now,
    });
    if (decision.kind === 'plain') {
      const styled = decision.style === undefined ? route : { ...route, style: decision.style };
      return decision.tier === route.tier ? styled : { ...styled, tier: decision.tier };
    }
    const budgets = this.config.budgets;
    return {
      ...route,
      tier: decision.tier,
      reason: decision.reason,
      budgetTokens: decision.tier === 'strong' ? budgets.strong : budgets.fast,
    };
  }

  private route(input: DecideInput, now: Date, activity: ActivitySnapshot): RouteDecision {
    const { message, capability, spentTodayCny, social } = input;
    const exhausted = spentTodayCny >= this.config.dailyCostCny;
    const budgets = this.config.budgets;
    const nowMs = now.getTime();

    // 0. 群白名单：不在名单里的群一律沉默（连主人指令也不执行）
    if (message.chatType === 'group' && !this.isGroupAllowed(message.chatId)) {
      return { action: 'ignore', budgetTokens: 0, reason: 'group-not-allowed' };
    }

    // 1. 运维通道：永远放行
    if (capability === 'L3') {
      return { action: 'model', tier: 'strong', budgetTokens: budgets.strong, reason: 'owner-command' };
    }

    // 2. 主人私聊：不受峰谷影响。
    //    群里峰价只认 @/她；谷价给一点自主跟随话题的概率。
    if (capability === 'L2') {
      if (exhausted) return { action: 'ignore', budgetTokens: 0, reason: 'budget-exhausted' };
      if (message.chatType === 'group') {
        const ownerCalled =
          this.config.groupReplyOnMention &&
          (isMentioned(message, this.config.botId) || nameMentioned(message.text, this.config.aliases));
        if (!ownerCalled) {
          // 刚被主人叫过：窗口内的下一句是接着说，不是「随机主动接话」，别用概率把它丢掉。
          const engaged = (this.engagedUntil.get(message.chatId) ?? 0) > nowMs;
          if (engaged) {
            const turns = this.engagedTurns.get(message.chatId) ?? 0;
            if (turns >= this.maxEngagedTurns()) {
              this.engagedUntil.delete(message.chatId);
              this.engagedTurns.delete(message.chatId);
              return { action: 'ignore', budgetTokens: 0, reason: 'topic-closed' };
            }
            if (this.tryAcquire(message.chatId, now, activity.profile.maxPerHour, 0)) {
              this.engagedTurns.set(message.chatId, turns + 1);
              this.engagedUntil.set(message.chatId, nowMs + this.followUpMs());
              return {
                action: 'model',
                tier: looksLikeQuestion(message.text) ? 'strong' : 'fast',
                budgetTokens: budgets.fast,
                reason: 'owner-followup',
              };
            }
          }
          const veto = this.socialVeto(social);
          if (veto !== undefined) return { action: 'ignore', budgetTokens: 0, reason: veto };
          if (activity.level !== 'offpeak') {
            return {
              action: 'ignore',
              budgetTokens: 0,
              reason: activity.level === 'quiet' ? 'quiet-hours' : 'peak-mention-only',
            };
          }
          if (this.random() >= this.casualChance(activity.profile.casualProbability, social)) {
            return { action: 'ignore', budgetTokens: 0, reason: 'casual-miss' };
          }
          if (!this.tryAcquire(message.chatId, now, activity.profile.maxPerHour)) {
            return { action: 'ignore', budgetTokens: 0, reason: 'rate-limited' };
          }
          return {
            action: 'model',
            tier: activity.profile.tier,
            budgetTokens: budgets.fast,
            reason: 'owner-group-casual',
          };
        }
        this.engagedUntil.set(message.chatId, nowMs + this.followUpMs());
        this.engagedTurns.set(message.chatId, 0);
      }
      if (looksLikeQuestion(message.text)) {
        return { action: 'model', tier: 'strong', budgetTokens: budgets.strong, reason: 'owner-question' };
      }
      return { action: 'model', tier: 'fast', budgetTokens: budgets.fast, reason: 'owner-chat' };
    }

    // 2.5 隐私边界：群里打听别人私事，不接（主人自己的 L2 不受限）
    if (message.chatType === 'group' && social?.sensitive === true) {
      return { action: 'ignore', budgetTokens: 0, reason: 'boundary-topic' };
    }

    // 3. 群聊：被 @ 或叫名字是职责，任何时段都回
    const called =
      message.chatType === 'group' &&
      this.config.groupReplyOnMention &&
      (isMentioned(message, this.config.botId) || nameMentioned(message.text, this.config.aliases));

    if (called) {
      if (exhausted) return { action: 'ignore', budgetTokens: 0, reason: 'budget-exhausted' };
      this.engagedUntil.set(message.chatId, nowMs + this.followUpMs());
      this.engagedTurns.set(message.chatId, 0);
      return {
        action: 'model',
        tier: activity.profile.tier,
        budgetTokens: budgets.fast,
        reason: 'group-called',
      };
    }

    if (message.chatType !== 'group') {
      return { action: 'ignore', budgetTokens: 0, reason: 'stranger-silent' };
    }

    const follow = this.followUpDecision(message, now, activity, budgets);
    if (follow !== undefined) return follow;

    const veto = this.socialVeto(social);
    if (veto !== undefined) return { action: 'ignore', budgetTokens: 0, reason: veto };

    // 4. 没被叫：只有谷底才可能主动接话
    if (activity.level === 'quiet') {
      return { action: 'ignore', budgetTokens: 0, reason: 'quiet-hours' };
    }
    if (exhausted) {
      return { action: 'ignore', budgetTokens: 0, reason: 'budget-exhausted' };
    }
    if (activity.level !== 'offpeak') {
      return { action: 'ignore', budgetTokens: 0, reason: 'peak-mention-only' };
    }
    if (this.random() >= this.casualChance(activity.profile.casualProbability, social)) {
      return { action: 'ignore', budgetTokens: 0, reason: 'casual-miss' };
    }
    if (!this.tryAcquire(message.chatId, now, activity.profile.maxPerHour)) {
      return { action: 'ignore', budgetTokens: 0, reason: 'rate-limited' };
    }

    const scaled = Math.round(budgets.fast / Math.max(0.1, activity.priceMultiplier));
    return {
      action: 'model',
      tier: activity.profile.tier,
      budgetTokens: Math.min(budgets.strong, scaled),
      reason: 'offpeak-casual',
    };
  }

  /** 吵架/不熟的群，不主动插话；被叫例外（在调用处已排除）。 */
  private socialVeto(social: SocialContext | undefined): string | undefined {
    if (social === undefined) return undefined;
    if (social.occasion === 'argument') return 'argument-avoid';
    if (social.groupFamiliarity !== undefined && social.groupFamiliarity < 0.12) return 'unfamiliar-group';
    return undefined;
  }

  /** 有人接梗时稍微更愿意凑热闹。 */
  private casualChance(base: number, social: SocialContext | undefined): number {
    let chance = base;
    if (social?.occasion === 'banter') chance *= 1.5;
    // 沉默后老被追问，下次稍微更愿意接；最多 +25%
    if (social?.silenceRegret !== undefined) chance *= 1 + Math.min(0.25, social.silenceRegret * 0.25);
    return Math.min(1, chance);
  }

  private followUpMs(): number {
    return this.config.followUpMs ?? 600_000;
  }

  private maxEngagedTurns(): number {
    return this.config.maxEngagedTurns ?? 12;
  }

  private followUpProbability(): number {
    return this.config.followUpProbability ?? 0.9;
  }

  /** 被叫后的 60 秒内，允许顺着当前话题接；没有新消息就自然过期。 */
  private followUpDecision(
    message: Message,
    now: Date,
    activity: ActivitySnapshot,
    budgets: Record<ModelTier, number>,
  ): RouteDecision | undefined {
    if (message.chatType !== 'group') return undefined;
    const nowMs = now.getTime();
    const until = this.engagedUntil.get(message.chatId) ?? 0;
    if (until <= nowMs) {
      this.engagedUntil.delete(message.chatId);
      this.engagedTurns.delete(message.chatId);
      return undefined;
    }
    // 窗口内每条新消息都把窗口续上：话题还在继续就别提前退场
    this.engagedUntil.set(message.chatId, nowMs + this.followUpMs());
    const turns = this.engagedTurns.get(message.chatId) ?? 0;
    if (turns >= this.maxEngagedTurns()) {
      this.engagedUntil.delete(message.chatId);
      this.engagedTurns.delete(message.chatId);
      return { action: 'ignore', budgetTokens: 0, reason: 'topic-closed' };
    }
    if (this.random() >= this.followUpProbability()) {
      return { action: 'ignore', budgetTokens: 0, reason: 'topic-follow-miss' };
    }
    if (!this.tryAcquire(message.chatId, now, activity.profile.maxPerHour)) {
      return { action: 'ignore', budgetTokens: 0, reason: 'rate-limited' };
    }
    this.engagedTurns.set(message.chatId, turns + 1);
    return {
      action: 'model',
      tier: activity.profile.tier,
      budgetTokens: budgets.fast,
      reason: 'topic-follow',
    };
  }

  private tryAcquire(
    chatId: string,
    now: Date,
    maxPerHour: number,
    minIntervalMs: number = this.config.minIntervalMs,
  ): boolean {
    const cutoff = now.getTime() - 3_600_000;
    const history = (this.casualHistory.get(chatId) ?? []).filter((ts) => ts > cutoff);
    const last = history[history.length - 1];
    if (history.length >= maxPerHour) {
      this.casualHistory.set(chatId, history);
      return false;
    }
    if (last !== undefined && now.getTime() - last < minIntervalMs) {
      this.casualHistory.set(chatId, history);
      return false;
    }
    history.push(now.getTime());
    this.casualHistory.set(chatId, history);
    return true;
  }
}
