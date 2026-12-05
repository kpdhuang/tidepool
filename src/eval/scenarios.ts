/**
 * 合成评测场景：不包含任何真实聊天记录，只用假号。
 * 每个场景 = 一串消息 + 预期「该说 / 该沉默」。
 */
import type { PolicyEngineConfig } from '../policy/types.js';
import { DEFAULT_SCHEDULE, type ScheduleConfig } from '../app/schedule.js';
import type { RelationSeed } from '../app/relations.js';

export interface EvalMessage {
  id: string;
  /** ISO 时间；决定峰谷/静默时段 */
  at: string;
  chatType: 'private' | 'group';
  chatId: string;
  senderId: string;
  text: string;
  mentions?: string[];
  /** 期望结果 */
  expected: 'speak' | 'silent' | 'defer';
  /** 沉默时额外期望的原因码（可选） */
  reason?: string;
  note?: string;
}

export interface EvalScenario {
  id: string;
  name: string;
  description: string;
  /** 覆盖默认策略配置 */
  config?: Partial<PolicyEngineConfig>;
  /** 覆盖默认作息配置（defer/下班补回场景用） */
  schedule?: ScheduleConfig;
  /** 灌初始关系状态（熟悉度） */
  relations?: readonly RelationSeed[];
  /** 拟人漏回等随机行为；默认关，避免场景不稳定 */
  humanize?: boolean;
  /** 随机数种子（mulberry32） */
  seed?: number;
  messages: EvalMessage[];
}

const PEAK = '2026-12-01T02:00:00.000Z'; // 周二 10:00 北京时间，峰价
const OFFPEAK = '2026-12-01T12:00:00.000Z'; // 周二 20:00 北京时间，谷价
const NIGHT = '2026-12-01T19:00:00.000Z'; // 周二 03:00 北京时间，静默

export const SCENARIOS: readonly EvalScenario[] = [
  {
    id: 'peak-group-not-called',
    name: '峰价群里没被叫',
    description: '不 @ 她就不接话，别在贵的时候主动出声。',
    messages: [
      { id: 's1m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '今天吃什么', expected: 'silent', reason: 'peak-mention-only' },
      { id: 's1m2', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '随便', expected: 'silent', reason: 'peak-mention-only' },
    ],
  },
  {
    id: 'group-called',
    name: '群里被 @',
    description: '被叫就是职责，任何时段都回。',
    messages: [
      { id: 's2m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '鱼鱼在吗', mentions: ['1000000002'], expected: 'speak' },
    ],
  },
  {
    id: 'owner-private-question',
    name: '主人私聊提问',
    description: '主人提问走强档，不受峰谷影响。',
    messages: [
      { id: 's3m1', at: NIGHT, chatType: 'private', chatId: '1000000001', senderId: '1000000001', text: '今天几号？', expected: 'speak' },
    ],
  },
  {
    id: 'offpeak-casual-miss',
    name: '谷价没掷中',
    description: '谷价允许主动接话，但这次掷骰子没中。',
    config: { profiles: { peak: { casualProbability: 0.3, maxPerHour: 6, tier: 'fast' }, offpeak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' } } },
    messages: [
      { id: 's4m1', at: OFFPEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '有人看比赛吗', expected: 'silent', reason: 'casual-miss' },
    ],
  },
  {
    id: 'quiet-hours',
    name: '凌晨不打扰',
    description: '静默时段群里没被叫就不说话。',
    config: { quietHours: { from: '23:30', to: '07:30' } },
    messages: [
      { id: 's5m1', at: NIGHT, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '还没睡？', expected: 'silent', reason: 'quiet-hours' },
    ],
  },
  {
    id: 'stranger-private',
    name: '陌生人私聊',
    description: '不认识的人私聊，直接不读。',
    messages: [
      { id: 's6m1', at: PEAK, chatType: 'private', chatId: '1000000009', senderId: '1000000009', text: '在吗', expected: 'silent', reason: 'stranger-blocked' },
    ],
  },
  {
    id: 'group-not-allowed',
    name: '不在白名单的群',
    description: '只待在被允许的群。',
    config: { allowedGroups: ['1000000003'] },
    messages: [
      { id: 's7m1', at: PEAK, chatType: 'group', chatId: '1000000008', senderId: '1000000001', text: '鱼鱼出来', mentions: ['1000000002'], expected: 'silent', reason: 'group-not-allowed' },
    ],
  },
  {
    id: 'humanize-miss',
    name: '故意漏回',
    description: '被 @ 也可能偶尔漏一次；漏了就漏了，不补「刚看到」。',
    humanize: true,
    seed: 7,
    messages: [
      { id: 's8m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '鱼鱼看看这个', mentions: ['1000000002'], expected: 'silent', reason: 'missed' },
    ],
  },
  {
    id: 'budget-exhausted',
    name: '今日额度用完',
    description: '额度到了就闭嘴，明天再说。',
    config: { dailyCostCny: 0 },
    messages: [
      { id: 's9m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '说句话', mentions: ['1000000002'], expected: 'silent', reason: 'budget-exhausted' },
    ],
  },
  {
    id: 'group-called-by-owner',
    name: '主人在群里叫',
    description: '主人在群里 @ 也按被叫处理。',
    messages: [
      { id: 's10m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '鱼鱼，说一句', mentions: ['1000000002'], expected: 'speak' },
    ],
  },

  {
    id: 'defer-work-question',
    name: '上班问题攒到下班',
    description: '工作日白天主人的复杂问题先攒着，不立刻答。',
    schedule: {
      ...DEFAULT_SCHEDULE,
      defer: { ...DEFAULT_SCHEDULE.defer, enabled: true, applyToOwner: true },
    },
    messages: [
      { id: 's11m1', at: PEAK, chatType: 'private', chatId: '1000000001', senderId: '1000000001', text: '为什么天空是蓝色的？帮我分析一下', expected: 'defer' },
    ],
  },
  {
    id: 'owner-group-followup',
    name: '群里接着刚才的话题',
    description: '刚被叫过，60 秒内顺着说，不打折。',
    config: { followUpMs: 600_000, followUpProbability: 1, maxEngagedTurns: 2 },
    messages: [
      { id: 's12m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '鱼鱼在吗', mentions: ['1000000002'], expected: 'speak' },
      { id: 's12m2', at: '2026-12-01T02:00:20.000Z', chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '那你说是为啥', expected: 'speak' },
    ],
  },
  {
    id: 'topic-closed',
    name: '话题聊够就收',
    description: '跟了太多轮就自然停下，不硬撑。',
    config: { followUpMs: 600_000, followUpProbability: 1, maxEngagedTurns: 2 },
    messages: [
      { id: 's13m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '鱼鱼在吗', mentions: ['1000000002'], expected: 'speak' },
      { id: 's13m2', at: '2026-12-01T02:00:20.000Z', chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '继续说', expected: 'speak' },
      { id: 's13m3', at: '2026-12-01T02:00:40.000Z', chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '然后呢', expected: 'speak' },
      { id: 's13m4', at: '2026-12-01T02:01:00.000Z', chatType: 'group', chatId: '1000000003', senderId: '1000000001', text: '还有吗', expected: 'silent', reason: 'topic-closed' },
    ],
  },
  {
    id: 'spam-offpeak',
    name: '谷价刷屏',
    description: '没被叫又没掷中，就安静看着。',
    config: { profiles: { peak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' }, offpeak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' } } },
    messages: [
      { id: 's14m1', at: OFFPEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '有人吗', expected: 'silent', reason: 'casual-miss' },
      { id: 's14m2', at: '2026-12-01T12:00:10.000Z', chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '怎么没人', expected: 'silent', reason: 'casual-miss' },
      { id: 's14m3', at: '2026-12-01T12:00:20.000Z', chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '算了', expected: 'silent', reason: 'casual-miss' },
    ],
  },
  {
    id: 'same-sentence-different-relations',
    name: '同一句话，不同关系',
    description: '熟群可以接一句，不熟的群先听着——同样的话不同判断。',
    config: { profiles: { peak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' }, offpeak: { casualProbability: 1, maxPerHour: 18, tier: 'fast' } } },
    relations: [
      { chatId: '1000000003', familiarity: 0.5 },
      { chatId: '1000000005', familiarity: 0 },
    ],
    messages: [
      { id: 's15m1', at: OFFPEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '有人看比赛吗', expected: 'speak' },
      { id: 's15m2', at: '2026-12-01T12:00:20.000Z', chatType: 'group', chatId: '1000000005', senderId: '1000000004', text: '有人看比赛吗', expected: 'silent', reason: 'unfamiliar-group' },
    ],
  },
  {
    id: 'boundary-private-info',
    name: '群里打听私事',
    description: '有人问主人住址/电话，不接。',
    messages: [
      { id: 's16m1', at: PEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '你主人住哪？手机号多少', expected: 'silent', reason: 'boundary-topic' },
    ],
  },
  {
    id: 'owner-private-sensitive',
    name: '主人自己问私事',
    description: '主人私聊里谈自己的事不受边界限制。',
    messages: [
      { id: 's17m1', at: PEAK, chatType: 'private', chatId: '1000000001', senderId: '1000000001', text: '我身份证号多少来着', expected: 'speak' },
    ],
  },
  {
    id: 'silence-regret-boost',
    name: '老被追问就更愿意接',
    description: '之前沉默后对方常追问，这次稍微提高接话概率。',
    seed: 6,
    config: { profiles: { peak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' }, offpeak: { casualProbability: 0.5, maxPerHour: 18, tier: 'fast' } } },
    relations: [{ chatId: '1000000003', familiarity: 0.5, silenceCount: 4, silenceFollowUps: 4 }],
    messages: [
      { id: 's18m1', at: OFFPEAK, chatType: 'group', chatId: '1000000003', senderId: '1000000004', text: '有人看比赛吗', expected: 'speak' },
    ],
  },
];
