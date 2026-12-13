import { setTimeout as sleep } from 'node:timers/promises';
import { isOwner, type PolicyConfig } from '../core/policy.js';
import type { Message } from '../core/types.js';
import type { SpeakerPort } from '../ports/speaker.js';
import type { StickerPipeline } from '../stickers/pipeline.js';
import type { TransportPort } from '../ports/transport.js';
import { jitterMs, readDelayMs, segmentGapMs, splitReply } from './humanizer.js';
import { humanizeReply, shortenReply } from './reply-style.js';
import { withFileLock } from '../core/file-lock.js';
import type { SendGovernor } from './send-governor.js';

export interface DeliverDeps {
  transport: TransportPort;
  identity: PolicyConfig;
  /** 拟人投递：长回复拆段 + 打字间隔（测试可关） */
  humanize?: boolean;
  /** 整段一条发出去：不按句拆、不截断（助手式长回答用） */
  singleMessage?: boolean;
  /** 长回复不截断（拆成更多短句慢慢发，而不是砍掉后半段） */
  allowLongReply?: boolean;
  /** 不改写格式（助手回答保留列表/加粗，只按句拆条） */
  rawFormat?: boolean;
  stickers?: StickerPipeline;
  speaker?: SpeakerPort;
  /** 每发出一条就回调一次，让 Agent 记进短期上下文 */
  onSent?: (text: string) => void;
  /** 发送治理：限速/去重/风控暂停；不传则不限 */
  governor?: Pick<SendGovernor, 'gate' | 'record'> & Partial<Pick<SendGovernor, 'noteFailure' | 'noteSuccess'>>;
  /** 第一条之前的“看手机”延迟（毫秒），由调用方按时段/场景算好 */
  initialDelayMs?: number;
  /** 对话进行中：分条间隔压到几百毫秒，像一直在线 */
  fastMode?: boolean;
  /** 覆盖该会话的最小间隔（主人对话里压到几百毫秒） */
  gapMs?: [number, number];
  /** 分句之间的间隔（主人对话：一句一句发，间隔几秒） */
  segmentGapMs?: [number, number];
  /** 主人对话：绕过软限速（突发/每小时），但风控暂停仍然生效 */
  bypassSoftCaps?: boolean;
  /** 连「同一句话不重发」也跳过（主人私聊不限） */
  bypassDedupe?: boolean;
  /** gate 最多等多久；超时就按当前状态处理（避免长时间阻塞消息队列） */
  maxWaitMs?: number;
  /** 同会话来了新消息时返回 true：停止剩余分段，把位置让给新消息 */
  shouldAbort?: () => boolean;
  /** 显示 / 取消「正在输入」；由调用方决定怎么实现（QQ 只支持私聊） */
  typing?: (on: boolean) => void;
}

/**
 * 边「打字」边等。短于 400ms 的间隔不值得闪一下输入状态，
 * 反而像抽搐——真人不会为了回一个字先亮一下。
 */
async function sleepTyping(ms: number, deps: DeliverDeps): Promise<boolean> {
  if (deps.humanize !== true || ms < 400 || deps.typing === undefined) {
    return sleepUnlessAborted(ms, deps.shouldAbort);
  }
  deps.typing(true);
  try {
    return await sleepUnlessAborted(ms, deps.shouldAbort);
  } finally {
    deps.typing(false);
  }
}

/** 可中断的等待：每 100ms 检查一次是否已经过时。 */
async function sleepUnlessAborted(ms: number, shouldAbort?: () => boolean): Promise<boolean> {
  if (ms <= 0) return shouldAbort?.() !== true;
  let waited = 0;
  while (waited < ms) {
    if (shouldAbort?.() === true) return false;
    const chunk = Math.min(100, ms - waited);
    await sleep(chunk);
    waited += chunk;
  }
  return shouldAbort?.() !== true;
}

/**
 * 把一句回复送出去：语音先起、再按人味分段发文字、必要时补一张表情包。
 * 顺序有意为之——声音和打字延迟并行，不要让声音等完所有分段。
 */
export async function deliverReply(
  deps: DeliverDeps,
  message: Message,
  replyText: string,
  imageDescription: string,
): Promise<boolean> {
  if (deps.speaker !== undefined && message.chatType === 'private' && isOwner(message, deps.identity)) {
    void deps.speaker.speak(replyText);
  }

  if (deps.humanize === true && (deps.initialDelayMs ?? 0) > 0) {
    const waited = await sleepUnlessAborted(Math.min(deps.initialDelayMs ?? 0, 600_000), deps.shouldAbort);
    if (!waited) return false;
  }
  const split = deps.humanize === true && deps.singleMessage !== true;
  const styled = split
    ? deps.rawFormat === true
      ? replyText
      : deps.allowLongReply === true
        ? humanizeReply(replyText)
        : shortenReply(humanizeReply(replyText))
    : replyText;
  const segments = split ? splitReply(styled) : [replyText];
  let sent = false;
  for (let index = 0; index < segments.length; index += 1) {
    if (deps.shouldAbort?.() === true) break;
    const text = segments[index] ?? '';
    if (text.length === 0) continue;
    const flags = {
      hasLink: /https?:\/\//u.test(text),
      // 同一条回复拆出来的后续分段不算「两条独立消息」，不套用 30-120s 会话间隔
      ...(index > 0 ? { burst: true } : {}),
    };
    if (
      deps.governor !== undefined &&
      !(await deps.governor.gate(message.chatType, message.chatId, text, flags, {
        ...(deps.gapMs !== undefined ? { gapMs: deps.gapMs } : {}),
        ...(deps.bypassSoftCaps === true ? { bypassSoftCaps: true } : {}),
        ...(deps.bypassDedupe === true ? { bypassDedupe: true } : {}),
        ...(deps.maxWaitMs !== undefined ? { maxWaitMs: deps.maxWaitMs } : {}),
      }))
    ) {
      if (!sent) return false;
      continue;
    }
    if (deps.humanize === true) {
      const base = index === 0
        ? readDelayMs(text)
        : deps.segmentGapMs !== undefined
          ? deps.segmentGapMs[0] + Math.random() * (deps.segmentGapMs[1] - deps.segmentGapMs[0])
          : deps.fastMode === true
            ? 250 + Math.random() * 500
            : segmentGapMs();
      const ok = await sleepTyping(jitterMs(base), deps);
      if (!ok) break;
    }
    let sendError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await withFileLock('data/send.lock', () => deps.transport.send({ channel: message.channel, chatType: message.chatType, chatId: message.chatId, text }));
        sendError = undefined;
        break;
      } catch (error) {
        sendError = error;
        if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 1_200));
      }
    }
    if (sendError !== undefined) {
      console.error('[deliver] text send failed');
      await deps.governor?.noteFailure?.();
      return sent;
    }
    await deps.governor?.noteSuccess?.();
    sent = true;
    await deps.governor?.record(message.chatType, message.chatId, text, flags);
    deps.onSent?.(text);
  }

  if (deps.stickers !== undefined && imageDescription.length > 0) {
    const replySticker = await deps.stickers.pickReply(imageDescription);
    if (replySticker !== null && (replySticker.url !== undefined || replySticker.file !== undefined)) {
      if (deps.governor !== undefined && !(await deps.governor.gate(message.chatType, message.chatId, '', { hasImage: true, burst: true }))) {
        return sent;
      }
      try {
        await deps.transport.send({
          channel: message.channel,
          chatType: message.chatType,
          chatId: message.chatId,
          text: '',
          images: [{ url: replySticker.url, file: replySticker.file }],
        });
        await deps.governor?.noteSuccess?.();
      } catch {
        console.error('[deliver] sticker send failed');
        await deps.governor?.noteFailure?.();
        return sent;
      }
      await deps.governor?.record(message.chatType, message.chatId, '', { hasImage: true });
    }
  }
  return sent;
}
