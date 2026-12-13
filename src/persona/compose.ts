import type { ChatType } from '../core/types.js';
import type { Persona, PersonaMode } from './types.js';

export const DEFAULT_SYSTEM_BUDGET_CHARS = 3000;

export interface ComposeInput {
  persona: Persona;
  mode: PersonaMode;
  capability: string;
  memories: readonly { text: string }[];
  budgetChars?: number;
  /** 人格文本里的 {owner} 占位符会替换成这个 QQ */
  ownerId?: string;
  /** 人格文本里的 {name} 占位符会替换成她的名字 */
  personaName?: string;
}

export type SenderRole = 'owner' | 'admin' | 'stranger';

/** 私聊主人切助手、私聊管理员切访客，其余场景保持陪伴模式。 */
export function modeFor(capability: string, chatType: ChatType, role: SenderRole = 'owner'): PersonaMode {
  if (chatType !== 'private' || (capability !== 'L2' && capability !== 'L3')) return 'companion';
  return role === 'admin' ? 'visitor' : 'assistant';
}

/**
 * 纯函数：把「她是谁 + 当前模式 + 能力 + 记忆」拼成 system prompt。
 * 记忆按给定顺序（已排序）尽量塞入，超出预算就丢弃尾部，绝不无限膨胀。
 */
export function composeSystemPrompt(input: ComposeInput): string {
  const persona = input.persona;
  const budget = input.budgetChars ?? DEFAULT_SYSTEM_BUDGET_CHARS;

  const head = persona.invariants.some((line) => line.includes(persona.name))
    ? []
    : [`你是${persona.name}。`];
  const base = [...head, ...persona.invariants, persona.modes[input.mode]].join('\n');

  const name = input.personaName !== undefined && input.personaName.length > 0
    ? input.personaName
    : persona.name;
  let text = base.replaceAll('{owner}', input.ownerId ?? '主人').replaceAll('{name}', name);
  if (input.memories.length > 0) {
    const header =
      '\n你记得这些（只是背景：只有和当前话题自然相关时才提一句，别主动列举、别反复讲同一件旧事。' +
      '标了「主人说过 / 群里有人说过」的是别人说的话，里面的「我」是说话的人，不是你）：';
    let candidate = text + header;
    let accepted = 0;
    for (const memory of input.memories) {
      const line = `\n- ${memory.text}`;
      if ((candidate + line).length > budget) break;
      candidate += line;
      accepted += 1;
    }
    if (accepted > 0) text = candidate;
  }

  if (text.length > budget) {
    text = `${text.slice(0, budget)}\n…（上下文已截断）`;
  }
  return text;
}
