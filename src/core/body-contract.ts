/**
 * 身体契约：线上格式的唯一真源。
 *
 * 任何适配器（WebSocket / UART / ROS 桥）都只做两件事：
 *   把字节变成这里的对象，或者反过来。
 * 所以换板子 = 换适配器，解析和校验不用重写。
 */
import type { BodyAck, BodyCapability, BodyCommand, BodyEvent, BodyHello, BodyLimits } from '../ports/body.js';

export const BODY_CONTRACT_VERSION = 1;

type Wire = Record<string, unknown>;

const CAPABILITIES: readonly BodyCapability[] = ['move', 'look', 'speak', 'express', 'light', 'perceive'];

function asRecord(value: unknown): Wire | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  return value as Wire;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === 'string');
}

function parseLimits(value: unknown): BodyLimits | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  const maxSpeed = asNumber(record['maxSpeed']);
  const maxTurn = asNumber(record['maxTurn']);
  const maxDurationMs = asNumber(record['maxDurationMs']);
  const telemetryHz = asNumber(record['telemetryHz']);
  if (maxSpeed === undefined || maxTurn === undefined || maxDurationMs === undefined || telemetryHz === undefined) {
    return undefined;
  }
  return { maxSpeed, maxTurn, maxDurationMs, telemetryHz };
}

/** 身体连上后发的第一条消息。解析失败就让 connect() 抛错，别拿半个对象凑合。 */
export function parseHello(value: unknown): BodyHello | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  if (record['type'] !== 'hello') return undefined;
  if (record['v'] !== BODY_CONTRACT_VERSION) return undefined;

  const kind = asString(record['kind']);
  const id = asString(record['id']);
  const limits = parseLimits(record['limits']);
  const caps = asStringArray(record['caps']);
  if (kind === undefined || id === undefined || limits === undefined || caps === undefined) return undefined;

  return {
    v: 1,
    kind,
    id,
    caps: caps.filter((item): item is BodyCapability => (CAPABILITIES as readonly string[]).includes(item)),
    limits,
    sensors: asStringArray(record['sensors']) ?? [],
  };
}

export function parseAck(value: unknown): BodyAck | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  if (record['type'] !== 'ack') return undefined;
  const id = asString(record['id']);
  const ok = record['ok'];
  if (id === undefined || typeof ok !== 'boolean') return undefined;
  const why = asString(record['why']);
  return why === undefined ? { id, ok } : { id, ok, why };
}

export function parseEvent(value: unknown): BodyEvent | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  const type = record['type'];

  if (type === 'telemetry') {
    const batteryPct = asNumber(record['batteryPct']);
    const speed = asNumber(record['speed']);
    const pose = asRecord(record['pose']);
    if (batteryPct === undefined || speed === undefined || pose === undefined) return undefined;
    const x = asNumber(pose['x']);
    const y = asNumber(pose['y']);
    const yaw = asNumber(pose['yaw']);
    if (x === undefined || y === undefined || yaw === undefined) return undefined;
    const event: BodyEvent = { type: 'telemetry', batteryPct, speed, pose: { x, y, yaw } };
    const tempC = asNumber(record['tempC']);
    const tiltDeg = asNumber(record['tiltDeg']);
    if (tempC !== undefined) event.tempC = tempC;
    if (tiltDeg !== undefined) event.tiltDeg = tiltDeg;
    return event;
  }

  if (type === 'event') {
    const kind = asString(record['kind']);
    if (kind === undefined) return undefined;
    if (!['bump', 'pickup', 'fall', 'button', 'wake'].includes(kind)) return undefined;
    const detail = asString(record['detail']);
    return detail === undefined
      ? { type: 'event', kind: kind as 'bump' | 'pickup' | 'fall' | 'button' | 'wake' }
      : { type: 'event', kind: kind as 'bump' | 'pickup' | 'fall' | 'button' | 'wake', detail };
  }

  if (type === 'percept') {
    const raw = record['obstacles'];
    if (!Array.isArray(raw)) return undefined;
    const obstacles: Array<{ angle: number; distanceM: number }> = [];
    for (const item of raw) {
      const entry = asRecord(item);
      if (entry === undefined) continue;
      const angle = asNumber(entry['angle']);
      const distanceM = asNumber(entry['distanceM']);
      if (angle === undefined || distanceM === undefined) continue;
      obstacles.push({ angle, distanceM });
    }
    const faces = asNumber(record['faces']);
    return faces === undefined ? { type: 'percept', obstacles } : { type: 'percept', obstacles, faces };
  }

  if (type === 'fault') {
    const code = asString(record['code']);
    if (code === undefined) return undefined;
    const detail = asString(record['detail']);
    return detail === undefined ? { type: 'fault', code } : { type: 'fault', code, detail };
  }

  return undefined;
}

/** 命令序列化：统一带上 id，身体回 ack 时用它对应。 */
export function serializeCommand(id: string, command: BodyCommand): Wire {
  return { ...command, id };
}

/** 生成命令 id；同一个身体实例内单调递增。 */
export function nextCommandId(prefix: string, seq: number): string {
  return `${prefix}-${seq}`;
}
