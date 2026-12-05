import { dayKey } from '../../core/time.js';
import type { OpsContext, OpsResult } from './context.js';

const SOURCE_LABEL: Record<string, string> = {
  silence: '想你了',
  memory: '想起一件事',
  unfinished: '追一句没答的话',
  interest: '分享点东西',
  health: '机器提醒',
  intent: '记着的事',
};

/** `!drive`：看她的主动性——今天主动了几次、为什么、还剩多少额度。 */
export async function drive(ctx: OpsContext): Promise<OpsResult> {
  const path = ctx.deps.eventsPath;
  if (path === undefined) return { ok: false, text: '事件日志没配置。' };

  const events = await ctx.readEvents(path);
  const now = ctx.deps.clock?.now() ?? new Date();
  const today = dayKey(now);
  const todayEvents = events.filter((event) => dayKey(new Date(event.at)) === today);
  const initiated = todayEvents
    .filter((event) => event.type === 'proactive' && (event.reason ?? '').startsWith('initiative:'))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const initiative = ctx.deps.initiative;
  const config = initiative ?? {
    enabled: true,
    dailyMax: 4,
    minGapMinutes: 120,
    silenceHours: 3,
    budgetSharePercent: 30,
  };

  const head = `主动性：${config.enabled ? '开' : '关'} · 每天最多 ${config.dailyMax} 次 · 间隔 ${config.minGapMinutes} 分钟 · 静默 ${config.silenceHours} 小时 · 预算占比 ${config.budgetSharePercent}%`;
  const count = `今天主动 ${initiated.length} / ${config.dailyMax} 次`;
  const lines = initiated.slice(0, 5).map((event) => {
    const source = (event.reason ?? '').replace('initiative:', '');
    const label = SOURCE_LABEL[source] ?? source;
    const at = new Date(event.at).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
    return `- ${at} ${label} · ¥${(event.costCny ?? 0).toFixed(5)}`;
  });

  return {
    ok: true,
    text: [head, count, ...(lines.length > 0 ? ['最近：', ...lines] : ['最近还没主动过'])].join('\n'),
  };
}
