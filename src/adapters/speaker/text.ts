/** 念之前先把不适合读出来的东西去掉：代码、链接、英文、Markdown 符号。 */
export function cleanSpeechText(text: string, maxChars = 160): string {
  const value = text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]*`/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[#>*_~|]/g, '')
    // 不读英文：整段英文替换成停顿，避免中英两套声线
    .replace(/[A-Za-z][A-Za-z0-9'’._+-]*/g, '，')
    .replace(/[，,]{2,}/g, '，')
    .replace(/^[，,、。！？!?…\s]+/, '')
    .replace(/\n+/g, '。')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
  if (value.length === 0) return value;
  return /[。！？!?…]$/.test(value) ? value : `${value}。`;
}
