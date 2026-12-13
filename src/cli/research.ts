import { readFile, writeFile } from 'node:fs/promises';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { BingSearch } from '../adapters/web-search.js';
import { fetchReadable } from '../adapters/web-fetch.js';
import { loadProfile } from '../interest/profile.js';
import { isSimilarFact, parseQueries, parseResearchFacts } from '../app/research.js';
import { sendPrivate } from './qq-send.js';
import type { MemoryRecord } from '../core/types.js';

/**
 * 自主查资料：从最近的聊天和兴趣里挑话题 → 联网搜 → 抓一页正文 → 模型提炼成
 * 一两条具体事实写进长期记忆；白天最多顺手给主人发一条「刚看到…」。
 * 不推送也行：写进记忆后，聊天时自然会带出来。
 */
const dryRun = process.argv.includes('--dry-run');
const pushEnabled = process.env.TIDEPOOL_RESEARCH_PUSH !== '0';

const { config, clock, models, storage } = await bootstrapFromEnv();
const owner = config.ownerIds[0];
const now = clock.now();
const nowIso = now.toISOString();
const today = nowIso.slice(0, 10);

interface ResearchState {
  day?: string;
  pushedToday?: number;
  rotation?: number;
  lastRunAt?: string;
  lastQueries?: string[];
}

const statePath = 'data/research-state.json';
let state: ResearchState = {};
try {
  state = JSON.parse(await readFile(statePath, 'utf8')) as ResearchState;
} catch {
  state = {};
}
if (state.day !== today) {
  state.day = today;
  state.pushedToday = 0;
}

const hours = Number(
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', hour12: false }).format(now),
);

/** 从最近的私聊里让模型挑两个「值得查一下」的话题。 */
async function queriesFromChat(): Promise<string[]> {
  if (owner === undefined) return [];
  try {
    const lines = JSON.parse(await readFile(`data/recent/${owner}.json`, 'utf8')) as Array<{
      text?: string;
      self?: boolean;
    }>;
    const recent = lines
      .filter((line) => line.self !== true)
      .slice(-30)
      .map((line) => line.text ?? '')
      .join('\n')
      .slice(0, 1_500);
    if (recent.length < 20) return [];
    const result = await models.resolve('fast').complete({
      messages: [
        {
          role: 'system',
          content:
            '你看的是主人最近的聊天。挑 1-2 个他可能想深入了解、值得上网查的话题（具体名词，不要寒暄）。只输出 JSON：{"queries":["…"]}；没有就输出 {"queries":[]}。',
        },
        { role: 'user', content: recent },
      ],
      budgetTokens: 120,
      capability: 'L2',
    });
    return parseQueries(result.text, 2);
  } catch {
    return [];
  }
}

/** 网页/搜索片段 → 1 条具体事实；失败返回 undefined。 */
async function summarize(query: string, source: string): Promise<string | undefined> {
  try {
    const result = await models.resolve('fast').complete({
      messages: [
        {
          role: 'system',
          content: [
            '把下面的材料提炼成 1 条具体、可验证的事实，不超过 50 字，一行一条，只输出内容本身。',
            '不要写「XX是XX网站/频道」这类页面介绍，不要广告、导航、版权声明；没有具体信息就输出空。',
          ].join('\n'),
        },
        { role: 'user', content: `话题：${query}\n材料：${source.slice(0, 4_000)}` },
      ],
      budgetTokens: 160,
      capability: 'L2',
    });
    return parseResearchFacts(result.text, 1)[0];
  } catch {
    return undefined;
  }
}

const profile = await loadProfile();
let queries = dryRun ? ['科技 新闻'] : await queriesFromChat();
const rotation = state.rotation ?? 0;
let fill = 0;
while (queries.length < 2 && profile.likes.length > 0 && fill < profile.likes.length) {
  const like = profile.likes[(rotation + fill) % profile.likes.length] ?? '';
  fill += 1;
  if (like.length === 0) continue;
  queries.push(`${like} 最新`);
}
queries = queries.slice(0, 2);

const existing = await storage.query({ limit: 3_000, minWeight: 0 });
const seen = new Set(existing.map((record) => record.text.replace(/\s+/g, '').slice(0, 40)));
const recentTexts = existing.filter((record) => record.source === 'research').slice(-20).map((record) => record.text);
const search = new BingSearch();

let added = 0;
let firstFact: { text: string; url?: string } | undefined;
for (const [index, query] of queries.entries()) {
  const hits = await search.search(query, 4).catch(() => []);
  const hit = hits[0];
  if (hit === undefined) {
    console.log(`[research] ${query}: 没有搜索结果`);
    continue;
  }
  const page = await fetchReadable(hit.url, { timeoutMs: 8_000, maxChars: 5_000 });
  const material = page ?? `${hit.title}。${hit.snippet}`;
  const fact = await summarize(query, material);
  if (fact === undefined) {
    console.log(`[research] ${query}: 没提炼出事实`);
    continue;
  }
  const key = fact.replace(/\s+/g, '').slice(0, 40);
  if (seen.has(key) || recentTexts.some((previous) => isSimilarFact(previous, fact))) {
    console.log(`[research] ${query}: 已存在/和刚查到的重复，跳过`);
    continue;
  }
  seen.add(key);
  recentTexts.push(fact);
  const record: MemoryRecord = {
    v: 1,
    id: `res_${Date.now().toString(36)}_${index}`,
    text: fact,
    kind: 'fact',
    tags: ['web', 'research', `topic:${query.slice(0, 20)}`],
    weight: 0.55,
    source: 'research',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  if (!dryRun) await storage.append(record);
  added += 1;
  firstFact ??= { text: fact, url: hit.url };
  console.log(`[research] ${query} -> ${fact}`);
}

// 白天最多顺手发一条，别变成推送机器
const canPush =
  pushEnabled && !dryRun && owner !== undefined && hours >= 12 && (state.pushedToday ?? 0) < 1 && firstFact !== undefined;
if (canPush && firstFact !== undefined) {
  const text = `刚看到：${firstFact.text}${firstFact.url !== undefined ? `\n${firstFact.url}` : ''}`;
  const code = await sendPrivate(config.transport, owner, text.slice(0, 200));
  if (code === 0) {
    state.pushedToday = (state.pushedToday ?? 0) + 1;
    console.log('[research] 已发给主人一条');
  }
}

// 网上查到的事实只留最近 60 条，别让新闻把长期记忆挤满
if (!dryRun) {
  const all = await storage.query({ limit: 5_000, minWeight: 0 });
  const research = all
    .filter((record) => record.source === 'research' && record.status === 'active')
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const excess = research.length - 60;
  for (const old of research.slice(0, Math.max(0, excess))) {
    await storage.append({ ...old, status: 'archived', updatedAt: nowIso });
  }
}

state.rotation = (rotation + Math.max(1, fill)) % Math.max(1, profile.likes.length);
state.lastRunAt = nowIso;
state.lastQueries = queries;
if (!dryRun) {
  await writeFile(statePath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
}
console.log(`[research] queries=${queries.length} added=${added} pushed=${canPush ? 1 : 0}`);
