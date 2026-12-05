import type { MemoryKind } from '../core/types.js';

export interface MemoryDraft {
  kind: MemoryKind;
  weight: number;
}

const PREFERENCE = /(我喜欢|我爱|我讨厌|我不喜欢|我偏好|我习惯)/;
const FACT = /(我叫|我是|我的名字|记住|别忘|我住|我在)/;

/**
 * 主人私聊原话的分类：偏好/事实给更高权重，普通聊天记为 episode。
 * 纯启发式，不调用模型，保证零成本。
 */
export function classifyOwnerText(text: string): MemoryDraft {
  if (PREFERENCE.test(text)) return { kind: 'preference', weight: 0.7 };
  if (FACT.test(text)) return { kind: 'fact', weight: 0.7 };
  return { kind: 'episode', weight: 0.45 };
}
