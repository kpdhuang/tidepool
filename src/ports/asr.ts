import type { VoiceRef } from '../core/types.js';

/** 语音识别端口：本地模型、云端接口都能实现。 */
export interface AsrPort {
  transcribe(voices: readonly VoiceRef[]): Promise<string>;
}
