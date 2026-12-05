const TZ = 'Asia/Shanghai';
const OFFSET_HOURS = 8;

interface DateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

function shanghaiParts(now: Date): DateParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(now);
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    weekday: weekdays[get('weekday')] ?? 0,
  };
}

function instant(parts: DateParts): Date {
  return new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour - OFFSET_HOURS, parts.minute),
  );
}

function shiftDays(parts: DateParts, days: number): DateParts {
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: parts.hour,
    minute: parts.minute,
    weekday: parts.weekday,
  };
}

interface Clock {
  hour: number;
  minute: number;
  rest: string;
}

function parseClock(input: string): Clock | null {
  const match = /^(凌晨|早上|上午|中午|下午|晚上)?\s*(\d{1,2})(?:[:：](\d{1,2})|点(\d{1,2})?)?\s*(.*)$/.exec(
    input.trim(),
  );
  if (match === null) return null;
  const period = match[1] ?? '';
  let hour = Number(match[2]);
  const minute = Number(match[3] ?? match[4] ?? 0);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (minute < 0 || minute > 59) return null;
  if (period === '下午' || period === '晚上') {
    if (hour < 12) hour += 12;
  } else if (period === '中午' && hour < 11) {
    hour += 12;
  }
  if (hour < 0 || hour > 23) return null;
  return { hour, minute, rest: (match[5] ?? '').trim() };
}

function make(parts: DateParts, clock: Clock, text: string): ParsedReminder | null {
  if (text.trim().length === 0) return null;
  return {
    at: instant({ ...parts, hour: clock.hour, minute: clock.minute }),
    text: text.trim(),
  };
}

export interface ParsedReminder {
  at: Date;
  text: string;
}

/** 解析 `明天 9:00 交电费`、`10m 喝水`、`周五 18:00 拿快递` 等。 */
export function parseReminder(input: string, now = new Date()): ParsedReminder | null {
  const raw = input.trim().replace(/：/g, ':');
  if (raw.length === 0) return null;
  const current = shanghaiParts(now);

  const relative = /^(\d+)\s*(分钟|分|m|min|小时|h|天|d)\s+(.+)$/i.exec(raw);
  if (relative !== null) {
    const amount = Number(relative[1] ?? '0');
    const unit = (relative[2] ?? '').toLowerCase();
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const ms =
      unit === '分钟' || unit === '分' || unit === 'm' || unit === 'min'
        ? amount * 60_000
        : unit === '小时' || unit === 'h'
          ? amount * 3_600_000
          : amount * 86_400_000;
    return { at: new Date(now.getTime() + ms), text: (relative[3] ?? '').trim() };
  }

  const absolute = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T]?(.+)$/.exec(raw);
  if (absolute !== null) {
    const clock = parseClock(absolute[4] ?? '');
    if (clock === null) return null;
    const parts: DateParts = {
      year: Number(absolute[1]),
      month: Number(absolute[2]),
      day: Number(absolute[3]),
      hour: clock.hour,
      minute: clock.minute,
      weekday: 0,
    };
    return make(parts, clock, clock.rest);
  }

  const dayWord = /^(今天|明天|后天)\s*(.+)$/.exec(raw);
  if (dayWord !== null) {
    const clock = parseClock(dayWord[2] ?? '');
    if (clock === null) return null;
    const dayLabel = dayWord[1] ?? '今天';
    const days = dayLabel === '今天' ? 0 : dayLabel === '明天' ? 1 : 2;
    return make(shiftDays(current, days), clock, clock.rest);
  }

  const weekday = /^(?:周|星期)([一二三四五六日天])\s*(.+)$/.exec(raw);
  if (weekday !== null) {
    const clock = parseClock(weekday[2] ?? '');
    if (clock === null) return null;
    const map: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
    const target = map[weekday[1] ?? ''] ?? 0;
    let ahead = (target - current.weekday + 7) % 7;
    const candidate = make(shiftDays(current, ahead), clock, clock.rest);
    if (candidate === null) return null;
    if (ahead === 0 && candidate.at.getTime() <= now.getTime()) {
      ahead = 7;
      return make(shiftDays(current, ahead), clock, clock.rest);
    }
    return candidate;
  }

  const clock = parseClock(raw);
  if (clock === null) return null;
  let candidate = make(current, clock, clock.rest);
  if (candidate === null) return null;
  if (candidate.at.getTime() <= now.getTime()) {
    candidate = make(shiftDays(current, 1), clock, clock.rest);
  }
  return candidate;
}

export function formatReminderAt(at: Date): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: TZ,
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}
