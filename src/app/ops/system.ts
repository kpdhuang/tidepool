import { dayKey } from '../../core/time.js';
import { aggregateEvents } from '../../reports/aggregate.js';
import { OPS_SERVICES, type OpsContext, type OpsResult } from './context.js';

const DEFAULT_IFACE = 'wlp1s0';
const DEFAULT_PROBE = 'http://connect.rom.miui.com/generate_204';

async function servicesBlock(ctx: OpsContext, title: string): Promise<OpsResult> {
  const lines = [title];
  for (const service of OPS_SERVICES) {
    const state = await ctx.run('systemctl', ['is-active', service]);
    lines.push(`- ${service}: ${state || 'unknown'}`);
  }
  const napcat = await ctx.run('sudo', ['-n', 'docker', 'ps', '--filter', 'name=napcat', '--format', '{{.Status}}']);
  lines.push(`- napcat: ${napcat || 'not running'}`);
  return { ok: true, text: lines.join('\n') };
}

export async function status(ctx: OpsContext): Promise<OpsResult> {
  return servicesBlock(ctx, '服务状态：');
}

export async function diag(ctx: OpsContext): Promise<OpsResult> {
  const base = await servicesBlock(ctx, '诊断：');
  const sockets = await ctx.run('ss', ['-tn']);
  const conns = sockets.split('\n').filter((line) => line.includes(':3001')).length;
  return { ok: true, text: `${base.text}\n- OneBot 3001 连接：${conns}` };
}

export async function net(ctx: OpsContext): Promise<OpsResult> {
  const iface = ctx.deps.netIface ?? DEFAULT_IFACE;
  const probeUrl = ctx.deps.netProbeUrl ?? DEFAULT_PROBE;
  const status = await ctx.run('sudo', ['-n', 'wpa_cli', '-i', iface, 'status']);
  const ssid = /^ssid=(.*)$/m.exec(status)?.[1]?.trim() ?? '';
  const ipFromStatus = /^ip_address=(.*)$/m.exec(status)?.[1]?.trim() ?? '';
  const ipFromAddr = await ctx.run('ip', ['-4', '-br', 'addr', 'show', iface]);
  const ip = ipFromStatus || ipFromAddr.split(/\s+/)[2] || '';
  const code = await ctx.run('curl', ['-sS', '-m', '6', '-o', '/dev/null', '-w', '%{http_code}', probeUrl]);

  const lines = [
    `SSID：${ssid || '未连接'}`,
    `IP：${ip || '无'}`,
    `外网：${code === '204' ? '通（204）' : `不通（${code || 'fail'}）`}`,
  ];
  // 不写死具体网络名：任何非空 SSID 都报门户状态，换学校/换热点都不用改代码
  if (ssid !== '' && code !== '204') {
    lines.push('门户：连接但未放行');
  }
  return { ok: true, text: lines.join('\n') };
}

export async function restart(ctx: OpsContext, service: string | undefined): Promise<OpsResult> {
  if (!ctx.isAllowed(service)) {
    return { ok: false, text: `不可重启的服务。允许：${OPS_SERVICES.join(', ')}` };
  }
  const out = await ctx.run('sudo', ['-n', 'systemctl', 'restart', service]);
  return { ok: true, text: `已重启 ${service}${out ? `\n${out}` : ''}` };
}

export async function logs(
  ctx: OpsContext,
  service: string | undefined,
  count: string | undefined,
): Promise<OpsResult> {
  if (!ctx.isAllowed(service)) {
    return { ok: false, text: `不可查看的服务。允许：${OPS_SERVICES.join(', ')}` };
  }
  const lines = Math.min(50, Math.max(1, Number(count ?? 10) || 10));
  const out = await ctx.run('sudo', ['-n', 'journalctl', '-u', service, '-n', String(lines), '--no-pager']);
  const redacted = out.replace(
    /((?:access_token|token|api[_-]?key|key|password|secret|authorization)\s*[=:]\s*)([^\s,;]+)/gi,
    '$1[redacted]',
  );
  return { ok: true, text: redacted.slice(0, 3000) || `（${service} 暂无日志）` };
}

export async function report(ctx: OpsContext, args: string[]): Promise<OpsResult> {
  const now = ctx.deps.clock?.now() ?? new Date();
  let days = 1;
  const raw = args[0];
  if (raw !== undefined) {
    const parsed = Number(raw.endsWith('d') ? raw.slice(0, -1) : raw);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 30) days = Math.floor(parsed);
  }
  const today = dayKey(now);
  const cutoff = now.getTime() - days * 86_400_000;
  const events = ctx.deps.eventsPath ? await ctx.readEvents(ctx.deps.eventsPath) : [];
  const windowEvents =
    days === 1
      ? events.filter((event) => dayKey(new Date(event.at)) === today)
      : events.filter((event) => Date.parse(event.at) >= cutoff);
  const aggregated = aggregateEvents(windowEvents);

  let memoryCount = 0;
  if (ctx.deps.storage !== undefined) {
    try {
      const all = await ctx.deps.storage.query({ limit: 100_000, minWeight: 0 });
      memoryCount = all.length;
    } catch {
      memoryCount = 0;
    }
  }

  const label = days === 1 ? '今日' : `近 ${days} 天`;
  const budget = ctx.deps.dailyCostCny !== undefined ? ` / ¥${ctx.deps.dailyCostCny.toFixed(2)}` : '';
  const lines = [
    `${label}报告（${today}）：`,
    `- 轮次：${aggregated.summary.turns}`,
    `- 成本：¥${aggregated.summary.costCny.toFixed(6)}${budget}`,
    `- token：${aggregated.summary.promptTokens}+${aggregated.summary.completionTokens}`,
    `- 能力：L2 ${aggregated.summary.byCapability.L2} / L3 ${aggregated.summary.byCapability.L3}`,
    `- 沉默：${aggregated.ignoredCount}`,
    `- 主动搭话：${aggregated.proactiveCount}`,
    `- 记忆：${memoryCount} 条`,
  ];
  return { ok: true, text: lines.join('\n') };
}
