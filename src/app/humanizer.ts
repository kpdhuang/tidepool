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

/** 模拟打字时间：按字数增长，封顶 12 秒（长回复真的打很久）。 */
export function typingDelayMs(segment: string): number {
  return Math.min(12_000, 250 + segment.length * 40);
}

/** 首条消息前的“读一下”延迟，更像真人。 */
export function readDelayMs(text: string): number {
  return Math.min(800, 200 + text.length * 5);
}


/** 给延迟加抖动，别让间隔总是同一个数。 */
export function jitterMs(base: number, ratio = 0.4, random: () => number = Math.random): number {
  const factor = 1 - ratio + random() * ratio * 2;
  return Math.max(120, Math.round(base * factor));
}


/**
 * 第一条回复前的延迟：不再均匀，按「人看手机」的分布来。
 * 私聊/@：60% 5-30s、30% 30-180s、10% 3-15min
 * 群里没被叫：一半很快扫一眼，一半几分钟后才接
 */
export function firstReplyDelayMs(input: {
  chatType: 'private' | 'group';
  called: boolean;
  random?: () => number;
}): number {
  const random = input.random ?? Math.random;
  const roll = random();
  if (input.chatType === 'group' && !input.called) {
    return roll < 0.5 ? 5_000 + random() * 25_000 : 60_000 + random() * 240_000;
  }
  // 群里被 @ 是「被点名」，别套用私聊那套 3–15 分钟的慢回复
  if (input.chatType === 'group' && input.called) {
    if (roll < 0.7) return 3_000 + random() * 9_000;
    if (roll < 0.95) return 15_000 + random() * 45_000;
    return 60_000 + random() * 60_000;
  }
  if (roll < 0.6) return 5_000 + random() * 25_000;
  if (roll < 0.9) return 30_000 + random() * 150_000;
  return 180_000 + random() * 420_000;
}

/** 连发两条之间的间隔：1-4 秒，偶尔停一下。 */
export function segmentGapMs(random: () => number = Math.random): number {
  const gap = 1_000 + random() * 3_000;
  return random() < 0.15 ? gap + 2_000 + random() * 1_000 : gap;
}


/**
 * 对话内延迟：刚开话题慢一点，进入对话后几乎秒回。
 * active = 最近 2 分钟内有过一来一回。
 */
export function conversationDelayMs(active: boolean, random: () => number = Math.random): number {
  // 0.2 秒一条是粘贴速度，不是打字：给一个像人的下限
  if (active) return Math.floor(800 + random() * 700);
  return Math.floor(1200 + random() * 1800);
}
