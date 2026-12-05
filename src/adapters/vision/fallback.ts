import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';

/** 主识图器失败时自动落到兜底（通常是 OCR）。 */
export class FallbackVision implements VisionPort {
  constructor(
    private readonly primary: VisionPort,
    private readonly fallback: VisionPort,
  ) {}

  async describe(images: readonly ImageRef[], hint?: string): Promise<string> {
    const first = await this.primary.describe(images, hint).catch(() => '');
    if (first.trim().length > 0) return first;
    return this.fallback.describe(images, hint).catch(() => '');
  }
}
