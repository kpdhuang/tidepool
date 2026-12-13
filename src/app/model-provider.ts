import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** 主模型 / 备用模型（比如 DeepSeek 和 GPT 中转站）一键切换。 */
export type ModelProvider = 'primary' | 'alt';

export const DEFAULT_MODEL_PROVIDER: ModelProvider = 'primary';

export function parseModelProvider(value: unknown): ModelProvider | undefined {
  return value === 'primary' || value === 'alt' ? value : undefined;
}

export async function readModelProvider(file: string): Promise<ModelProvider> {
  try {
    const doc = JSON.parse(await readFile(file, 'utf8')) as { provider?: unknown };
    return parseModelProvider(doc.provider) ?? DEFAULT_MODEL_PROVIDER;
  } catch {
    return DEFAULT_MODEL_PROVIDER;
  }
}

export async function writeModelProvider(file: string, provider: ModelProvider): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify({ v: 1, provider }, null, 2), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}
