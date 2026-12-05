import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { VoiceRef } from '../../core/types.js';

const execFileAsync = promisify(execFile);

export interface LocalAsrOptions {
  scriptPath?: string;
  silkScriptPath?: string;
  pythonPath?: string;
  ffmpegPath?: string;
  timeoutMs?: number;
  run?: (wavPath: string) => Promise<string>;
}

/** 本地语音转文字：ffmpeg 统一转 16k wav，再走 faster-whisper。 */
export class LocalAsr {
  private readonly scriptPath: string;
  private readonly silkScriptPath: string;
  private readonly pythonPath: string;
  private readonly ffmpegPath: string;

  constructor(private readonly options: LocalAsrOptions = {}) {
    this.scriptPath = options.scriptPath ?? 'scripts/asr-file.py';
    this.silkScriptPath = options.silkScriptPath ?? 'scripts/silk-to-wav.py';
    this.pythonPath = options.pythonPath ?? `${process.env.HOME ?? ''}/.dsh/bilibili/asr-venv/bin/python`;
    this.ffmpegPath = options.ffmpegPath ?? 'ffmpeg';
  }

  private async load(voice: VoiceRef): Promise<Buffer | undefined> {
    if (voice.file !== undefined && voice.file.startsWith('/')) {
      try {
        return await readFile(voice.file);
      } catch {
        // 落到 URL
      }
    }
    if (voice.url !== undefined) {
      try {
        const response = await fetch(voice.url, { signal: AbortSignal.timeout(20_000) });
        if (!response.ok) return undefined;
        return Buffer.from(await response.arrayBuffer());
      } catch {
        return undefined;
      }
    }
    return undefined;
  }

  async transcribe(voices: readonly VoiceRef[]): Promise<string> {
    const out: string[] = [];
    for (const voice of voices) {
      const bytes = await this.load(voice);
      if (bytes === undefined) continue;
      const dir = await mkdtemp(join(tmpdir(), 'tidepool-voice-'));
      try {
        const isSilk = bytes.includes(Buffer.from('#!SILK'));
        const input = join(dir, isSilk ? 'input.silk' : 'input.audio');
        const wav = join(dir, 'out.wav');
        await writeFile(input, bytes);
        let source = input;
        if (isSilk) {
          const decoded = join(dir, 'silk.wav');
          try {
            await execFileAsync(this.pythonPath, [this.silkScriptPath, input, decoded], {
              timeout: 30_000,
              maxBuffer: 1_000_000,
            });
            source = decoded;
          } catch {
            source = input;
          }
        }
        await execFileAsync(
          this.ffmpegPath,
          ['-y', '-v', 'error', '-i', source, '-ar', '16000', '-ac', '1', wav],
          { timeout: 30_000 },
        );
        const text =
          this.options.run !== undefined
            ? await this.options.run(wav)
            : (
                await execFileAsync(this.pythonPath, [this.scriptPath, wav], {
                  timeout: this.options.timeoutMs ?? 180_000,
                  maxBuffer: 1_000_000,
                })
              ).stdout.trim();
        if (text.length > 0) {
          try {
            const parsed = JSON.parse(text) as { text?: string };
            out.push((parsed.text ?? '').trim());
          } catch {
            out.push(text);
          }
        }
      } catch {
        // 语音解码/转写失败就跳过
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    }
    return out.filter((text) => text.length > 0).join('\n').slice(0, 2000);
  }
}
