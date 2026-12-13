import { hourInZone } from '../core/time.js';
import { rankMemories } from '../memory/rank.js';
import { composeSystemPrompt, modeFor } from '../persona/compose.js';

const TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  hourCycle: 'h23',
  hour: '2-digit',
});

/** 群聊记录的时分，例如 18:09 */
const STAMP_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});

/** 「12月1日周二」；自己拼，别指望 ICU 的中文简写。 */
const DAY_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  month: 'numeric',
  day: 'numeric',
  weekday: 'short',
});

const WEEKDAY_CN: Record<string, string> = {
  Mon: '周一',
  Tue: '周二',
  Wed: '周三',
  Thu: '周四',
  Fri: '周五',
  Sat: '周六',
  Sun: '周日',
};

function dayStamp(now: Date): string {
  const parts = DAY_FORMATTER.formatToParts(now);
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  const month = Number(pick('month'));
  const day = Number(pick('day'));
  return `${month}月${day}日${WEEKDAY_CN[pick('weekday')] ?? ''}`;
}

/** 群聊记录最多占多少字，防止把预算吃光 */
const TRANSCRIPT_BUDGET_CHARS = 1600;
/** 单行最多多少字 */
const TRANSCRIPT_LINE_CHARS = 90;

function periodOf(now: Date): string {
  const hour = Number(TIME_FORMATTER.format(now));
  if (hour < 6) return '凌晨';
  if (hour < 12) return '上午';
  if (hour < 18) return '下午';
  return '晚上';
}

/** 把最近消息渲染成一小段记录；从最新的往前装，装不下就丢最旧的。 */
export function renderTranscript(
  lines: readonly RecentLine[],
  chatType: ChatType = 'group',
  budgetChars = TRANSCRIPT_BUDGET_CHARS,
): string {
  const rows: string[] = [];
  let used = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index];
    if (line === undefined) continue;
    const text = line.text.trim().replace(/\s+/g, ' ');
    if (text.length === 0) continue;
    // 跨会话带进来的行带「群·」「私·」前缀，保留前缀，别错记成当前会话的人说的
    const tagged = line.who !== undefined && (line.who.startsWith('群·') || line.who.startsWith('私·'));
    const who = tagged
      ? line.who
      : line.self === true
        ? '你'
        : chatType === 'private'
          ? '主人'
          : (line.who ?? '群友');
    const row = `${STAMP_FORMATTER.format(new Date(line.at))} ${who}：${text.slice(0, TRANSCRIPT_LINE_CHARS)}`;
    if (used + row.length + 1 > budgetChars && rows.length > 0) break;
    rows.unshift(row);
    used += row.length + 1;
  }
  if (rows.length === 0) return '';
  const hasPrivate = lines.some((line) => line.who !== undefined && line.who.startsWith('私·'));
  const header =
    chatType === 'private'
      ? '你们和群里最近说的话（从旧到新；群·开头的是群里的）：'
      : hasPrivate
        ? '群里最近的消息（从旧到新；私·开头是主人私聊里的话，可以顺着接，但别把私聊细节在群里摊开）：'
        : '群里最近的消息（从旧到新，不一定都是对你说的）：';
  return [header, ...rows].join('\n');
}
import type { ChatType } from '../core/types.js';
import { describeMemory } from './memory-attribution.js';
import type { Persona } from '../persona/types.js';
import type { ContextBuilderPort, ContextInput, RecentLine } from '../ports/context.js';
import type { ModelMessage } from '../ports/model.js';

export interface DefaultContextOptions {
  persona: Persona;
  memoryLimit?: number;
  budgetChars?: number;
  /** 人格文本里的 {owner} 会被替换成这个 QQ（白纸包安装后自动填） */
  ownerIds?: readonly string[];
  /** 人格文本里的 {name} 会被替换成她叫什么 */
  personaName?: string;
}

/**
 * 默认上下文实现：先对候选记忆排序，再按预算拼 prompt。
 * Agent 只依赖 ContextBuilderPort，换实现不用改装配层。
 */
export class DefaultContextBuilder implements ContextBuilderPort {
  constructor(private readonly options: DefaultContextOptions) {}

  build(input: ContextInput): ModelMessage[] {
    const now = input.now ?? new Date();
    const owner = this.options.ownerIds?.[0] ?? '主人';
    const ranked = rankMemories(input.memories, {
      limit: this.options.memoryLimit ?? 5,
      query: input.message.text,
      now,
      kindBonus: { fact: 0.12, preference: 0.15, skill: 0.08, meme: 0.02 },
      ...(input.excludeMemoryIds !== undefined ? { excludeIds: input.excludeMemoryIds } : {}),
    });
    input.onMemoriesSelected?.(ranked.map((record) => record.id));
    const mode = modeFor(input.capability, input.message.chatType, input.senderRole ?? 'owner');
    // 稳定前缀：人格/模式单独一条 system，跨轮不变，方便模型侧前缀缓存命中。
    const stable = composeSystemPrompt({
      persona: this.options.persona,
      mode,
      capability: input.capability,
      memories: [],
      budgetChars: this.options.budgetChars,
      ownerId: owner,
      ...(this.options.personaName !== undefined ? { personaName: this.options.personaName } : {}),
    });
    const withMemory = composeSystemPrompt({
      persona: this.options.persona,
      mode,
      capability: input.capability,
      // 标上「谁说的」，别让她把别人的话当成自己的经历
      memories: ranked.map((record) => ({ text: describeMemory(record) })),
      budgetChars: this.options.budgetChars,
      ownerId: owner,
    });
    const memoryBlock = withMemory.startsWith(stable)
      ? withMemory.slice(stable.length).trim()
      : '';
    const period = periodOf(now);
    const hour = hourInZone(now);
    const weekday = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Shanghai',
      weekday: 'short',
    }).format(now);
    const workTime =
      !['Sat', 'Sun'].includes(weekday) && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18));
    // 带上真实的日期和钟点：不给她时间，她就只能对「几点了」打太极。
    const stamp = `${dayStamp(now)} ${STAMP_FORMATTER.format(now)}`;
    const timeLine = `现在是${stamp}（${period}）。${workTime ? '工作日的上班时间，话可以少一点。' : ''}`;
    const transcriptBlock =
      input.transcript === undefined ? '' : renderTranscript(input.transcript, input.message.chatType);
    const glossaryBlock = (input.glossary ?? []).length === 0
      ? ''
      : '群里的黑话：' + (input.glossary ?? []).map((item) => `${item.term}=${item.meaning}`).join('；');
    const styleBlock = (input.styleHint ?? '').length > 0 ? `风格约束：${input.styleHint}` : '';
    const bodyBlock = (input.bodySummary ?? '').length > 0 ? `身体：${input.bodySummary}` : '';
    const webBlock =
      (input.webResults ?? '').length > 0
        ? `联网查到的资料（可以自然地说「我搜了一下」，别照抄；拿不准就说没查到）：\n${input.webResults}`
        : '';
    const privateHint = input.message.chatType === 'private'
      ? input.assistantTask === true
        ? '助手应答：先给结论，再给可执行的步骤；需要时用短列表或代码块，术语可以直接用；不要卖萌、不要拆成碎句、不要反问，不确定就说不确定。'
        : '私聊提示：像发微信一样接他最后一句，一两句为主；顺着上一轮的具体内容接，不要每次换话题；不要连续两轮都用问句收尾；别总结、别列点、别说自己正在做什么；偶尔可以提一句以前的事。'
      : '';
    const imageBlock =
      input.imageNote !== undefined && input.imageNote.length > 0 ? `发图说明：${input.imageNote}` : '';
    const groupHint = input.message.chatType === 'group'
      ? '群聊提示：先看[群聊近况]再开口。能顺着他们正在聊的接就接；同一个词最多问一次，不要连续追问「啥意思/啥玩意」，也不要每句都反问；不要连续两轮都用问句收尾。接不上就用短句自嘲带过，或干脆不回。\n' +
        '注意分清谁在跟谁说话：群里别人说的「你」「她」「他」多半是在说另一个群友，不是在说你；只有 @你、叫你名字（鱼鱼）、或引用你的发言，才是对你说。别把群友之间的聊天当成在议论你。'
      : '';
    const variable = [memoryBlock, timeLine, bodyBlock, webBlock, styleBlock, privateHint, groupHint, imageBlock, glossaryBlock, transcriptBlock]
      .filter((part) => part.length > 0)
      .join('\n');
    return [
      { role: 'system', content: stable },
      ...(variable.length > 0 ? [{ role: 'system' as const, content: variable }] : []),
      ...(input.history ?? []),
      {
        role: 'user',
        content:
          input.message.chatType === 'group'
            ? `${input.message.senderName ?? input.message.senderId}：${input.message.text}`
            : input.message.text,
      },
    ];
  }
}
