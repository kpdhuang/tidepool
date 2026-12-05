import { rankMemories } from '../../memory/rank.js';
import type { MemoryRecord } from '../../core/types.js';
import type { OpsContext, OpsResult } from './context.js';

export async function memory(ctx: OpsContext, keyword: string): Promise<OpsResult> {
  if (keyword.length === 0) return { ok: false, text: '用法：!memory <关键词>' };
  if (ctx.deps.storage === undefined) return { ok: false, text: '记忆存储未配置' };

  let all;
  try {
    all = await ctx.deps.storage.query({ limit: 100_000, minWeight: 0 });
  } catch {
    return { ok: false, text: '读取记忆失败' };
  }
  const needle = keyword.toLowerCase();
  const matches = all.filter((record) => record.text.toLowerCase().includes(needle));
  if (matches.length === 0) return { ok: true, text: `没有找到包含「${keyword}」的记忆。` };

  const hits = rankMemories(matches, {
    query: keyword,
    limit: 5,
    now: ctx.deps.clock?.now() ?? new Date(),
  });
  const lines = hits.map(
    (record) => `- ${record.weight.toFixed(2)} [${record.updatedAt.slice(0, 10)}] ${record.text.slice(0, 80)}`,
  );
  return {
    ok: true,
    text: `记忆检索「${keyword}」（${matches.length} 条匹配）：\n${lines.join('\n')}`,
  };
}

export async function remember(ctx: OpsContext, text: string): Promise<OpsResult> {
  if (text.length < 2) return { ok: false, text: '用法：!remember <要记的内容>' };
  if (ctx.deps.storage === undefined) return { ok: false, text: '记忆存储未配置' };

  const now = (ctx.deps.clock?.now() ?? new Date()).toISOString();
  const record: MemoryRecord = {
    v: 1,
    id: `mem_manual_${Date.now()}`,
    text: text.slice(0, 500),
    kind: 'fact',
    tags: ['owner', 'manual'],
    weight: 0.8,
    source: 'tidepool:manual',
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await ctx.deps.storage.append(record);
  } catch {
    return { ok: false, text: '写入记忆失败' };
  }
  return { ok: true, text: `记下了：${text}` };
}

export async function forget(ctx: OpsContext, keyword: string): Promise<OpsResult> {
  if (keyword.length === 0) return { ok: false, text: '用法：!forget <关键词>' };
  if (ctx.deps.storage === undefined) return { ok: false, text: '记忆存储未配置' };

  let all;
  try {
    all = await ctx.deps.storage.query({ limit: 100_000, minWeight: 0 });
  } catch {
    return { ok: false, text: '读取记忆失败' };
  }
  const needle = keyword.toLowerCase();
  const matches = all
    .filter((record) => record.text.toLowerCase().includes(needle))
    .sort((a, b) => b.weight - a.weight);
  if (matches.length === 0) return { ok: true, text: `没有找到包含「${keyword}」的记忆。` };

  const target = matches[0]!;
  const now = (ctx.deps.clock?.now() ?? new Date()).toISOString();
  try {
    await ctx.deps.storage.append({ ...target, status: 'archived', updatedAt: now });
  } catch {
    return { ok: false, text: '归档失败' };
  }
  const more = matches.length - 1;
  return {
    ok: true,
    text: `已归档：${target.text.slice(0, 80)}${more > 0 ? `\n还有 ${more} 条匹配，可再执行一次。` : ''}`,
  };
}

export async function stats(ctx: OpsContext): Promise<OpsResult> {
  if (ctx.deps.storage === undefined) return { ok: false, text: '记忆存储未配置' };
  let all;
  try {
    all = await ctx.deps.storage.query({ limit: 100_000, minWeight: 0 });
  } catch {
    return { ok: false, text: '读取记忆失败' };
  }
  const counts = new Map<string, number>();
  let weightSum = 0;
  for (const record of all) {
    counts.set(record.kind, (counts.get(record.kind) ?? 0) + 1);
    weightSum += record.weight;
  }
  const kinds = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => `${kind} ${count}`)
    .join(' / ');
  const avg = all.length > 0 ? weightSum / all.length : 0;
  return {
    ok: true,
    text: `记忆统计：${all.length} 条\n- 分布：${kinds || '无'}\n- 平均权重：${avg.toFixed(3)}`,
  };
}

export async function quote(ctx: OpsContext): Promise<OpsResult> {
  if (ctx.deps.storage === undefined) return { ok: false, text: '记忆存储未配置' };
  let all;
  try {
    all = await ctx.deps.storage.query({ limit: 100_000, minWeight: 0.4 });
  } catch {
    return { ok: false, text: '读取记忆失败' };
  }
  if (all.length === 0) return { ok: true, text: '暂时没有值得回忆的事。' };
  const pick = all[Math.floor(Math.random() * all.length)]!;
  return { ok: true, text: `想起一件事：${pick.text.slice(0, 120)}` };
}

/** !私密 / !公开：给命中关键词的记忆加/去 private 标签（不跨群召回）。 */
export async function markPrivate(ctx: OpsContext, keyword: string, on: boolean): Promise<OpsResult> {
  if (keyword.length === 0) return { ok: false, text: `用法：${on ? '!私密' : '!公开'} <关键词>` };
  if (ctx.deps.storage === undefined) return { ok: false, text: '记忆存储未配置' };
  let all;
  try {
    all = await ctx.deps.storage.query({ limit: 100_000, minWeight: 0 });
  } catch {
    return { ok: false, text: '读取记忆失败' };
  }
  const needle = keyword.toLowerCase();
  const matches = all.filter((record) => record.text.toLowerCase().includes(needle));
  if (matches.length === 0) return { ok: true, text: `没有找到包含「${keyword}」的记忆。` };
  const now = (ctx.deps.clock?.now() ?? new Date()).toISOString();
  for (const record of matches) {
    const tags = new Set(record.tags);
    if (on) tags.add('private');
    else tags.delete('private');
    await ctx.deps.storage.append({ ...record, tags: [...tags], updatedAt: now });
  }
  return { ok: true, text: `已把 ${matches.length} 条记忆标为${on ? '私密（不跨群）' : '公开（可跨群）'}。` };
}
