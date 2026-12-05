import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { StickerRecord } from '../core/types.js';

interface StickerDocument {
  v: 1;
  records: StickerRecord[];
}

/** 表情包库存：去重、随机取、记录使用。 */
export class StickerStore {
  constructor(private readonly file = 'data/stickers.json') {}

  private async load(): Promise<StickerDocument> {
    try {
      const raw = await readFile(this.file, 'utf8');
      const doc = JSON.parse(raw) as StickerDocument;
      if (doc.v !== 1 || !Array.isArray(doc.records)) throw new Error(`表情包存储格式非法: ${this.file}`);
      return doc;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { v: 1, records: [] };
      throw error;
    }
  }

  private async save(doc: StickerDocument): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(doc, null, 2), 'utf8');
    await rename(tmp, this.file);
    await chmod(this.file, 0o600).catch(() => undefined);
  }

  async all(): Promise<StickerRecord[]> {
    return (await this.load()).records;
  }

  async findByHash(hash: string): Promise<StickerRecord | undefined> {
    return (await this.load()).records.find((record) => record.hash === hash);
  }

  /** 重复 hash 不重复存；返回是否新写入。 */
  async append(record: StickerRecord): Promise<boolean> {
    const doc = await this.load();
    if (doc.records.some((item) => item.hash === record.hash)) return false;
    doc.records.push(record);
    await this.save(doc);
    return true;
  }

  async pickRandom(tags: readonly string[] = []): Promise<StickerRecord | null> {
    const records = (await this.load()).records;
    if (records.length === 0) return null;
    const pool =
      tags.length > 0
        ? records.filter((record) => record.tags.some((tag) => tags.includes(tag)))
        : records;
    const list = pool.length > 0 ? pool : records;
    return list[Math.floor(Math.random() * list.length)] ?? null;
  }

  /** 只返回标签有交集的；没有匹配就 null（回复用，避免乱发）。 */
  async pickMatching(tags: readonly string[]): Promise<StickerRecord | null> {
    if (tags.length === 0) return null;
    const records = (await this.load()).records.filter((record) =>
      record.tags.some((tag) => tags.includes(tag)),
    );
    if (records.length === 0) return null;
    return records[Math.floor(Math.random() * records.length)] ?? null;
  }

  async markUsed(id: string): Promise<void> {
    const doc = await this.load();
    const record = doc.records.find((item) => item.id === id);
    if (record === undefined) return;
    record.uses += 1;
    record.usedAt = new Date().toISOString();
    await this.save(doc);
  }
}
