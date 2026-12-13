import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { loadConfig } from '../config.js';
import { loadDotEnv } from '../app/dotenv.js';
import { probeOneBot } from '../adapters/onebot/probe.js';
import {
  emptyState,
  inSleepWindow,
  shouldRestart,
  STUCK_AFTER_FAILED_RESTARTS,
  type WatchdogState,
} from '../app/qq-watchdog.js';

const STUCK_MARKER = 'data/qq-bridge-stuck';

const execFileAsync = promisify(execFile);

const LOCK = 'data/qq-watchdog.lock';

async function acquireLock(): Promise<void> {
  // 简单地防并发：timer 到点时上一次还没跑完（重启 NapCat 要等 20 秒）就跳过
  await mkdir('data', { recursive: true });
  await mkdir(LOCK).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'EEXIST') throw new Error('already-running');
    throw error;
  });
}

async function releaseLock(): Promise<void> {
  await rm(LOCK, { recursive: true, force: true }).catch(() => undefined);
}

async function networkOnline(): Promise<boolean> {
  try {
    const route = await execFileAsync('ip', ['route', 'show', 'default']);
    const iface = /dev (\S+)/.exec(route.stdout)?.[1];
    if (iface === undefined) return false;
    const status = await execFileAsync('networkctl', ['status', iface, '--no-pager']);
    return /Online state:\s*online/.test(status.stdout);
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  try {
    await acquireLock();
  } catch {
    console.log('[qq-watchdog] 上一次还没跑完，跳过');
    return;
  }
  try {
    loadDotEnv();
    const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');
    const statePath = 'data/qq-watchdog.json';
    let state: WatchdogState = emptyState();
    try {
      state = { ...emptyState(), ...(JSON.parse(await readFile(statePath, 'utf8')) as WatchdogState) };
    } catch {
      // 第一次跑或文件坏了
    }

    // 校园网夜间断网：这时候 NapCat 连不上是预期的，别重启、也别消耗重启次数
    if (inSleepWindow(new Date(), process.env.SLEEP_START ?? '23:00', process.env.SLEEP_END ?? '07:00')) {
      console.log('[qq-watchdog] 夜间断网窗口（23:00–07:00），跳过');
      return;
    }
    if (!(await networkOnline())) {
      console.log('[qq-watchdog] 网络离线，跳过（不重启 NapCat）');
      return;
    }

    const ok = await probeOneBot({ url: config.transport.url, accessToken: config.transport.accessToken }, 4_000);
    if (ok) {
      if (state.failures > 0) console.log(`[qq-watchdog] 桥恢复（之前连续失败 ${state.failures} 次）`);
      state = { ...state, failures: 0, stuckRestarts: 0, lastOkAt: new Date().toISOString() };
      await writeFile(statePath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
      await rm(STUCK_MARKER, { force: true }).catch(() => undefined);
      return;
    }

    state.failures += 1;
    const now = Date.now();
    console.error(`[qq-watchdog] OneBot 握手失败（连续 ${state.failures} 次）`);

    if (dryRun) {
      console.log(`[qq-watchdog] dry-run：${shouldRestart(state, now) ? '会重启 NapCat' : '还不到重启条件'}`);
      return;
    }
    if (shouldRestart(state, now)) {
      state.lastRestartAt = new Date(now).toISOString();
      state.restarts = [...state.restarts.filter((at) => now - Date.parse(at) < 3 * 24 * 3_600_000), state.lastRestartAt];
      console.error('[qq-watchdog] 重启 NapCat 容器');
      try {
        await execFileAsync('docker', ['restart', 'napcat'], { timeout: 90_000 });
      } catch (error) {
        console.error('[qq-watchdog] docker restart 失败:', error instanceof Error ? error.message : String(error));
      }
      await new Promise((resolve) => setTimeout(resolve, 20_000));
      const recovered = await probeOneBot(
        { url: config.transport.url, accessToken: config.transport.accessToken },
        6_000,
      );
      console.error(`[qq-watchdog] 重启后探针：${recovered ? '已恢复' : '仍未恢复'}`);
      if (recovered) {
        state.failures = 0;
        state.stuckRestarts = 0;
        await rm(STUCK_MARKER, { force: true }).catch(() => undefined);
      } else {
        state.stuckRestarts = (state.stuckRestarts ?? 0) + 1;
        if (state.stuckRestarts >= STUCK_AFTER_FAILED_RESTARTS) {
          console.error('[qq-watchdog] 重启多次仍连不上，标记需要人工（多半是 QQ 会话失效）');
          await writeFile(
            STUCK_MARKER,
            JSON.stringify({ at: new Date().toISOString(), note: 'NapCat 重启多次仍未恢复，可能需要重新扫码登录' }, null, 2),
            { encoding: 'utf8', mode: 0o600 },
          );
        }
      }
    }
    await writeFile(statePath, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  } finally {
    await releaseLock();
  }
}

await main();
