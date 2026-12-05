import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';
import { loadImage, type FetchLike } from './load.js';

export interface FlorenceVisionOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

interface FlorenceResponse {
  text?: string;
}

/** 本机 Florence-2 详细描述服务；不上传云端。 */
export class FlorenceVision implements VisionPort {
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: FlorenceVisionOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async describe(images: readonly ImageRef[], hint?: string): Promise<string> {
    const encoded: string[] = [];
    for (const image of images) {
      const bytes = await loadImage(image, this.options.fetchImpl);
      if (bytes !== undefined) encoded.push(bytes.toString('base64'));
    }
    if (encoded.length === 0) return '';
    try {
      const response = await this.fetchImpl(`${this.options.baseUrl ?? 'http://127.0.0.1:11435'}/describe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ images: encoded, hint }),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 180_000),
      });
      if (!response.ok) return '';
      const data = (await response.json()) as FlorenceResponse;
      return (data.text ?? '').trim();
    } catch {
      return '';
    }
  }
}
