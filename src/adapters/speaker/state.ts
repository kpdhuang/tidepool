import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SpeakerState } from './types.js';

export function clampVolume(volume: number): number {
  return Math.min(100, Math.max(0, Math.round(volume)));
}

export function clampPitch(pitch: number): number {
  return Math.min(12, Math.max(-12, Math.round(pitch)));
}

/** 读运行时状态；文件不在/坏了就返回空对象，用 config 默认值。 */
export async function readSpeakerState(path: string): Promise<Partial<SpeakerState>> {
  try {
    const doc = JSON.parse(await readFile(path, 'utf8')) as Partial<SpeakerState>;
    return doc;
  } catch {
    return {};
  }
}

export async function writeSpeakerState(path: string, state: SpeakerState): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  await chmod(tmp, 0o600).catch(() => undefined);
  await rename(tmp, path);
  await chmod(path, 0o600).catch(() => undefined);
}
