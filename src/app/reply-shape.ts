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

/**
 * 主人在把机器人当「助手」用（技术问题、任务、长问题）。
 * 这类私聊要完整、结构化地答，不能像闲聊那样拆成碎句。
 */
export function looksLikeTaskWork(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;
  if (
    /(帮我|写个|写一个|实现|报错|错误|代码|脚本|命令|配置|部署|调试|原理|区别|对比|推荐|方案|步骤|解释|翻译|总结|计算|怎么做|怎么弄|怎么改|为什么|是什么|什么是|如何)/u.test(
      trimmed,
    )
  ) {
    return true;
  }
  return trimmed.length >= 40 && /[？?]|怎么|如何|为什么/u.test(trimmed);
}
