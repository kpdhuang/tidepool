import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * 私聊和群聊之间的「单向记忆」开关。
 *
 * - `chat`（聊天模式，默认）：私聊能看到群里刚发生的事（单向，群里永远看不到私聊）；
 * - `safe`（安全模式）：两边完全隔离，私聊不带群里的短期记录，也看不到群来源的记忆。
 *
 * 单独存一个小文件而不是写进 config：agent 每条消息都读它，仪表盘点一下就能立刻生效，
 * 不用重启 tidepool。
 */
export type MemoryMode = 'safe' | 'chat';

export const DEFAULT_MEMORY_MODE: MemoryMode = 'chat';

export function parseMemoryMode(value: unknown): MemoryMode | undefined {
  return value === 'safe' || value === 'chat' ? value : undefined;
}

/** 读不到/写坏了都按默认（聊天模式）处理，绝不因为一个开关挡住消息。 */
export async function readMemoryMode(file: string): Promise<MemoryMode> {
  try {
    const doc = JSON.parse(await readFile(file, 'utf8')) as { mode?: unknown };
    return parseMemoryMode(doc.mode) ?? DEFAULT_MEMORY_MODE;
  } catch {
    return DEFAULT_MEMORY_MODE;
  }
}

export async function writeMemoryMode(file: string, mode: MemoryMode): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify({ mode }), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}
