import { dayKey } from '../../core/time.js';
import type { AgentEvent } from '../event-store.js';
import { explainActivity, explainReason } from '../decision-text.js';
import type { OpsContext, OpsResult } from './context.js';

const TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Shanghai',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
});

function line(event: AgentEvent): string {
  const at = TIME.format(new Date(event.at));
  const action = event.type === 'turn' ? '回' : '沉默';
  const reason = explainReason(event.reason);
  const parts = [at, action, reason.label];
  const when = explainActivity(event.activity);
  if (when.length > 0) parts.push(when);
  if (event.tier !== undefined) parts.push(event.tier);
  if ((event.costCny ?? 0) > 0) parts.push(`¥${(event.costCny ?? 0).toFixed(5)}`);
  return parts.join(' · ');
}

/** `!why [N]`：把「为什么说 / 为什么不说」摊开，连今天的沉默理由分布一起看。 */
export async function why(ctx: OpsContext, args: string[]): Promise<OpsResult> {
  const path = ctx.deps.eventsPath;
  if (path === undefined) return { ok: false, text: '事件日志没配置。' };

  const asked = Number(args[0] ?? 8);
  const limit = Math.min(20, Math.max(1, Number.isFinite(asked) ? Math.floor(asked) : 8));

  const events = await ctx.readEvents(path);
  const decided = events
    .filter((event) => event.type === 'turn' || event.type === 'ignore')
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (decided.length === 0) return { ok: true, text: '还没有判断记录。' };

  const lines = decided.slice(0, limit).map((event) => `- ${line(event)}`);
  const recent = decided.slice(0, limit).map((event) => explainReason(event.reason).why).find((w) => w.length > 0);

  const now = ctx.deps.clock?.now() ?? new Date();
  const today = decided.filter((event) => dayKey(new Date(event.at)) === dayKey(now));
  const replied = today.filter((event) => event.type === 'turn').length;
  const silent = today.filter((event) => event.type === 'ignore').length;

  const silentReasons = new Map<string, number>();
  for (const event of today) {
    if (event.type !== 'ignore') continue;
    const label = explainReason(event.reason).label;
    silentReasons.set(label, (silentReasons.get(label) ?? 0) + 1);
  }
  const top = [...silentReasons.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([label, count]) => `${label} ${count}`)
    .join('、');

  const summary = today.length === 0
    ? '今天还没有判断。'
    : `今天：回 ${replied} 次 / 沉默 ${silent} 次${top.length > 0 ? `\n沉默原因：${top}` : ''}`;

  return {
    ok: true,
    text: [`她最近的判断：`, ...lines, '', summary, recent !== undefined ? `（最近一条：${recent}）` : '']
      .filter((part) => part.length > 0)
      .join('\n'),
  };
}
