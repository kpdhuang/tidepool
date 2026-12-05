import { writeFile } from 'node:fs/promises';
import type { SpeakerConfig, SpeakerEngine } from './types.js';

export interface EngineDeps {
  run: (file: string, args: string[], input?: string) => Promise<void>;
}

/** 把一句话合成到 wav：sherpa 走常驻服务，失败回落脚本；piper/kokoro 直接跑脚本。 */
export async function synthesize(
  engine: SpeakerEngine,
  config: SpeakerConfig,
  deps: EngineDeps,
  text: string,
  speaker: number,
  wav: string,
): Promise<void> {
  if (engine === 'sherpa') {
    try {
      const response = await fetch(`${config.sherpaUrl}/tts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, speaker }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error(`tts ${response.status}`);
      await writeFile(wav, Buffer.from(await response.arrayBuffer()));
    } catch {
      await deps.run(config.sherpaPython, [config.sherpaScript, String(speaker), wav], text);
    }
    return;
  }
  if (engine === 'kokoro') {
    await deps.run(config.kokoroPython, [config.kokoroScript, config.kokoroVoice, wav], text);
    return;
  }
  await deps.run(config.piper, ['-m', config.model, '-f', wav], text);
}
