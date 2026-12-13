/**
 * QQ 桥看门狗的状态判定（纯函数，CLI 只负责探测、重启和落盘）。
 *
 * 背景：NapCat 进程还在、3001 端口也还在 listen，但 OneBot 握手一直失败，
 * 消息收不到也发不出去（2026-12-09 晚上就这样哑了 9 个多小时）。这里按
 * 「连续失败 + 冷却 + 次数上限」决定要不要重启容器。
 */

/** 连续失败多少次才重启：每 2 分钟跑一次，3 次 ≈ 6 分钟确认不是网络抖动。 */
export const FAILURES_BEFORE_RESTART = 3;
/** 两次重启之间至少隔多久。 */
export const RESTART_COOLDOWN_MS = 45 * 60_000;
/** 一天最多重启几次，防止无限重启掩盖真问题。 */
export const MAX_RESTARTS_PER_DAY = 2;
/** 重启两次都没救回来：多半是 QQ 会话失效，别再瞎重启，标记等人工。 */
export const STUCK_AFTER_FAILED_RESTARTS = 2;

export interface WatchdogState {
  failures: number;
  lastOkAt?: string;
  lastRestartAt?: string;
  restarts: string[];
  /** 重启后探针仍失败、累计的次数 */
  stuckRestarts?: number;
}

/** 本地日期键（按上海时区算「今天」，别用 UTC 跨日）。 */
export function localDayKey(iso: string, timeZone = 'Asia/Shanghai'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(iso));
}

export function emptyState(): WatchdogState {
  return { failures: 0, restarts: [] };
}

/** 是否该重启 NapCat：连续失败够多、距上次够久、今天没超上限。 */
export function shouldRestart(state: WatchdogState, now: number): boolean {
  if ((state.stuckRestarts ?? 0) >= STUCK_AFTER_FAILED_RESTARTS) return false;
  if (state.failures < FAILURES_BEFORE_RESTART) return false;
  if (state.lastRestartAt !== undefined && now - Date.parse(state.lastRestartAt) < RESTART_COOLDOWN_MS) {
    return false;
  }
  // 按本地日计数：之前用 UTC 日，跨零点会多出一天的重启额度
  const today = localDayKey(new Date(now).toISOString());
  const todayCount = state.restarts.filter((at) => localDayKey(at) === today).length;
  return todayCount < MAX_RESTARTS_PER_DAY;
}


/**
 * 校园网夜间会断网（默认 23:00–07:00）：这段时间 NapCat 连不上 QQ 是预期的，
 * 重启容器没有意义，还会把当天的重启次数用光。
 */
export function inSleepWindow(
  now: Date,
  start = '23:00',
  end = '07:00',
  timeZone = 'Asia/Shanghai',
): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  const nowMin = hour * 60 + minute;
  const [sh = '23', sm = '00'] = start.split(':');
  const [eh = '07', em = '00'] = end.split(':');
  const startMin = Number(sh) * 60 + Number(sm);
  const endMin = Number(eh) * 60 + Number(em);
  return startMin > endMin ? nowMin >= startMin || nowMin < endMin : nowMin >= startMin && nowMin < endMin;
}
