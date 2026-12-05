import { setTimeout as sleep } from 'node:timers/promises';
import { isOwner, type PolicyConfig } from '../core/policy.js';
import type { Message } from '../core/types.js';
import type { SpeakerService } from '../adapters/speaker/piper.js';
import type { StickerPipeline } from '../stickers/pipeline.js';
import type { TransportPort } from '../ports/transport.js';
import { readDelayMs, splitReply, typingDelayMs } from './humanizer.js';

export interface DeliverDeps {
  transport: TransportPort;
  identity: PolicyConfig;
  /** 拟人投递：长回复拆段 + 打字间隔（测试可关） */
  humanize?: boolean;
  stickers?: StickerPipeline;
  speaker?: SpeakerService;
  /** 每发出一条就回调一次，让 Agent 记进短期上下文 */
  onSent?: (text: string) => void;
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
): Promise<void> {
  if (deps.speaker !== undefined && message.chatType === 'private' && isOwner(message, deps.identity)) {
    void deps.speaker.speak(replyText);
  }

  const segments = deps.humanize === true ? splitReply(replyText) : [replyText];
  for (let index = 0; index < segments.length; index += 1) {
    const text = segments[index] ?? '';
    if (text.length === 0) continue;
    if (deps.humanize === true) {
      await sleep(index === 0 ? readDelayMs(text) : typingDelayMs(text));
    }
    await deps.transport.send({ chatType: message.chatType, chatId: message.chatId, text });
    deps.onSent?.(text);
  }

  if (deps.stickers !== undefined && imageDescription.length > 0) {
    const replySticker = await deps.stickers.pickReply(imageDescription);
    if (replySticker !== null && (replySticker.url !== undefined || replySticker.file !== undefined)) {
      await deps.transport.send({
        chatType: message.chatType,
        chatId: message.chatId,
        text: '',
        images: [{ url: replySticker.url, file: replySticker.file }],
      });
    }
  }
}
