/** 语音播报端口：Piper、云 TTS、空实现都该能满足它。 */
export interface SpeakerPort {
  /** 播报一段文字；return 是否真的排进队列 */
  speak(text: string, force?: boolean): Promise<boolean>;
  /** 打断当前播报，立刻读新内容（可选能力） */
  wakeNow?(): Promise<void>;
  isEnabled?(): boolean;
}
