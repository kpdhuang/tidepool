/**
 * 拟人化投递：把长回复拆成几条，并给出发送间隔。
 * 纯函数，方便测试；真正 sleep 由调用方决定。
 */
export function splitReply(text: string, maxChars = 80): string[] {
  const trimmed = text.trim();
  if (trimmed.length === 0) return [];
  // 代码块和链接不拆，避免破坏格式
  if (/```|https?:\/\//u.test(trimmed)) return [trimmed];
  // 显式分条（/ 或 ／）+ 句末标点，一句一条；短句也分开
  const pieces = trimmed
    .split(/\s+\/\s+|\s*／\s*/u)
    .flatMap((chunk) => chunk.split(/(?<=[。！？!?；;\n])/u))
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^[。！？!?；;…\s]+$/u.test(s));

  // 单句仍然过长时按字符硬切，避免一条消息刷屏
  return pieces.flatMap((chunk) => {
    if (chunk.length <= maxChars * 2) return [chunk];
    const hard: string[] = [];
    for (let i = 0; i < chunk.length; i += maxChars) hard.push(chunk.slice(i, i + maxChars));
    return hard;
  });
}

/** 模拟打字时间：按字数增长，封顶 1.5 秒。 */
export function typingDelayMs(segment: string): number {
  return Math.min(1500, 250 + segment.length * 15);
}

/** 首条消息前的“读一下”延迟，更像真人。 */
export function readDelayMs(text: string): number {
  return Math.min(800, 200 + text.length * 5);
}
