export type PersonaMode = 'companion' | 'assistant' | 'visitor';

export interface Persona {
  id: string;
  name: string;
  /** 不可变层：名字、归属、核心气质。漂移只能动模式文本，不能动这里。 */
  invariants: readonly string[];
  modes: Readonly<Record<PersonaMode, string>>;
}

/** 没有加载人格文件时的兜底，保证底盘永远可用。 */
export const GENERIC_PERSONA: Persona = {
  id: 'generic',
  name: 'Tidepool',
  invariants: ['你属于这台旧 Linux 小主机和它的主人。'],
  modes: {
    companion: '用简短、自然的语气聊天，少用书面语。',
    assistant: '先给结论，再给可执行步骤；不确定就说不确定。',
    visitor: '正常聊天，保持分寸，不透露主人的私事。',
  },
};
