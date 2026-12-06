import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface MemoryRow {
  text?: string;
  kind?: string;
  weight?: number;
  createdAt?: string;
  status?: string;
  id?: string;
  tags?: string[];
  updatedAt?: string;
}

export interface MemoryDoc {
  v: 1;
  records: MemoryRow[];
}

export async function loadMemoryDoc(root: string): Promise<MemoryDoc> {
  const text = await readFile(join(root, 'data', 'memory.json'), 'utf8');
  const doc = JSON.parse(text) as MemoryDoc;
  return Array.isArray(doc.records) ? doc : { v: 1, records: [] };
}

export async function saveMemoryDoc(root: string, doc: MemoryDoc): Promise<void> {
  const file = join(root, 'data', 'memory.json');
  const tmp = `${file}.dash.tmp`;
  await writeFile(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
}

/** 群记忆条数：dashboard 只显示总记忆，这里提示还有多少条只在群里可见。 */
export async function countGroupMemory(root: string): Promise<number> {
  try {
    const dir = join(root, 'data', 'memory', 'groups');
    const files = await readdir(dir);
    let count = 0;
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      try {
        const doc = JSON.parse(await readFile(join(dir, file), 'utf8')) as { records?: unknown[] };
        if (Array.isArray(doc.records)) count += doc.records.length;
      } catch {
        // 坏文件跳过
      }
    }
    return count;
  } catch {
    return 0;
  }
}

/** 关键词检索：空查询返回最近 60 条，按创建时间倒序。 */
export async function searchMemory(root: string, query: string): Promise<MemoryRow[]> {
  const text = await readFile(join(root, 'data', 'memory.json'), 'utf8');
  const doc = JSON.parse(text) as { records?: MemoryRow[] };
  const rows = (doc.records ?? []).filter((row) => row.status !== 'archived');
  const needle = query.trim().toLowerCase();
  const matched =
    needle.length === 0
      ? rows
      : rows.filter((row) => (row.text ?? '').toLowerCase().includes(needle));
  return matched
    .sort((a, b) => (Date.parse(b.createdAt ?? '') || 0) - (Date.parse(a.createdAt ?? '') || 0))
    .slice(0, 60)
    .map((row) => ({
      text: (row.text ?? '').replace(/\s+/g, ' ').slice(0, 200),
      kind: row.kind ?? 'unknown',
      weight: row.weight ?? 0,
      createdAt: row.createdAt,
    }));
}
