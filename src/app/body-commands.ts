/** 主人 `!body` 指令：只拼可读文本，不碰 Agent 内部状态。 */
import type { BodyClient, BodyState } from './body-client.js';
import { explainReason } from './decision-text.js';

export function formatBodyState(state: BodyState): string {
  if (!state.ok) return '身体连不上';
  const telemetry = state.telemetry;
  const parts = [`身体 ${state.backend ?? '?'} 在线`];
  if (telemetry !== undefined && telemetry !== null) {
    parts.push(`电量 ${Math.round(telemetry.batteryPct)}%`);
    parts.push(`位置 (${telemetry.pose.x.toFixed(2)}, ${telemetry.pose.y.toFixed(2)})`);
  }
  const obstacle = state.percept?.obstacles?.[0];
  if (obstacle !== undefined) parts.push(`前方 ${obstacle.distanceM}m`);
  if (state.governor !== undefined) parts.push(`本小时 ${state.governor.lastHour} 次`);
  return parts.join('，');
}

/** `!body` / `!body status` / `!body 停` / `!body why` / `!body 前进 30 厘米` */
export async function runBodyCommand(body: BodyClient, arg: string): Promise<string> {
  const sub = arg.trim();
  if (sub === '' || sub === 'status' || sub === '状态') {
    const state = await body.state();
    return state === undefined ? '身体连不上' : formatBodyState(state);
  }
  if (/^(stop|停|停住|别动)$/u.test(sub)) {
    const result = await body.stop();
    return result?.ok === true ? '停了。' : `没停住：${result?.why ?? '连不上'}`;
  }
  if (sub === 'why' || sub === '原因') {
    const state = await body.state();
    const lines = state?.log?.slice(-5).map((entry) =>
      `${entry.kind} ${entry.detail}${entry.why === undefined ? '' : ` (${explainReason(entry.why).label})`}`,
    ) ?? [];
    return lines.length > 0 ? lines.join('\n') : '还没有身体记录';
  }
  const result = await body.intent(sub, 'owner', true);
  if (result === undefined) return '身体连不上';
  return result.ok ? '好，动了。' : `没动：${result.why ?? '被拒绝'}`;
}
