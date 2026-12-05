import { ReminderStore } from '../../reminders/store.js';
import { formatReminderAt, parseReminder } from '../../reminders/parse.js';
import type { OpsContext, OpsResult } from './context.js';

function store(ctx: OpsContext): ReminderStore {
  return new ReminderStore(ctx.deps.remindersPath ?? 'data/reminders.json');
}

export async function remind(ctx: OpsContext, input: string): Promise<OpsResult> {
  const parsed = parseReminder(input);
  if (parsed === null) {
    return {
      ok: false,
      text: '用法：!remind 明天 9:00 交电费 / !remind 10m 喝水 / !remind 周五 18:00 拿快递',
    };
  }
  await store(ctx).add(parsed.text, parsed.at);
  return { ok: true, text: `好，${formatReminderAt(parsed.at)} 提醒你：${parsed.text}` };
}

export async function reminders(ctx: OpsContext): Promise<OpsResult> {
  const list = await store(ctx).list();
  if (list.length === 0) return { ok: true, text: '没有待提醒的事。' };
  const lines = list.map(
    (reminder) => `- ${formatReminderAt(new Date(reminder.at))} ${reminder.text}（${reminder.id}）`,
  );
  return { ok: true, text: `待提醒：\n${lines.join('\n')}` };
}

export async function unremind(ctx: OpsContext, id: string | undefined): Promise<OpsResult> {
  if (id === undefined || id.length === 0) return { ok: false, text: '用法：!unremind <id>' };
  const ok = await store(ctx).remove(id);
  return ok ? { ok: true, text: `取消了 ${id}。` } : { ok: false, text: `没有找到 ${id}。` };
}
