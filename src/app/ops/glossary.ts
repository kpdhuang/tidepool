import type { OpsContext, OpsResult } from './context.js';

/** 「!黑话 词=意思」教一条；「!黑话 词」查；不带参数列前 10 条。 */
export async function teach(ctx: OpsContext, input: string): Promise<OpsResult> {
  const glossary = ctx.deps.glossary;
  if (glossary === undefined) return { ok: false, text: '黑话本没有配置。' };

  const text = input.trim();
  if (text.length === 0) {
    const terms = glossary.list();
    if (terms.length === 0) return { ok: true, text: '还没有教过黑话。用法：!黑话 嘎啦嘛 = 一个游戏' };
    return {
      ok: true,
      text: '群黑话（前 10 条）：\n' + terms.slice(0, 10).map((item) => `${item.term}=${item.meaning}`).join('\n'),
    };
  }

  const match = /^(.+?)\s*[=＝:：]\s*(.+)$/.exec(text);
  if (match !== null) {
    const saved = await glossary.add(match[1] ?? '', match[2] ?? '');
    return { ok: true, text: `记住了：${saved.term}=${saved.meaning}` };
  }

  const hits = glossary.lookup(text, 5);
  if (hits.length === 0) return { ok: true, text: `没查到「${text}」。教我：!黑话 ${text} = 意思` };
  return { ok: true, text: hits.map((item) => `${item.term}=${item.meaning}`).join('\n') };
}
