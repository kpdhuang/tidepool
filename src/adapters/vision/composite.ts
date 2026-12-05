import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';
import { cleanReadableText } from './text-quality.js';

/** 并行跑多个本地识图器，合并结果；任何一个挂了都不影响另一个。 */
export class CompositeVision implements VisionPort {
  constructor(private readonly parts: readonly VisionPort[]) {}

  async describe(images: readonly ImageRef[], hint?: string): Promise<string> {
    const results = await Promise.allSettled(this.parts.map((part) => part.describe(images, hint)));
    const texts = results
      .filter((result): result is PromiseFulfilledResult<string> => result.status === 'fulfilled')
      .map((result) => cleanReadableText(result.value))
      .filter((text) => text.length > 0);
    const unique = [...new Set(texts)];
    return unique.join('\n').slice(0, 1200);
  }
}
