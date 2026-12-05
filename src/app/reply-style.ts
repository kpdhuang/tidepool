/** 把模型回复往「人打字」上修：去掉 Markdown、清单腔、AI 套话。 */

const AI_PHRASES = [
  '首先，',
  '首先',
  '其次，',
  '其次',
  '总的来说，',
  '总的来说',
  '综上所述，',
  '综上所述',
  '需要注意的是，',
  '需要注意的是',
  '作为AI，',
  '作为 AI，',
  '作为语言模型，',
  '希望这能帮到你',
  '希望这个回答对你有帮助',
  '如果你需要，',
  '建议你',
];

export function humanizeReply(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) return trimmed;
  // 代码/链接/长技术回答不破坏格式
  if (/```|https?:\/\//u.test(trimmed) || trimmed.length > 220) return trimmed;

  let out = trimmed
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/([，。；])\s*[-*•]\s+/g, '$1')
    .replace(/^\s*\d+[.、)]\s+/gm, '');

  for (const phrase of AI_PHRASES) out = out.split(phrase).join('');
  out = out.replace(/\n{2,}/g, '\n').replace(/[ \t]+/g, ' ').trim();
  out = out.replace(/[。；;]+$/u, '');
  return out.trim();
}

/** 一句话是否太长（超过 90 字且没有分段，就考虑在句号处断开）。 */
export function shortenReply(text: string, maxChars = 160): string {
  if (text.length <= maxChars) return text;
  const head = text.slice(0, maxChars);
  const cut = Math.max(head.lastIndexOf('。'), head.lastIndexOf('！'), head.lastIndexOf('？'));
  if (cut > maxChars * 0.5) return text.slice(0, cut + 1);
  return text.slice(0, maxChars);
}
