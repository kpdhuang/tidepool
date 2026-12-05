import { bootstrapFromEnv } from '../app/bootstrap.js';
import { BingSearch } from '../adapters/web-search.js';
import { loadProfile } from '../interest/profile.js';
import type { MemoryRecord } from '../core/types.js';

/**
 * 定时联网摄入：按兴趣词搜几条公开信息，写成总记忆里的 fact。
 * 不调用模型，零 token；同标题/摘要会去重。
 */
const MAX_QUERIES = 3;
const HITS_PER_QUERY = 3;

const { clock, storage } = await bootstrapFromEnv();
const profile = await loadProfile();
const nowIso = clock.now().toISOString();
const search = new BingSearch();

const queries = [
  ...profile.likes.slice(0, MAX_QUERIES - 1).map((like) => `${like} 最新`),
  '科技 新闻',
].slice(0, MAX_QUERIES);

const existing = await storage.query({ limit: 3000 });
const seen = new Set(existing.map((record) => record.text.replace(/\s+/g, '').slice(0, 50)));

let added = 0;
let seq = 0;
for (const query of queries) {
  let hits;
  try {
    hits = await search.search(query);
  } catch (error) {
    console.error(`[web-ingest] 搜索失败 ${query}:`, error);
    continue;
  }
  for (const hit of hits.slice(0, HITS_PER_QUERY)) {
    const text = `【${query}】${hit.title}：${hit.snippet}`.replace(/\s+/g, ' ').slice(0, 240);
    const key = text.replace(/\s+/g, '').slice(0, 50);
    if (seen.has(key)) continue;
    seen.add(key);
    seq += 1;
    const record: MemoryRecord = {
      v: 1,
      id: `web_${Date.now().toString(36)}_${seq}`,
      text,
      kind: 'fact',
      tags: ['web', 'ingest', `q:${query.slice(0, 20)}`],
      weight: 0.5,
      source: 'web-ingest',
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await storage.append(record);
    added += 1;
  }
}

console.log(`[web-ingest] ${nowIso} queries=${queries.length} added=${added}`);
