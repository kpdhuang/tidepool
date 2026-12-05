import { isOwner, type PolicyConfig } from '../core/policy.js';
import type { Message } from '../core/types.js';
import { isMentioned, nameMentioned } from '../policy/engine.js';
import type { BilibiliReader } from '../adapters/bilibili/reader.js';
import type { LocalAsr } from '../adapters/asr/local.js';
import type { StickerPipeline } from '../stickers/pipeline.js';
import type { VisionPort } from '../ports/vision.js';

/** 消息增强需要的外部能力：识图 / 语音 / B站 / 表情包 + 身份判断。 */
export interface EnrichDeps {
  identity: PolicyConfig;
  vision?: VisionPort;
  asr?: LocalAsr;
  bilibili?: BilibiliReader;
  stickers?: StickerPipeline;
  botId?: string;
  aliases?: readonly string[];
}

export interface Enriched {
  /** 真正送进模型的那句话（可能追加了图片/语音/B站内容） */
  text: string;
  imageDescription: string;
  /** 群里没人叫她的纯图：不回复，直接丢 */
  skip: boolean;
}

/** 图片：先过表情包粗筛，群聊低分图不调识图。 */
async function enrichImages(
  deps: EnrichDeps,
  message: Message,
): Promise<{ text: string; imageDescription: string; skip: boolean }> {
  let text = message.text.trim();
  let imageDescription = '';
  const images = message.images ?? [];
  if (images.length === 0) return { text, imageDescription, skip: false };

  if (deps.stickers !== undefined) {
    const considered = await deps.stickers.consider(message);
    imageDescription = considered.description.trim();
    console.log(
      `[agent] sticker skipped=${considered.skipped} reason=${considered.reason} interest=${considered.sticker?.scores.total ?? '-'}`,
    );
    if (considered.skipped && message.chatType === 'group') {
      const called =
        isMentioned(message, deps.botId ?? '') || nameMentioned(message.text, deps.aliases ?? []);
      const shouldSee = called || isOwner(message, deps.identity);
      if (shouldSee && deps.vision !== undefined) {
        // 被叫/主人发的图，兴趣分不够也看一眼；纯图也回。
        imageDescription = (await deps.vision.describe(images, message.text)).trim();
        console.log(`[agent] image forced chat=${message.chatId} called=${called}`);
      } else if (text.length === 0) {
        console.log(`[agent] image ignored chat=${message.chatId}`);
        return { text, imageDescription, skip: true };
      }
    }
  } else if (deps.vision !== undefined) {
    imageDescription = (await deps.vision.describe(images, message.text)).trim();
  }

  const suffix =
    imageDescription.length > 0 ? `[图片内容] ${imageDescription}` : '[收到图片，但没识别出内容]';
  text = [text, suffix].filter((part) => part.length > 0).join('\n');
  console.log(`[agent] vision images=${images.length} chars=${imageDescription.length}`);
  return { text, imageDescription, skip: false };
}

/**
 * 把一条消息变成模型能读的文本：识图、语音转写、B 站链接摘要。
 * 纯函数式地返回新文本，不改原消息。
 */
export async function enrichMessage(deps: EnrichDeps, message: Message): Promise<Enriched> {
  const image = await enrichImages(deps, message);
  if (image.skip) return { ...image, skip: true };
  let text = image.text;

  if (deps.asr !== undefined && message.voices !== undefined && message.voices.length > 0) {
    const transcribed = await deps.asr.transcribe(message.voices);
    if (transcribed.length > 0) {
      text = [text, `[语音内容] ${transcribed}`].filter((part) => part.length > 0).join('\n');
      console.log(`[agent] voice chars=${transcribed.length}`);
    }
  }

  // 主人发 B 站链接时，先抓标题/简介/字幕/热评，再聊。
  if (deps.bilibili !== undefined && isOwner(message, deps.identity)) {
    const note = await deps.bilibili.describe(message.text);
    if (note !== null) {
      text = [text, note].filter((part) => part.length > 0).join('\n\n');
      console.log(`[agent] bilibili note chars=${note.length}`);
    }
  }

  return { text, imageDescription: image.imageDescription, skip: false };
}
