export type SpeakerEngine = 'piper' | 'kokoro' | 'sherpa';
export type SpeakerPreset = 'normal' | 'moss';

export interface SpeakerConfig {
  enabled: boolean;
  device: string;
  volume: number;
  pitch: number;
  piper: string;
  model: string;
  maxChars: number;
  engine: SpeakerEngine;
  kokoroVoice: string;
  sherpaPython: string;
  sherpaScript: string;
  sherpaSpeaker: number;
  sherpaUrl: string;
  preset: SpeakerPreset;
  kokoroPython: string;
  kokoroScript: string;
}

export interface SpeakerOptions {
  run?: (file: string, args: string[], input?: string) => Promise<void>;
  statePath?: string;
  wakeDisplay?: () => Promise<void>;
}

/** data/speaker.json 里存的东西，覆盖 config 的默认值。 */
export interface SpeakerState {
  enabled: boolean;
  volume: number;
  pitch: number;
  engine: SpeakerEngine;
  kokoroVoice: string;
  sherpaSpeaker: number;
  preset: SpeakerPreset;
}
