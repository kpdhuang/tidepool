const DAY_MS = 86_400_000;
export const SCAN_INTERVAL_DAYS = 14;

/** 距上次扫描是否已满 N 天；没有记录时视为到期。 */
export function shouldScan(last: string | undefined, now: Date, days = SCAN_INTERVAL_DAYS): boolean {
  if (last === undefined || last.trim().length === 0) return true;
  const parsed = Date.parse(last);
  if (Number.isNaN(parsed)) return true;
  return now.getTime() - parsed >= days * DAY_MS;
}
