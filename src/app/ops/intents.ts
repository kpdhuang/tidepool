import { IntentStore } from '../intents.js';
import type { OpsContext, OpsResult } from './context.js';

/** `!intents`：看她自己记下的「以后要做的事」。 */
export async function intents(ctx: OpsContext, args: string[]): Promise<OpsResult> {
  const store = new IntentStore(ctx.deps.intentsPath ?? 'data/intents.jsonl');

  if (args[0] === 'del' && args[1] !== undefined) {
    await store.mark(args[1], 'expired');
    return { ok: true, text: `已删掉 ${args[1]}` };
  }

  const all = await store.load();
  const pending = all.filter((item) => item.status === 'pending');
  if (pending.length === 0) return { ok: true, text: '没有记着的事。' };

  const lines = pending.slice(0, 10).map((item) => {
    const due = new Date(item.dueAt).toLocaleString('zh-CN', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    return `- ${item.id} · ${due} · ${item.text}`;
  });
  return { ok: true, text: [`她记着 ${pending.length} 件事：`, ...lines, '删除：!intents del <id>'].join('\n') };
}
