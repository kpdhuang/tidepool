import type { MemoryKind, MemoryRecord } from '../core/types.js';

export interface MemoryQuery {
  kind?: MemoryKind;
  tags?: readonly string[];
  limit?: number;
  minWeight?: number;
}

export interface MemoryPruneOptions {
  /** 最多留多少条 */
  maxRecords: number;
  /** 低于这个权重的 active 记录先丢掉 */
  minWeight?: number;
}

/**
 * 存储端口。JSON / SQLite 都实现它。
 * 数据契约见 contracts/memory-record.schema.json。
 */
export interface StoragePort {
  readonly name: string;
  append(record: MemoryRecord): Promise<void>;
  query(query: MemoryQuery): Promise<MemoryRecord[]>;
  get(id: string): Promise<MemoryRecord | null>;
  /** 可选：裁剪过期/低权记忆；没实现的适配器就当没这回事 */
  prune?(options: MemoryPruneOptions): Promise<number>;
}
