import { appendFile, chmod, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { OpsContext, OpsResult } from './context.js';

export async function search(ctx: OpsContext, query: string): Promise<OpsResult> {
  if (query.length === 0) return { ok: false, text: '用法：!search <关键词>' };
  const impl = ctx.searchImpl;
  if (impl === undefined) return { ok: false, text: '搜索没启用：配置里没有注入搜索实现。' };
  const hits = await impl.search(query);
  if (hits.length === 0) {
    return { ok: true, text: `没搜到「${query}」，可能被限流，换个说法再试。` };
  }
  const lines = [`🔎 ${query}`];
  hits.slice(0, 3).forEach((hit, index) => {
    lines.push(`${index + 1}. ${hit.title}`);
    lines.push(hit.url);
    if (hit.snippet.length > 0) lines.push(`   ${hit.snippet.slice(0, 160)}`);
  });
  return { ok: true, text: lines.join('\n') };
}

export async function bili(ctx: OpsContext, keyword: string): Promise<OpsResult> {
  if (keyword.length === 0) return { ok: false, text: '用法：!bili <关键词>' };
  if (ctx.deps.bilibiliBridge === undefined) {
    return { ok: false, text: 'BiliBridge 搜索未配置。' };
  }
  const items = await ctx.deps.bilibiliBridge.search(keyword, 5);
  if (items.length === 0) return { ok: true, text: `没搜到「${keyword}」。` };
  const lines = items.map(
    (item, index) =>
      `${index + 1}. ${item.title}${item.author !== undefined ? ` — ${item.author}` : ''}${item.play !== undefined ? ` · ${item.play} 播放` : ''}\n${item.url}`,
  );
  return { ok: true, text: `B站搜索「${keyword}」：\n${lines.join('\n')}` };
}

export async function dev(ctx: OpsContext, text: string): Promise<OpsResult> {
  if (text.length === 0) return { ok: false, text: '用法：!dev <要转给开发的话>' };
  const path = ctx.deps.inboxPath ?? 'data/dev-inbox.jsonl';
  try {
    await mkdir(dirname(path), { recursive: true });
    const entry = {
      id: `dev_${Date.now()}`,
      at: new Date().toISOString(),
      text: text.slice(0, 2000),
      status: 'pending',
    };
    await appendFile(path, `${JSON.stringify(entry)}\n`, 'utf8');
    await chmod(path, 0o600).catch(() => undefined);
  } catch {
    return { ok: false, text: '信箱写入失败。' };
  }
  return { ok: true, text: '收到，我转给开发。' };
}
