import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';
import { loadImage, type FetchLike } from './load.js';

const execFileAsync = promisify(execFile);

export interface OcrVisionOptions {
  fetchImage?: FetchLike;
  tmpDir?: string;
  lang?: string;
  timeoutMs?: number;
}

/**
 * 本地 OCR：适合截图、聊天记录、文档照片。
 * 不依赖模型，装好 tesseract 就能用。
 */
export class OcrVision implements VisionPort {
  constructor(private readonly options: OcrVisionOptions = {}) {}

  async describe(images: readonly ImageRef[]): Promise<string> {
    const dir = this.options.tmpDir ?? '/tmp/tidepool-vision';
    await mkdir(dir, { recursive: true });
    const texts: string[] = [];

    for (const [index, image] of images.entries()) {
      const bytes = await loadImage(image, this.options.fetchImage);
      if (bytes === undefined) continue;

      const key = createHash('sha1')
        .update(`${image.url ?? image.file ?? ''}:${index}:${bytes.length}`)
        .digest('hex');
      const file = join(dir, `${key}.img`);
      await writeFile(file, bytes);
      try {
        const { stdout } = await execFileAsync(
          'tesseract',
          [file, 'stdout', '-l', this.options.lang ?? 'chi_sim+eng', '--psm', '6'],
          { timeout: this.options.timeoutMs ?? 20_000 },
        );
        const text = stdout.trim();
        if (text.length > 0) {
          texts.push(images.length > 1 ? `[图片${index + 1}] ${text}` : text);
        }
      } catch {
        // 单张失败不影响其它图
      } finally {
        await rm(file, { force: true });
      }
    }

    return texts.join('\n');
  }
}
