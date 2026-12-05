import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';
import { loadImage, type FetchLike } from './load.js';

export interface OllamaVisionOptions {
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

interface OllamaChatResponse {
  message?: { content?: string };
}

/**
 * 本地 VLM（Ollama）：能描述照片内容，不把图片发到云端。
 * 失败时返回空串，由 FallbackVision 落到 OCR。
 */
export class OllamaVision implements VisionPort {
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: OllamaVisionOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async describe(images: readonly ImageRef[], hint?: string): Promise<string> {
    const encoded: string[] = [];
    for (const image of images) {
      const bytes = await loadImage(image, this.options.fetchImpl);
      if (bytes !== undefined) encoded.push(bytes.toString('base64'));
    }
    if (encoded.length === 0) return '';

    const prompt =
      hint !== undefined && hint.trim().length > 0
        ? `Describe this image in 1-2 short sentences, considering: ${hint.trim()}. Mention the main subject, expression/emotion, and any visible text.`
        : 'Describe this image in 1-2 short sentences. Mention the main subject, expression/emotion, and any visible text.';

    try {
      const response = await this.fetchImpl(
        `${this.options.baseUrl ?? 'http://127.0.0.1:11434'}/api/chat`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            model: this.options.model ?? 'moondream',
            stream: false,
            messages: [{ role: 'user', content: prompt, images: encoded }],
          }),
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 120_000),
        },
      );
      if (!response.ok) return '';
      const data = (await response.json()) as OllamaChatResponse;
      return (data.message?.content ?? '').trim();
    } catch {
      return '';
    }
  }
}
