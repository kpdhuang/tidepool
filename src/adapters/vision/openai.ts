import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';
import { loadImage, type FetchLike } from './load.js';

export interface OpenAIVisionOptions {
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | Array<{ text?: string }> } }>;
}

function mimeOf(bytes: Buffer): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return 'image/png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes[0] === 0x47 && bytes[1] === 0x49) return 'image/gif';
  if (bytes[0] === 0x52 && bytes[1] === 0x49) return 'image/webp';
  return 'image/jpeg';
}

/**
 * OpenAI 兼容的视觉接口（Qwen-VL / GLM-4V / GPT-4o 等）。
 * 配置 baseUrl + model + apiKey 即可，不绑定具体厂商。
 */
export class OpenAIVision implements VisionPort {
  private readonly fetchImpl: FetchLike;

  constructor(private readonly options: OpenAIVisionOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async describe(images: readonly ImageRef[], hint?: string): Promise<string> {
    if (this.options.apiKey === undefined || this.options.apiKey.length === 0) return '';

    const content: Array<Record<string, unknown>> = [
      {
        type: 'text',
        text:
          hint !== undefined && hint.trim().length > 0
            ? `用一两句话描述这张图，并结合这句话理解：${hint.trim()}`
            : '用一两句话描述这张图，重点说画面内容和文字。',
      },
    ];

    for (const image of images) {
      const bytes = await loadImage(image, this.options.fetchImpl);
      if (bytes === undefined) continue;
      content.push({
        type: 'image_url',
        image_url: { url: `data:${mimeOf(bytes)};base64,${bytes.toString('base64')}` },
      });
    }
    if (content.length === 1) return '';

    try {
      const response = await this.fetchImpl(
        `${this.options.baseUrl ?? 'https://api.openai.com/v1'}/chat/completions`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${this.options.apiKey}`,
          },
          body: JSON.stringify({
            model: this.options.model ?? 'gpt-4o-mini',
            messages: [{ role: 'user', content }],
            max_tokens: 300,
          }),
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 60_000),
        },
      );
      if (!response.ok) return '';
      const data = (await response.json()) as ChatCompletionResponse;
      const raw = data.choices?.[0]?.message?.content;
      if (typeof raw === 'string') return raw.trim();
      if (Array.isArray(raw)) {
        return raw
          .map((part) => part.text ?? '')
          .join('')
          .trim();
      }
      return '';
    } catch {
      return '';
    }
  }
}
