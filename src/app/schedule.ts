/** 时段表：把「几点该像什么样」变成纯函数，方便单测。 */

export type PeriodLength = 'very_short' | 'short' | 'normal' | 'long';
export type PeriodTier = 'fast' | 'strong';

export interface SchedulePeriod {
  name: string;
  from: string;
  to: string;
  tier: PeriodTier;
  length: PeriodLength;
  /** 这个时段收到的复杂问题先攒着 */
  defer?: boolean;
}

export interface ScheduleConfig {
  timezone: string;
  online: string;
  offline: string;
  /** 周末整天当晚间模式 */
  weekend?: 'evening' | 'same';
  periods: SchedulePeriod[];
  defer: {
    enabled: boolean;
    until: string;
    maxPerBatch: number;
    staleMinutes: number;
    /** 是否连主人私聊的问题也攒着（默认 false：主人随时能问） */
    applyToOwner?: boolean;
  };
  /** 开机/重连后先潜水多少分钟再在群里说话 */
  wakeQuietMinutes?: number;
  /** 每天随机几段「人不在」的空档 */
  microOffline?: {
    enabled: boolean;
    windowsPerDay: number;
    minMinutes: number;
    maxMinutes: number;
  };
}

export const DEFAULT_SCHEDULE: ScheduleConfig = {
  timezone: 'Asia/Shanghai',
  online: '07:30',
  offline: '23:30',
  weekend: 'evening',
  periods: [
    { name: 'morning', from: '07:30', to: '09:30', tier: 'fast', length: 'short' },
    { name: 'work_am', from: '09:30', to: '12:00', tier: 'fast', length: 'very_short', defer: true },
    { name: 'lunch', from: '12:00', to: '13:30', tier: 'strong', length: 'normal' },
    { name: 'gap', from: '13:30', to: '14:00', tier: 'fast', length: 'short' },
    { name: 'work_pm', from: '14:00', to: '17:30', tier: 'fast', length: 'very_short', defer: true },
    { name: 'commute', from: '17:30', to: '19:30', tier: 'fast', length: 'short' },
    { name: 'evening', from: '19:30', to: '22:30', tier: 'strong', length: 'normal' },
    { name: 'wind_down', from: '22:30', to: '23:30', tier: 'fast', length: 'very_short' },
  ],
  defer: { enabled: true, until: '17:30', maxPerBatch: 3, staleMinutes: 720, applyToOwner: false },
  microOffline: { enabled: true, windowsPerDay: 2, minMinutes: 20, maxMinutes: 50 },
  wakeQuietMinutes: 40,
};

export function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((part) => Number(part));
  return (h ?? 0) * 60 + (m ?? 0);
}

const FORMATTERS = new Map<string, Intl.DateTimeFormat>();
function hhmmFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = FORMATTERS.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    });
    FORMATTERS.set(timeZone, formatter);
  }
  return formatter;
}

export interface PeriodInfo {
  name: string;
  tier: PeriodTier;
  length: PeriodLength;
  defer: boolean;
}

/** 返回当前时段；不在线返回 null。 */
export function periodAt(date: Date, config: ScheduleConfig = DEFAULT_SCHEDULE): PeriodInfo | null {
  const parts = hhmmFormatter(config.timezone).formatToParts(date);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  const weekday = get('weekday');

  const online = parseMinutes(config.online);
  const offline = parseMinutes(config.offline);
  const inOffline = online < offline
    ? minutes < online || minutes >= offline
    : minutes < online && minutes >= offline;
  if (inOffline) return null;

  // 周末整天走晚间模式
  if (config.weekend === 'evening' && (weekday === 'Sat' || weekday === 'Sun')) {
    const evening = config.periods.find((period) => period.name === 'evening') ?? config.periods.at(-1);
    if (evening !== undefined) {
      return { name: evening.name, tier: evening.tier, length: evening.length, defer: false };
    }
  }

  for (const period of config.periods) {
    const from = parseMinutes(period.from);
    const to = parseMinutes(period.to);
    if (from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to) {
      return { name: period.name, tier: period.tier, length: period.length, defer: period.defer === true };
    }
  }
  return { name: 'default', tier: 'fast', length: 'short', defer: false };
}

/** 每档回复的 token 上限。 */
export function budgetForLength(length: PeriodLength): number {
  switch (length) {
    case 'very_short':
      return 120;
    case 'short':
      return 200;
    case 'long':
      return 800;
    case 'normal':
    default:
      return 400;
  }
}

/** 上班时段遇到「需要动脑」的问题：先攒着，下班回。 */
export function isComplexText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length >= 60) return true;
  return /(为什么|怎么|如何|原理|帮我|代码|报错|分析|对比|设计|评价|实现|优化|解释|区别|推荐)/u.test(trimmed);
}

/** 现在是否过了 defer 的处理时间（默认 17:30）。 */
export function pastDeferTime(date: Date, config: ScheduleConfig = DEFAULT_SCHEDULE): boolean {
  const parts = hhmmFormatter(config.timezone).formatToParts(date);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return Number(get('hour')) * 60 + Number(get('minute')) >= parseMinutes(config.defer.until);
}


/** 稳定的伪随机：同一天总是同样的空档，重启不乱 */
function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function dayStamp(date: Date, timeZone: string): string {
  const parts = hhmmFormatter(timeZone).formatToParts(date);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** 白天随机 2 段「人不在」（20-50 分钟），群里这时候不回。 */
export function isMicroOffline(date: Date, config: ScheduleConfig = DEFAULT_SCHEDULE): boolean {
  const off = config.microOffline;
  if (off === undefined || !off.enabled) return false;
  const stamp = dayStamp(date, config.timezone);
  let seed = 0;
  for (const char of stamp) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const random = seeded(seed || 1);

  const parts = hhmmFormatter(config.timezone).formatToParts(date);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  const minutes = Number(get('hour')) * 60 + Number(get('minute'));

  for (let i = 0; i < off.windowsPerDay; i += 1) {
    const start = 9 * 60 + Math.floor(random() * 12 * 60);
    const length = off.minMinutes + Math.floor(random() * (off.maxMinutes - off.minMinutes + 1));
    if (minutes >= start && minutes < start + length) return true;
  }
  return false;
}
