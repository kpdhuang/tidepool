import type { SpeakerPreset } from './types.js';

export interface EffectOptions {
  preset: SpeakerPreset;
  /** -12..12 半音 */
  pitch: number;
  /** 0..100 */
  volume: number;
  /** 开头补多少毫秒静音 */
  leadInMs: number;
}

/**
 * ffmpeg 滤镜链：MOSS 音色、额外变调、音量、前导静音、尾部补静音。
 * 纯函数，方便单测——播放链路本身没法在 CI 里跑。
 */
export function buildFfmpegArgs(options: EffectOptions, input: string, output: string): string[] {
  const filters = [
    ...(options.preset === 'moss'
      ? [
          // 只垫首音，保留原来的 MOSS 音色
          'adelay=150:all=1',
          'rubberband=pitch=0.8:tempo=0.9:formant=preserved',
          'bass=g=2:f=110:w=0.6',
          'lowpass=f=4800',
          'aecho=0.8:0.4:50:0.12',
        ]
      : []),
    ...(options.pitch === 0
      ? []
      : [`rubberband=pitch=${(2 ** (options.pitch / 12)).toFixed(4)}`]),
    `volume=${(options.volume / 100).toFixed(2)}`,
    `adelay=${options.leadInMs}:all=1`,
    'apad=pad_dur=2.0',
  ];
  return ['-y', '-v', 'error', '-i', input, '-af', filters.join(','), '-ar', '48000', output];
}
