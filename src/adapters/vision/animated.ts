import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ImageRef } from '../../core/types.js';
import type { VisionPort } from '../../ports/vision.js';
import { loadImage, type FetchLike } from './load.js';

const execFileAsync = promisify(execFile);

export interface ExtractedFrames {
  frames: string[];
  durationSeconds?: number;
  cleanup: () => Promise<void>;
}

export interface AnimatedVisionOptions {
  maxFrames?: number;
  fetchImpl?: FetchLike;
  extract?: (bytes: Buffer, image: ImageRef) => Promise<ExtractedFrames>;
}

function isAnimatedContainer(bytes: Buffer): boolean {
  const head = bytes.subarray(0, 12);
  if (head.subarray(0, 4).toString('ascii') === 'GIF8') return true;
  if (head.subarray(0, 4).toString('ascii') === 'RIFF' && head.subarray(8, 12).toString('ascii') === 'WEBP') {
    return bytes.includes('ANIM');
  }
  return bytes.subarray(0, 8).toString('ascii').includes('PNG') && bytes.includes('acTL');
}

function extensionFor(bytes: Buffer): string {
  if (bytes.subarray(0, 4).toString('ascii') === 'GIF8') return 'gif';
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF') return 'webp';
  if (bytes.subarray(0, 4).toString('ascii').includes('PNG')) return 'png';
  return 'img';
}

export async function extractFrames(
  bytes: Buffer,
  _image: ImageRef,
  maxFrames = 1,
): Promise<ExtractedFrames> {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-anim-'));
  const input = join(dir, `input.${extensionFor(bytes)}`);
  const cleanup = async (): Promise<void> => {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  };
  try {
    await writeFile(input, bytes);
    const probe = await execFileAsync(
      process.env.FFPROBE_PATH ?? 'ffprobe',
      [
        '-v', 'error', '-count_frames', '-select_streams', 'v:0',
        '-show_entries', 'stream=nb_read_frames,duration',
        '-of', 'json', input,
      ],
      { timeout: 30_000, maxBuffer: 1_000_000 },
    );
    const parsed = JSON.parse(probe.stdout) as {
      streams?: Array<{ nb_read_frames?: string; duration?: string }>;
    };
    const stream = parsed.streams?.[0];
    const total = Number(stream?.nb_read_frames ?? 0);
    if (!Number.isFinite(total) || total <= 1) {
      await cleanup();
      return { frames: [], cleanup: async () => undefined };
    }
    const count = Math.min(Math.max(1, maxFrames), total);
    const indices = new Set<number>();
    if (count === 1) {
      indices.add(Math.floor((total - 1) / 2));
    } else {
      for (let i = 0; i < count; i += 1) {
        indices.add(Math.floor((i * (total - 1)) / (count - 1)));
      }
    }
    const expr = [...indices].map((index) => `eq(n\\,${index})`).join('+');
    await execFileAsync(
      process.env.FFMPEG_PATH ?? 'ffmpeg',
      [
        '-v', 'error', '-i', input,
        '-vf', `select=${expr}`,
        '-fps_mode', 'vfr',
        '-frames:v', String(count),
        join(dir, 'frame-%02d.png'),
      ],
      { timeout: 60_000, maxBuffer: 2_000_000 },
    );
    const files = (await readdir(dir))
      .filter((name) => name.startsWith('frame-') && name.endsWith('.png'))
      .sort()
      .map((name) => join(dir, name));
    if (files.length === 0) {
      await cleanup();
      return { frames: [], cleanup: async () => undefined };
    }
    return {
      frames: files,
      durationSeconds: Number(stream?.duration) || undefined,
      cleanup,
    };
  } catch {
    await cleanup();
    return { frames: [], cleanup: async () => undefined };
  }
}

/** 动图拆帧：逐帧描述后按时间顺序拼接，让模型能推断“在干嘛”。 */
export class AnimatedVision implements VisionPort {
  constructor(
    private readonly inner: VisionPort,
    private readonly options: AnimatedVisionOptions = {},
  ) {}

  async describe(images: readonly ImageRef[], hint?: string): Promise<string> {
    const outputs: string[] = [];
    for (const image of images) {
      const bytes = await loadImage(image, this.options.fetchImpl);
      if (bytes === undefined || !isAnimatedContainer(bytes)) {
        outputs.push(await this.inner.describe([image], hint));
        continue;
      }
      const extract = this.options.extract ?? ((b: Buffer, i: ImageRef) => extractFrames(b, i, this.options.maxFrames ?? 1));
      const extracted = await extract(bytes, image);
      try {
        if (extracted.frames.length === 0) {
          outputs.push(await this.inner.describe([image], hint));
          continue;
        }
        if (extracted.frames.length === 1) {
          const desc = await this.inner.describe(
            [{ file: extracted.frames[0] }],
            '动图中间帧，重点描述动作和姿势',
          );
          if (desc.trim().length > 0) {
            const duration = extracted.durationSeconds !== undefined ? `，约${extracted.durationSeconds.toFixed(1)}秒` : '';
            outputs.push(`[动图中间帧${duration}]
${desc.trim()}`);
          }
          continue;
        }
        const descriptions: string[] = [];
        for (let index = 0; index < extracted.frames.length; index += 1) {
          const desc = await this.inner.describe(
            [{ file: extracted.frames[index] }],
            `动图第 ${index + 1}/${extracted.frames.length} 帧，重点描述动作和姿势`,
          );
          if (desc.trim().length > 0) descriptions.push(`第${index + 1}帧：${desc.trim()}`);
        }
        if (descriptions.length > 0) {
          const duration = extracted.durationSeconds !== undefined ? `，约${extracted.durationSeconds.toFixed(1)}秒` : '';
          outputs.push(`[动图 ${extracted.frames.length} 帧${duration}，按时间顺序]\n${descriptions.join('\n')}`);
        }
      } finally {
        await extracted.cleanup();
      }
    }
    return outputs.join('\n').slice(0, 2200);
  }
}
