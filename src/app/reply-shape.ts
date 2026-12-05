/** 回复形态判断：连续问句、短句接话，用来给提示词补一条现场约束。 */

export function endsWithQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;
  if (/[?？]$/u.test(trimmed)) return true;
  return /(吗|呢|么|嘛|是不是|对不对|好不好)$/u.test(trimmed);
}

/** 对方只回了很短一句（嗯/好/在/行/？），这时应该顺着上一轮说，不要开新话题。 */
export function isShortFollowUp(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= 8;
}

/**
 * 现场风格提示：连续两轮问句收尾就别再问；对方短接话就顺着旧话题。
 * 返回 undefined 表示不需要额外约束。
 */
export function buildStyleHint(input: {
  recentSelf: readonly string[];
  lastUser: string | undefined;
  hasHistory: boolean;
}): string | undefined {
  const hints: string[] = [];
  const lastTwo = input.recentSelf.slice(-2);
  if (lastTwo.length === 2 && lastTwo.every(endsWithQuestion)) {
    hints.push('你已经连续两轮用问句收尾了，这条不要再问，直接说你的判断或接话。');
  }
  if (input.hasHistory && input.lastUser !== undefined && isShortFollowUp(input.lastUser)) {
    hints.push('对方只是很短地接了一句，顺着上一轮的具体内容说，不要开新话题。');
  }
  return hints.length === 0 ? undefined : hints.join('\n');
}
