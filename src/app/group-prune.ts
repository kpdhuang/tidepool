import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { JsonStorage } from '../adapters/storage-json.js';

/** 给每个群的记忆文件瘦身；没有目录就当作还没建过。 */
export async function pruneGroupMemories(
  dir: string,
  options: { maxRecords: number; minWeight: number },
): Promise<number> {
  let removed = 0;
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return 0;
  }
  for (const file of files) {
    if (!file.endsWith('.json')) continue;
    const store = new JsonStorage(join(dir, file));
    removed += await store.prune(options);
  }
  return removed;
}
