import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * 「沉默时段」开关：每天 23:30–07:30 默认是不在线的，群聊一律不接。
 *
 * 主人可以把它打开：这段时间群聊照常处理（被 @ 必回，没被叫按谷时规则偶尔接话）；
 * 私聊仍然保持沉默——她只是「还没睡」，不是半夜等消息。
 *
 * 和 memory-mode 一样存小文件，agent 每条消息读一次，切换立即生效。
 */
export const DEFAULT_QUIET_CHAT = false;

export function parseQuietChat(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

/** 读不到/写坏了都按「沉默」处理，绝不因为开关挡住消息。 */
export async function readQuietChat(file: string): Promise<boolean> {
  try {
    const doc = JSON.parse(await readFile(file, 'utf8')) as { allow?: unknown };
    return doc.allow === true;
  } catch {
    return DEFAULT_QUIET_CHAT;
  }
}

export async function writeQuietChat(file: string, allow: boolean): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify({ allow }), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}
