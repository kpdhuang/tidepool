import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { primeAudioDevice, spawnRun, wakeSwayDisplay } from './device.js';
import { buildFfmpegArgs } from './effects.js';
import { synthesize } from './engines.js';
import { clampPitch, clampVolume, readSpeakerState, writeSpeakerState } from './state.js';
import { cleanSpeechText } from './text.js';
import type {
  SpeakerConfig,
  SpeakerEngine,
  SpeakerOptions,
  SpeakerPreset,
  SpeakerState,
} from './types.js';

export type { SpeakerConfig, SpeakerEngine, SpeakerOptions, SpeakerPreset } from './types.js';
export { cleanSpeechText };

/** 15 秒内刚醒过屏，就当链路已经热了 */
const WAKE_RECENT_MS = 15_000;
/** 2 分钟内刚放过音，前导只补 300ms */
const PLAYBACK_RECENT_MS = 120_000;
/** 15 秒内预热过就不再预热 */
const PRIME_RECENT_MS = 15_000;

/** 本地 TTS（sherpa / piper / kokoro）+ ALSA 播放；只在“音箱模式”或显式 !speak 时出声。 */
export class SpeakerService {
  private enabled: boolean;
  private volume: number;
  private pitch: number;
  private engine: SpeakerEngine;
  private kokoroVoice: string;
  private sherpaSpeaker: number;
  private preset: SpeakerPreset;
  private chain: Promise<void> = Promise.resolve();
  private lastPlaybackAt = 0;
  private lastWakeAt = 0;
  private lastPrimeAt = 0;
  private readonly statePath: string;

  constructor(
    private readonly config: SpeakerConfig,
    private readonly options: SpeakerOptions = {},
  ) {
    this.enabled = config.enabled;
    this.volume = config.volume;
    this.pitch = config.pitch;
    this.engine = config.engine;
    this.kokoroVoice = config.kokoroVoice;
    this.sherpaSpeaker = config.sherpaSpeaker;
    this.preset = config.preset;
    this.statePath = options.statePath ?? 'data/speaker.json';
  }

  /** 运行时状态（data/speaker.json）覆盖 config 默认值。 */
  async init(): Promise<void> {
    const doc = await readSpeakerState(this.statePath);
    if (typeof doc.enabled === 'boolean') this.enabled = doc.enabled;
    if (typeof doc.volume === 'number') this.volume = doc.volume;
    if (typeof doc.pitch === 'number') this.pitch = doc.pitch;
    if (doc.engine === 'piper' || doc.engine === 'kokoro' || doc.engine === 'sherpa') {
      this.engine = doc.engine;
    }
    if (typeof doc.kokoroVoice === 'string') this.kokoroVoice = doc.kokoroVoice;
    if (typeof doc.sherpaSpeaker === 'number') this.sherpaSpeaker = doc.sherpaSpeaker;
    if (doc.preset === 'normal' || doc.preset === 'moss') this.preset = doc.preset;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.enabled = enabled;
    await this.saveState();
  }

  async setVolume(volume: number): Promise<void> {
    this.volume = clampVolume(volume);
    await this.saveState();
  }

  async setPitch(pitch: number): Promise<void> {
    this.pitch = clampPitch(pitch);
    await this.saveState();
  }

  async setEngine(engine: SpeakerEngine): Promise<void> {
    this.engine = engine;
    await this.saveState();
  }

  async setKokoroVoice(voice: string): Promise<void> {
    this.kokoroVoice = voice;
    await this.saveState();
  }

  async setSherpaSpeaker(speaker: number): Promise<void> {
    this.sherpaSpeaker = Math.max(0, Math.round(speaker));
    await this.saveState();
  }

  async setPreset(preset: SpeakerPreset): Promise<void> {
    this.preset = preset;
    await this.saveState();
  }

  getVolume(): number {
    return this.volume;
  }
  getPitch(): number {
    return this.pitch;
  }
  getEngine(): SpeakerEngine {
    return this.engine;
  }
  getSherpaSpeaker(): number {
    return this.sherpaSpeaker;
  }
  getKokoroVoice(): string {
    return this.kokoroVoice;
  }
  getPreset(): SpeakerPreset {
    return this.preset;
  }

  private snapshot(): SpeakerState {
    return {
      enabled: this.enabled,
      volume: this.volume,
      pitch: this.pitch,
      engine: this.engine,
      kokoroVoice: this.kokoroVoice,
      sherpaSpeaker: this.sherpaSpeaker,
      preset: this.preset,
    };
  }

  private async saveState(): Promise<void> {
    await writeSpeakerState(this.statePath, this.snapshot());
  }

  private async wake(): Promise<void> {
    if (this.options.wakeDisplay !== undefined) return this.options.wakeDisplay();
    if (await wakeSwayDisplay()) this.lastWakeAt = Date.now();
  }

  private async primeAudio(): Promise<void> {
    if (this.options.run !== undefined) {
      this.lastPrimeAt = Date.now();
      return;
    }
    if (await primeAudioDevice(this.config.device)) this.lastPrimeAt = Date.now();
  }

  async wakeNow(): Promise<void> {
    await this.wake();
    await this.primeAudio();
  }

  private async run(file: string, args: string[], input?: string): Promise<void> {
    if (this.options.run !== undefined) return this.options.run(file, args, input);
    return spawnRun(file, args, input);
  }

  /** 返回是否真的排入了播放队列；代码块/URL/空文本会被过滤。 */
  async speak(text: string, force = false): Promise<boolean> {
    if (!force && !this.enabled) return false;
    const clean = cleanSpeechText(text, this.config.maxChars);
    if (clean.length < 2) return false;
    const dir = await mkdtemp(join(tmpdir(), 'tidepool-tts-'));
    const wav = join(dir, 'out.wav');
    const task = async (): Promise<void> => {
      try {
        const hadRecentWake = Date.now() - this.lastWakeAt < WAKE_RECENT_MS;
        await this.wake();
        if (Date.now() - this.lastPrimeAt > PRIME_RECENT_MS) await this.primeAudio();
        console.log(`[speaker] synth start engine=${this.engine}`);
        await synthesize(
          this.engine,
          this.config,
          { run: (file, args, input) => this.run(file, args, input) },
          clean,
          this.sherpaSpeaker,
          wav,
        );
        let playFile = wav;
        // HDMI 冷启动会吞开头；连续播放时 sink 已醒，只补很短前导。
        const leadInMs =
          hadRecentWake || Date.now() - this.lastPlaybackAt < PLAYBACK_RECENT_MS ? 300 : 1500;
        if (this.options.run === undefined) {
          const padded = join(dir, 'padded.wav');
          try {
            await this.run(
              'ffmpeg',
              buildFfmpegArgs(
                { preset: this.preset, pitch: this.pitch, volume: this.volume, leadInMs },
                wav,
                padded,
              ),
            );
            playFile = padded;
          } catch {
            playFile = wav;
          }
        }
        console.log(`[speaker] aplay start lead=${leadInMs}ms`);
        await this.run('aplay', ['-q', '-D', this.config.device, playFile]);
        console.log('[speaker] aplay done');
        this.lastPlaybackAt = Date.now();
      } finally {
        await rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }
    };
    this.chain = this.chain.then(task).catch((error) => {
      console.error(`[speaker] ${String(error)}`);
    });
    return true;
  }
}
