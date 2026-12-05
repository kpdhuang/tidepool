import type { BodyCommand } from '../ports/body.js';

const WALK_SPEED = 0.15; // m/s，仅用于把「走 0.3 米」折算成持续时间
const TURN_RATE_DEG = 35; // 度/秒

function numberFrom(text: string): number | null {
  const match = text.match(/([0-9]+(?:\.[0-9]+)?)/u);
  if (match === null) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** 把一句中文变成 BodyCommand；null 表示没听懂。 */
export function parseBodyCommand(raw: string): BodyCommand | null {
  const text = raw.trim();
  if (text.length === 0) return null;

  if (/(停|别动|刹车|站住|急停|stop)/iu.test(text)) {
    return { type: 'stop', reason: text };
  }
  if (/(抬头|看|look)/iu.test(text)) {
    const pitch = numberFrom(text) ?? 10;
    return { type: 'look', pitch, reason: text };
  }
  if (/(前进|往前|向前|前走|走|forward)/iu.test(text)) {
    const distance = numberFrom(text) ?? 0.3;
    const meters = distance > 3 ? distance / 100 : distance;
    return {
      type: 'move',
      v: WALK_SPEED,
      w: 0,
      durationMs: Math.min(5_000, Math.round((meters / WALK_SPEED) * 1_000)),
      reason: text,
    };
  }
  if (/(后退|退后|往后|倒车|back)/iu.test(text)) {
    const distance = numberFrom(text) ?? 0.3;
    const meters = distance > 3 ? distance / 100 : distance;
    return {
      type: 'move',
      v: -WALK_SPEED,
      w: 0,
      durationMs: Math.min(5_000, Math.round((meters / WALK_SPEED) * 1_000)),
      reason: text,
    };
  }
  if (/(左转|向左|left)/iu.test(text)) {
    const deg = numberFrom(text) ?? 90;
    return { type: 'move', v: 0, w: -0.6, durationMs: Math.round((deg / TURN_RATE_DEG) * 1_000), reason: text };
  }
  if (/(右转|向右|right)/iu.test(text)) {
    const deg = numberFrom(text) ?? 90;
    return { type: 'move', v: 0, w: 0.6, durationMs: Math.round((deg / TURN_RATE_DEG) * 1_000), reason: text };
  }
  return null;
}
