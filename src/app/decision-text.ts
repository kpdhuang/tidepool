import type { ActivityLevel } from '../policy/types.js';
import { isReasonCode, type ReasonCode } from '../core/reasons.js';

export interface ReasonText {
  /** 面板/指令里显示的短标签 */
  label: string;
  /** 一句话解释为什么 */
  why: string;
}

const REASONS: Record<ReasonCode, ReasonText> = {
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
  'argument-avoid': { label: '不掺和吵架', why: '群里在吵，这时候接话容易站队' },
  'unfamiliar-group': { label: '不熟的群先听着', why: '刚进群没多久，先观察再开口' },
  'boundary-topic': { label: '不接别人私事', why: '群里打听地址/电话/证件这类事，不接' },
  'stranger-silent': { label: '陌生人私聊', why: '不认识的私聊不回' },
  'group-not-allowed': { label: '群不在白名单', why: '只待在被允许的群' },
  'command-not-owner': { label: '别人发的指令', why: '群里只有主人能用 ! 指令' },
  'owner-autonomy': { label: '去办任务', why: '!do 自主执行' },
  ops: { label: '运维指令', why: '! 开头的命令，不花钱' },
  'offpeak-casual': { label: '谷价随机接话', why: '谷价时段，掷中了就接一句' },
  'offline-hours': { label: '不在线时段', why: '23:30–07:30 睡觉，不处理消息' },
  'work-hours': { label: '上班时段不接群聊', why: '工作日白天群里只回被 @ 的' },
  'risk-paused': { label: '风控暂停', why: '账号有风控/掉线风险，暂停发送' },
  'defer-queued': { label: '攒到下班回', why: '上班时的复杂问题，17:30 后一条条回' },
  missed: { label: '故意漏回', why: '人不会每条都回，偶尔漏一条' },
  away: { label: '正好人不在', why: '每天随机的两段空档，像去开会/吃饭了' },
  waking: { label: '刚上线潜水', why: '开机后先看一会儿群，不急着接话' },
  'topic-closed': { label: '话题收尾', why: '这次话题接够了轮数，自然停下' },
  'stranger-blocked': { label: '陌生人已屏蔽', why: '非主人/管理员的私聊直接不读' },
  'conservative-silent': { label: '保守沉默', why: '拿不准是不是在叫她，先不说话' },
  proactive: { label: '主动搭话', why: '到点主动找你说一句' },
  curiosity: { label: '兴趣推送', why: 'B 站有新内容想分享' },
  consolidate: { label: '记忆合并', why: '周常整理记忆' },
  // 发送治理的拒绝原因：以前这些只写进 events，面板直接显示原始英文码
  paused: { label: '暂停发送', why: '命中暂停标记，先不说话' },
  duplicate: { label: '重复内容', why: '这句最近说过，不重复' },
  'daily-cap': { label: '今天说够了', why: '到每日上限，明天再聊' },
  'image-cap': { label: '图发太多', why: '窗口内图片超限' },
  'link-cap': { label: '链接发太多', why: '窗口内链接超限' },
  'chat-hourly': { label: '这个会话说太密', why: '单会话每小时上限' },
  'burst-cap': { label: '最近说太密', why: '10 分钟窗口内连发太多' },
  'per-minute': { label: '每分钟上限', why: '一分钟内已经发过' },
  'chat-gap': { label: '离上一句太近', why: '同一会话的发车间隔没到' },
  'min-gap': { label: '最小间隔', why: '全局最小间隔没到' },
  'send-failed': { label: '发送失败', why: '协议端返回失败' },
  superseded: { label: '被新消息打断', why: '你发了新的，旧的回复就不说了' },
  // 身体治理：和发送侧共用同一张原因表
  'teleop-lease': { label: '遥控中', why: '别人正在遥控，agent 先让位' },
  'needs-confirmation': { label: '需要确认', why: 'agent 自主移动必须先确认' },
  'battery-low': { label: '电量太低', why: '低于安全阈值，先不动' },
  'bad-params': { label: '参数不合法', why: '动作参数越界或时长不对' },
  offline: { label: '身体离线', why: '身体没连上' },
  'hourly-limit': { label: '这个小时动太多', why: '动作频率到上限' },
  'daily-limit': { label: '今天动够了', why: '每日动作次数上限' },
  'duration-too-long': { label: '动作太久', why: '超过身体或主机的时长上限' },
  'no-wait-realtime': { label: '实时动作不能等', why: '物理动作排队等待会有风险' },
};

const ACTIVITY: Record<ActivityLevel, string> = {
  peak: '峰价 ×1.0',
  offpeak: '谷价 ×0.5',
  quiet: '静默',
};

export function explainReason(reason: string | undefined): ReasonText {
  if (reason === undefined || reason.length === 0) return { label: '未知', why: '' };
  if (isReasonCode(reason)) return REASONS[reason];
  return { label: reason, why: '' };
}

export function explainActivity(level: string | undefined): string {
  if (level === undefined) return '';
  return ACTIVITY[level as ActivityLevel] ?? level;
}
