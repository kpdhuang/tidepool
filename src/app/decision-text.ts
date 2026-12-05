import type { ActivityLevel } from '../policy/types.js';

export interface ReasonText {
  /** 面板/指令里显示的短标签 */
  label: string;
  /** 一句话解释为什么 */
  why: string;
}

const REASONS: Record<string, ReasonText> = {
  'owner-command': { label: '主人指令', why: '指令不走模型，永远执行' },
  'owner-question': { label: '主人提问', why: '被问了，用强模型认真答' },
  'owner-chat': { label: '主人在聊', why: '主人在私聊里说话' },
  'owner-followup': { label: '接着刚才说', why: '刚被叫过，60 秒内继续说' },
  'owner-group-casual': { label: '群里随机接话', why: '谷价时段，按概率接一句' },
  'group-called': { label: '群里被叫', why: '被 @ 或叫了名字' },
  'topic-follow': { label: '跟着说一句', why: '刚被叫过，窗口内跟一句' },
  'topic-follow-miss': { label: '跟话没命中', why: '在跟话窗口里，但这次没轮到她' },
  'casual-miss': { label: '随机没命中', why: '谷价随机接话，这次没掷中' },
  'peak-mention-only': { label: '峰价只回被叫', why: '峰价时段，没被叫就不打扰' },
  'quiet-hours': { label: '静默时段', why: '凌晨不打扰' },
  'budget-exhausted': { label: '今日额度用完', why: '预算到了，明天再说' },
  'rate-limited': { label: '说得太密', why: '撞上最小间隔或每小时上限' },
  'stranger-silent': { label: '陌生人私聊', why: '不认识的私聊不回' },
  'group-not-allowed': { label: '群不在白名单', why: '只待在被允许的群' },
  'command-not-owner': { label: '别人发的指令', why: '群里只有主人能用 ! 指令' },
  'owner-autonomy': { label: '去办任务', why: '!do 自主执行' },
  ops: { label: '运维指令', why: '! 开头的命令，不花钱' },
  'offpeak-casual': { label: '谷价随机接话', why: '谷价时段，掷中了就接一句' },
  'conservative-silent': { label: '保守沉默', why: '拿不准是不是在叫她，先不说话' },
  proactive: { label: '主动搭话', why: '到点主动找你说一句' },
  curiosity: { label: '兴趣推送', why: 'B 站有新内容想分享' },
  consolidate: { label: '记忆合并', why: '周常整理记忆' },
};

const ACTIVITY: Record<ActivityLevel, string> = {
  peak: '峰价 ×1.0',
  offpeak: '谷价 ×0.5',
  quiet: '静默',
};

export function explainReason(reason: string | undefined): ReasonText {
  if (reason === undefined || reason.length === 0) return { label: '未知', why: '' };
  return REASONS[reason] ?? { label: reason, why: '' };
}

export function explainActivity(level: string | undefined): string {
  if (level === undefined) return '';
  return ACTIVITY[level as ActivityLevel] ?? level;
}
