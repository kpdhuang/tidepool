import type { MemoryKind, MemoryRecord } from '../core/types.js';
import { assertMemoryRecord } from '../core/validate.js';

export interface MapSurfCoreOptions {
  /** 来源前缀，默认 surfcore */
  sourcePrefix?: string;
  /** 缺失时间时的兜底；测试里注入固定值 */
  now?: Date;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function asNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asDate(value: unknown, fallback: Date): string {
  const s = asString(value);
  if (s !== undefined) {
    const t = Date.parse(s);
    if (!Number.isNaN(t)) return new Date(t).toISOString();
  }
  return fallback.toISOString();
}

/**
 * SurfCore 的 kind 是它自己的枚举；我们只保留五类语义。
 * 未知值一律落到 episode，并保留原始 kind 到 tag 里以便追溯。
 */
const KIND_MAP: Readonly<Record<string, MemoryKind>> = {
  firstmeet: 'fact',
  'first-meet': 'fact',
  fact: 'fact',
  preference: 'preference',
  skill: 'skill',
  meme: 'meme',
  slang: 'meme',
};

export function mapSurfCoreKind(kind: string): MemoryKind {
  return KIND_MAP[kind.toLowerCase()] ?? 'episode';
}

/** 单条映射：SurfCore 记忆 → MemoryRecord v1。任何字段缺失都显式兜底，非法则抛错。 */
export function mapSurfCoreRecord(raw: unknown, options: MapSurfCoreOptions = {}): MemoryRecord {
  const r = asRecord(raw);
  if (r === undefined) throw new Error('surfcore 记录必须是对象');

  const id = asString(r['id']);
  if (id === undefined) throw new Error('surfcore 记录缺少 id');

  const text = asString(r['text']) ?? asString(r['title']);
  if (text === undefined) throw new Error(`surfcore 记录 ${id} 缺少 text/title`);

  const kindRaw = asString(r['kind']) ?? 'episode';
  const importance = Math.min(100, Math.max(0, asNumber(r['importance'], 50)));
  const now = options.now ?? new Date();
  const createdAt = asDate(r['createdAt'], now);
  const updatedAt = asDate(r['lastSeenAt'], new Date(createdAt));

  const platform = asString(r['platform']) ?? 'qq';
  const source = asString(r['source']) ?? 'unknown';
  const prefix = options.sourcePrefix ?? 'surfcore';
  const groupId = asString(r['groupId']);

  const tags = new Set<string>(asStringArray(r['tags']));
  tags.add(`platform:${platform}`);
  tags.add(`kind:${kindRaw.toLowerCase()}`);
  if (groupId !== undefined) tags.add(`group:${groupId}`);

  const record: MemoryRecord = {
    v: 1,
    id,
    text,
    kind: mapSurfCoreKind(kindRaw),
    tags: [...tags],
    weight: Number((importance / 100).toFixed(2)),
    source: `${prefix}:${platform}:${source}`,
    status: 'active',
    createdAt,
    updatedAt,
  };
  assertMemoryRecord(record);
  return record;
}

/** 整卡映射：校验 records 数组、拒绝重复 id。 */
export function mapSurfCoreCard(card: unknown, options: MapSurfCoreOptions = {}): MemoryRecord[] {
  const c = asRecord(card);
  if (c === undefined) throw new Error('surfcore 记忆卡必须是对象');
  const records = c['records'];
  if (!Array.isArray(records)) throw new Error('surfcore 记忆卡缺少 records 数组');

  const out: MemoryRecord[] = [];
  const seen = new Set<string>();
  for (const raw of records) {
    const record = mapSurfCoreRecord(raw, options);
    if (seen.has(record.id)) throw new Error(`重复的记忆 id: ${record.id}`);
    seen.add(record.id);
    out.push(record);
  }
  return out;
}
