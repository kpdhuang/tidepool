import { chmod, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { withFileLock } from '../core/file-lock.js';
import type { MemoryRecord } from '../core/types.js';
import type { MemoryPruneOptions, MemoryQuery, StoragePort } from '../ports/storage.js';

interface StoreDocument {
  v: 1;
  records: MemoryRecord[];
}

/**
 * 文件存储：600 条量级足够，写入用临时文件 + rename 保证原子性。
 * 读的时候带 mtime/size 缓存——每条消息都全量解析几百 KB 太浪费。
 * 数据量上来后换 sqlite 适配器即可，core 不动。
 */
export class JsonStorage implements StoragePort {
  readonly name = 'json';

  private cache: { doc: StoreDocument; mtimeMs: number; size: number } | undefined;
  /** 写操作串行：并行的 append 不会互相覆盖 */
  private writes: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string) {}

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writes.then(() =>
      withFileLock(this.file, async () => {
        // 别的进程可能刚写过：丢缓存，锁内重新读
        this.cache = undefined;
        return task();
      }),
    );
    this.writes = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async load(): Promise<StoreDocument> {
    let info;
    try {
      info = await stat(this.file);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const doc: StoreDocument = { v: 1, records: [] };
      this.cache = { doc, mtimeMs: 0, size: 0 };
      return doc;
    }
    if (this.cache !== undefined && this.cache.mtimeMs === info.mtimeMs && this.cache.size === info.size) {
      return this.cache.doc;
    }
    const raw = await readFile(this.file, 'utf8');
    const doc = JSON.parse(raw) as unknown;
    if (
      typeof doc !== 'object' ||
      doc === null ||
      (doc as StoreDocument).v !== 1 ||
      !Array.isArray((doc as StoreDocument).records)
    ) {
      throw new Error(`存储文件格式非法: ${this.file}`);
    }
    this.cache = { doc: doc as StoreDocument, mtimeMs: info.mtimeMs, size: info.size };
    return doc as StoreDocument;
  }

  private async save(doc: StoreDocument): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 });
    await chmod(tmp, 0o600).catch(() => undefined);
    await rename(tmp, this.file);
    await chmod(this.file, 0o600).catch(() => undefined);
    const info = await stat(this.file);
    this.cache = { doc, mtimeMs: info.mtimeMs, size: info.size };
  }

  async append(record: MemoryRecord): Promise<void> {
    await this.exclusive(async () => {
      const doc = await this.load();
      const index = doc.records.findIndex((r) => r.id === record.id);
      if (index >= 0) {
        doc.records[index] = record;
      } else {
        doc.records.push(record);
      }
      await this.save(doc);
    });
  }

  /** 记忆只增不减会把检索拖死：先丢权重低到没救的，再按上限裁最弱的。 */
  async prune(options: MemoryPruneOptions): Promise<number> {
    return this.exclusive(async () => {
      const doc = await this.load();
      const minWeight = options.minWeight ?? 0.05;
      const before = doc.records.length;
      let records = doc.records.filter((r) => !(r.status === 'active' && r.weight < minWeight));
      if (records.length > options.maxRecords) {
        const weakest = [...records]
          .sort((a, b) => a.weight - b.weight)
          .slice(0, records.length - options.maxRecords)
          .map((record) => record.id);
        const drop = new Set(weakest);
        records = records.filter((record) => !drop.has(record.id));
      }
      const removed = before - records.length;
      if (removed === 0) return 0;
      doc.records = records;
      await this.save(doc);
      return removed;
    });
  }

  async query(query: MemoryQuery): Promise<MemoryRecord[]> {
    const doc = await this.load();
    const tags = query.tags ?? [];
    let out = doc.records.filter((r) => r.status === 'active');
    if (query.kind !== undefined) out = out.filter((r) => r.kind === query.kind);
    if (tags.length > 0) out = out.filter((r) => tags.every((t) => r.tags.includes(t)));
    if (query.minWeight !== undefined) {
      const min = query.minWeight;
      out = out.filter((r) => r.weight >= min);
    }
    out = [...out].sort((a, b) => b.weight - a.weight);
    if (query.limit !== undefined) out = out.slice(0, query.limit);
    return out;
  }

  async get(id: string): Promise<MemoryRecord | null> {
    const doc = await this.load();
    return doc.records.find((r) => r.id === id) ?? null;
  }
}
