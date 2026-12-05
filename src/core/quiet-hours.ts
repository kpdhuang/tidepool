/** 静默时段判断：跨午夜安全，固定理解传入时区。 */
export interface QuietHours {
  from: string;
  to: string;
}

function minutesOf(hhmm: string): number {
  const [hour, minute] = hhmm.split(':').map(Number);
  return (hour ?? 0) * 60 + (minute ?? 0);
}

export function inQuietHours(nowMs: number, quiet: QuietHours, timeZone = 'Asia/Shanghai'): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(nowMs));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  const current = hour * 60 + minute;
  const from = minutesOf(quiet.from);
  const to = minutesOf(quiet.to);
  if (from === to) return false;
  return from < to ? current >= from && current < to : current >= from || current < to;
}
