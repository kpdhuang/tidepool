import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';
import { loadImage, type FetchLike } from './load.js';

export interface BlipVisionOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

interface BlipResponse {
  text?: string;
}

/** 本机 BLIP 服务：照片/表情包的画面描述，不上传云端。 */
export class BlipVision implements VisionPort {
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: BlipVisionOptions = {}) {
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
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 120_000),
      });
      if (!response.ok) return '';
      const data = (await response.json()) as BlipResponse;
      return (data.text ?? '').trim();
    } catch {
      return '';
    }
  }
}
