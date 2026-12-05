/**
 * 场合识别：只从「最近几句」判断群现在是什么气氛，不读长期记忆、不存内容。
 * 用于给策略层一个「这时候适不适合插话」的信号。
 */
export type OccasionKind = 'normal' | 'argument' | 'banter' | 'cold' | 'late';

export interface Occasion {
  kind: OccasionKind;
  confidence: number;
  reason: string;
}

export interface OccasionLine {
  at: number;
  text: string;
  who?: string;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

const ARGUMENT_HINTS = ['闭嘴', '滚', '傻', '别说了', '吵', '有病', '服了', '无语', '你懂什么', '少来'];
const BANTER_HINTS = ['哈哈', '笑死', '草', '梗', '乐', '绷不住', '太好笑'];

/** nowMs 与 hour 由调用方传入，保证时区处理只有一处。 */
export function detectOccasion(lines: readonly OccasionLine[], nowMs: number, hour: number): Occasion {
  if (hour >= 23 || hour < 7) return { kind: 'late', confidence: 0.9, reason: '深夜' };

  const recent = lines.filter((line) => nowMs - line.at <= 10 * 60_000).slice(-12);
  if (recent.length === 0) return { kind: 'cold', confidence: 0.6, reason: '最近没人说话' };

  const speakers = new Set(recent.map((line) => line.who ?? '').filter((who) => who.length > 0));
  const argumentHits = recent.filter((line) => ARGUMENT_HINTS.some((hint) => line.text.includes(hint))).length;
  if (argumentHits >= 2 && speakers.size >= 2) {
    return { kind: 'argument', confidence: clamp(0.5 + argumentHits * 0.1), reason: `最近有 ${argumentHits} 句带火药味` };
  }

  const banterHits = recent.filter((line) => BANTER_HINTS.some((hint) => line.text.includes(hint))).length;
  if (banterHits >= 2) {
    return { kind: 'banter', confidence: clamp(0.5 + banterHits * 0.1), reason: `最近有 ${banterHits} 句在笑` };
  }

  const lastAt = recent.reduce((max, line) => Math.max(max, line.at), 0);
  if (nowMs - lastAt > 30 * 60_000) return { kind: 'cold', confidence: 0.7, reason: '安静了一会儿' };
  return { kind: 'normal', confidence: 0.5, reason: '普通聊天' };
}
