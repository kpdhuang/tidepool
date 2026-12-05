import { createHash } from 'node:crypto';
import type { Message, StickerRecord } from '../core/types.js';
import type { VisionPort } from '../ports/vision.js';
import { loadImage } from '../adapters/vision/load.js';
import { DEFAULT_COARSE, coarseFilter, type CoarseOptions } from './coarse.js';
import { inspectImage } from './metadata.js';
import {
  DEFAULT_THRESHOLD,
  DEFAULT_WEIGHTS,
  heuristicSignal,
  passesThreshold,
  weightedScore,
  type InterestWeights,
} from './score.js';
import type { StickerStore } from './store.js';
import type { StickerTagger } from './tagger.js';

export interface StickerConfig {
  enabled: boolean;
  threshold: number;
  weights: InterestWeights;
  replyChance: number;
  coarse: CoarseOptions;
  storePath: string;
}

export const DEFAULT_STICKER_CONFIG: StickerConfig = {
  enabled: true,
  threshold: DEFAULT_THRESHOLD,
  weights: DEFAULT_WEIGHTS,
  replyChance: 0.35,
  coarse: DEFAULT_COARSE,
  storePath: 'data/stickers.json',
};

export interface StickerConsiderResult {
  description: string;
  skipped: boolean;
  reason: string;
  sticker?: StickerRecord;
}

export interface StickerPipelineDeps {
  store: StickerStore;
  tagger: StickerTagger;
  config: StickerConfig;
  vision?: VisionPort;
  random?: () => number;
}

/**
 * 图片流水线：粗筛 → 粗打分 → 过阈值才识图/入库。
 * 群聊低分图直接跳过；私聊仍识图，但不一定入库。
 */
export class StickerPipeline {
  private readonly random: () => number;

  constructor(private readonly deps: StickerPipelineDeps) {
    this.random = deps.random ?? Math.random;
  }

  async consider(message: Message): Promise<StickerConsiderResult> {
    const images = message.images ?? [];
    if (images.length === 0) return { description: '', skipped: true, reason: 'no-image' };

    const first = images[0];
    if (first === undefined) return { description: '', skipped: true, reason: 'no-image' };
    const bytes = await loadImage(first);
    if (bytes === undefined) return { description: '', skipped: true, reason: 'load-failed' };

    const meta = inspectImage(bytes);
    const coarse = coarseFilter(meta, this.deps.config.coarse);
    const signal = heuristicSignal(meta, message.text, first.summary ?? '', first.subType ?? '');
    const score = weightedScore(signal, this.deps.config.weights);
    const isPrivate = message.chatType === 'private';

    if (!coarse.ok && !isPrivate) {
      return { description: '', skipped: true, reason: `coarse:${coarse.reason}` };
    }
    if (!passesThreshold(score, this.deps.config.threshold) && !isPrivate) {
      return { description: '', skipped: true, reason: `interest:${score.toFixed(2)}` };
    }

    const description =
      this.deps.vision !== undefined ? await this.deps.vision.describe(images, message.text) : '';

    if (!passesThreshold(score, this.deps.config.threshold)) {
      return { description, skipped: false, reason: 'described-only' };
    }

    const tags = await this.deps.tagger.tag({ text: message.text, description });
    const hash = createHash('sha1').update(bytes).digest('hex');
    const existing = await this.deps.store.findByHash(hash);
    if (existing !== undefined) {
      return { description, skipped: false, reason: 'duplicate', sticker: existing };
    }

    const record: StickerRecord = {
      v: 1,
      id: `sticker_${hash.slice(0, 12)}`,
      hash,
      url: first.url,
      file: first.file,
      mime: meta.mime,
      width: meta.width,
      height: meta.height,
      bytes: meta.bytes,
      description: description.slice(0, 500),
      tags,
      scores: { ...signal, total: score },
      interest: this.deps.config.threshold,
      createdAt: new Date().toISOString(),
      uses: 0,
      chatId: message.chatId,
      senderId: message.senderId,
    };
    await this.deps.store.append(record);
    return { description, skipped: false, reason: 'stored', sticker: record };
  }

  /** 按概率决定是否回一张库存表情包。 */
  async pickReply(description = ''): Promise<StickerRecord | null> {
    if (this.random() > this.deps.config.replyChance) return null;
    const tags = await this.deps.tagger.tag({ description });
    const sticker = await this.deps.store.pickMatching(tags);
    if (sticker !== null) await this.deps.store.markUsed(sticker.id);
    return sticker;
  }

  async pickRandom(tag?: string): Promise<StickerRecord | null> {
    const sticker = await this.deps.store.pickRandom(tag !== undefined && tag.length > 0 ? [tag] : []);
    if (sticker !== null) await this.deps.store.markUsed(sticker.id);
    return sticker;
  }

  async stats(): Promise<{ count: number; tags: string[]; avgScore: number }> {
    const records = await this.deps.store.all();
    const counts = new Map<string, number>();
    let scoreSum = 0;
    for (const record of records) {
      scoreSum += record.scores.total;
      for (const tag of record.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    const tags = [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([tag, count]) => `${tag}(${count})`);
    return {
      count: records.length,
      tags,
      avgScore: records.length > 0 ? scoreSum / records.length : 0,
    };
  }
}
