const DEFAULT_ZONE = 'Asia/Shanghai';

/**
 * Intl.DateTimeFormat 构造很贵（每次都建 ICU 对象）。
 * 批量算日期/小时的时候必须复用，否则 1000 条事件能烧掉上百毫秒。
 */
const dayFormatters = new Map<string, Intl.DateTimeFormat>();
const hourFormatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dayFormatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormatters.set(timeZone, formatter);
  }
  return formatter;
}

function hourFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = hourFormatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hourCycle: 'h23',
    });
    hourFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** 指定时区的 YYYY-MM-DD，默认北京时间。 */
export function dayKey(date: Date, timeZone = DEFAULT_ZONE): string {
  const parts = dayFormatter(timeZone).formatToParts(date);
  let year = '00';
  let month = '00';
  let day = '00';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  return `${year}-${month}-${day}`;
}

/** 指定时区的小时（0-23），默认北京时间。 */
export function hourInZone(date: Date, timeZone = DEFAULT_ZONE): number {
  return Number(hourFormatter(timeZone).format(date));
}
