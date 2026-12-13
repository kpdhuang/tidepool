import type { Capability } from '../core/types.js';

export type ModelTier = 'local' | 'fast' | 'strong';
export type ActivityLevel = 'peak' | 'offpeak' | 'quiet';
export type OccasionKind = 'normal' | 'argument' | 'banter' | 'cold' | 'late';

/** 关系与场合信号：由 agent 算好传给策略层，策略层保持纯函数。 */
export interface SocialContext {
  occasion?: OccasionKind;
  senderFamiliarity?: number;
  groupFamiliarity?: number;
  /** 命中隐私边界（打听别人私事） */
  sensitive?: boolean;
  /** 沉默后悔率 0–1：沉默后被追问的比例 */
  silenceRegret?: number;
}

export interface PriceWindow {
  label: string;
  /** HH:MM，本地时区 */
  from: string;
  to: string;
  /** 1 = 峰价，0.5 = 半价 */
  multiplier: number;
  /** 仅工作日生效（周末/节假日全天谷价） */
  weekdaysOnly?: boolean;
}

export interface ActivityProfile {
  /** 谷底时主动接话的概率 */
  casualProbability: number;
  /** 每小时最多主动接话次数 */
  maxPerHour: number;
  tier: ModelTier;
}

export interface PolicyEngineConfig {
  timezone: string;
  botId: string;
  groupReplyOnMention: boolean;
  /** 群里对她的称呼 */
  aliases: readonly string[];
  /** 只允许这些群；不设置或为空表示不限制 */
  allowedGroups?: readonly string[];
  dailyCostCny: number;
  /** 同一会话两次主动接话的最小间隔 */
  minIntervalMs: number;
  /** 被叫后的话题跟随窗口（毫秒） */
  followUpMs?: number;
  /** 窗口内没被叫时接话的概率 */
  followUpProbability?: number;
  /** 一次话题最多接几轮，超过就闭环收尾 */
  maxEngagedTurns?: number;
  budgets: Record<ModelTier, number>;
  priceCalendar: readonly PriceWindow[];
  quietHours?: { from: string; to: string };
  profiles: Record<Exclude<ActivityLevel, 'quiet'>, ActivityProfile>;
}

export interface ActivitySnapshot {
  level: ActivityLevel;
  label: string;
  priceMultiplier: number;
  profile: ActivityProfile;
  minuteOfDay: number;
}

export type RouteAction = 'ignore' | 'model';

/** 决策发生时的环境，用于事后解释「为什么说 / 为什么不说」。 */
export interface DecisionContext {
  activity: ActivityLevel;
  /** 价格窗口名，比如 peak / offpeak */
  label: string;
  multiplier: number;
}

export interface RouteDecision {
  action: RouteAction;
  tier?: ModelTier;
  budgetTokens: number;
  reason: string;
  /** 输出长度要求：brief = 这条只想要短答 */
  style?: 'brief' | 'normal';
  context?: DecisionContext;
}

export const DEFAULT_POLICY_CONFIG: PolicyEngineConfig = {
  timezone: 'Asia/Shanghai',
  botId: '',
  groupReplyOnMention: true,
  aliases: [],
  allowedGroups: undefined,
  dailyCostCny: 1,
  minIntervalMs: 15_000,
  // 被叫一次之后，这个话题跟着聊 5 分钟（原来 60 秒，基本刚开口就过期）
  followUpMs: 5 * 60_000,
  followUpProbability: 0.6,
  budgets: { local: 200, fast: 400, strong: 1200 },
  priceCalendar: [
    { label: 'peak', from: '09:00', to: '12:00', multiplier: 1, weekdaysOnly: true },
    { label: 'peak', from: '14:00', to: '18:00', multiplier: 1, weekdaysOnly: true },
    { label: 'offpeak', from: '00:00', to: '09:00', multiplier: 0.5 },
    { label: 'offpeak', from: '12:00', to: '14:00', multiplier: 0.5 },
    { label: 'offpeak', from: '18:00', to: '00:00', multiplier: 0.5 },
  ],
  quietHours: { from: '02:00', to: '07:30' },
  profiles: {
    peak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' },
    offpeak: { casualProbability: 0.12, maxPerHour: 18, tier: 'fast' },
  },
};

/**
 * 模型路由：用户只表达需求（要多认真 / 要快），选哪个模型是内部实现。
 * 门槛只有一个：每天上强档的次数与花费有硬上限。
 */
export interface ModelRoutingConfig {
  /** 每天最多几次强档（0 = 停用强档） */
  strongDailyLimit: number;
  /** 强档每天最多花多少人民币（0 = 不按钱限制） */
  strongCostCapCny: number;
  /** 上一轮便宜档回复后多久内追问才算「升级」 */
  escalationWindowMs: number;
  /** 这条消息里明确要求「认真」的说法（只影响这一条） */
  qualityKeywords: readonly string[];
  /** 这条消息里明确要求「快/省」的说法（只影响这一条） */
  speedKeywords: readonly string[];
  /** 强档是否也吃峰谷折扣（中转站 GPT 不吃，DeepSeek 吃） */
  strongPeakDiscount: boolean;
}

export const DEFAULT_MODEL_ROUTING: ModelRoutingConfig = {
  strongDailyLimit: 3,
  strongCostCapCny: 0.5,
  escalationWindowMs: 5 * 60_000,
  qualityKeywords: ['认真', '仔细', '深入', '准确', '严谨', '重要', '好好想', '慢慢想'],
  speedKeywords: ['简单说', '快点', '随便', '一句话'],
  strongPeakDiscount: false,
};

/** 策略层只依赖这个窄接口；具体路由和配额在 app 层实现。 */
export interface TierRouter {
  route(input: {
    text: string;
    chatId: string;
    chatType: 'private' | 'group';
    capability: Capability;
    tier?: ModelTier;
    now: Date;
  }): { tier: ModelTier; reason: string; kind: 'plain' | 'upgraded' | 'quota-blocked'; style?: 'brief' | 'normal' };
}
