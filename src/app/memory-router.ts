import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { MemoryRecord } from '../core/types.js';
import type { MemoryQuery, StoragePort } from '../ports/storage.js';

export interface MemoryRouterOptions {
  /** 总记忆：所有人共享，私聊也写这里 */
  global: StoragePort;
  /** 每个群一个文件：data/memory/groups/<chatId>.json */
  groupDir: string;
  /** 由组合根注入的存储工厂（app 不直接 new 适配器） */
  openStore: (file: string) => StoragePort;
}

function safeName(chatId: string): string {
  return chatId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'unknown';
}

/**
 * 分层记忆：总记忆 + 每个群自己的文件。
 * - 读：总记忆 ∪ 当前群（群里聊到的事只在群里可见）
 * - 写：群消息进群文件；其中 fact/preference 再抬一份进总记忆，做到「各群互通、总记忆共享」
 */
export class MemoryRouter {
  private readonly groups = new Map<string, StoragePort>();
  private groupIds: { at: number; ids: string[] } = { at: 0, ids: [] };

  constructor(private readonly options: MemoryRouterOptions) {}

  private storeFor(chatId: string): StoragePort {
    const cached = this.groups.get(chatId);
    if (cached !== undefined) return cached;
    const store = this.options.openStore(join(this.options.groupDir, `${safeName(chatId)}.json`));
    this.groups.set(chatId, store);
    return store;
  }

  private async refreshGroups(): Promise<string[]> {
    const now = Date.now();
    if (now - this.groupIds.at < 30_000) return this.groupIds.ids;
    try {
      const files = await readdir(this.options.groupDir);
      this.groupIds = {
        at: now,
        ids: files.filter((file) => file.endsWith('.json')).map((file) => file.replace(/\.json$/, '')),
      };
    } catch {
      this.groupIds = { at: now, ids: [] };
    }
    return this.groupIds.ids;
  }

  async query(
    chatId: string,
    query: MemoryQuery,
    options: { allowPrivate?: boolean } = {},
  ): Promise<MemoryRecord[]> {
    // 各群互通：总记忆 + 当前群 + 其它所有群的记录一起参与召回；
    // 标了 private 的记忆只在本群/主人私聊可见，不跨群。
    const allowPrivate = options.allowPrivate === true;
    const others = (await this.refreshGroups()).filter((id) => id !== chatId && id !== safeName(chatId));
    const stores = [this.options.global, this.storeFor(chatId), ...others.map((id) => this.storeFor(id))];
    const lists = await Promise.all(stores.map((store, index) => store.query(query).then((rows) =>
      rows.filter((record) => {
        if (index === 1) return true; // 当前群自己的记录
        if (allowPrivate) return true;
        return !record.tags.includes('private');
      }),
    )));
    const seen = new Set<string>();
    const merged: MemoryRecord[] = [];
    for (const record of lists.flat()) {
      // 提升到总记忆的副本 id 是 shared_ 前缀，和群里的原记录去重
      const key = record.id.startsWith('shared_') ? record.id.slice('shared_'.length) : record.id;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(record);
    }
    merged.sort((a, b) => b.weight - a.weight);
    const limit = Math.max((query.limit ?? 30) * 2, 40);
    return merged.slice(0, limit);
  }

  async append(chatId: string, record: MemoryRecord): Promise<void> {
    await this.storeFor(chatId).append(record);
    if (record.kind !== 'fact' && record.kind !== 'preference') return;
    // 抬进总记忆：别的群也能看到「她学到的事实/偏好」
    const shared: MemoryRecord = {
      ...record,
      id: `shared_${record.id}`,
      tags: [...record.tags.filter((tag) => !tag.startsWith('chat:')), 'shared', `from:${chatId}`],
      source: 'tidepool:promoted',
    };
    await this.options.global.append(shared);
  }

  /** 直接写总记忆（私聊、!remember、联网摄入都用这个）。 */
  async appendGlobal(record: MemoryRecord): Promise<void> {
    await this.options.global.append(record);
  }
}
