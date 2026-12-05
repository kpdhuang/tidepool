import { execFile, spawn } from 'node:child_process';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SWAY_RUNTIME_DIR = '/run/user/1000';
const PRIME_WAV = 'assets/prime-200ms.wav';

/** 播放前把屏幕点亮（Sway DPMS）；成功返回 true。 */
export async function wakeSwayDisplay(): Promise<boolean> {
  try {
    const socket = (await readdir(SWAY_RUNTIME_DIR)).find(
      (name) => name.startsWith('sway-ipc.') && name.endsWith('.sock'),
    );
    if (socket === undefined) return false;
    await execFileAsync('swaymsg', ['-s', join(SWAY_RUNTIME_DIR, socket), 'output', '*', 'dpms', 'on'], {
      timeout: 2000,
      env: { ...process.env, XDG_RUNTIME_DIR: SWAY_RUNTIME_DIR },
    });
    return true;
  } catch {
    // 没有 Sway 或没权限就算了，不阻塞播放
    return false;
  }
}

/** HDMI 冷启动会吞开头，先放一段静音把链路叫醒；成功返回 true。 */
export async function primeAudioDevice(device: string): Promise<boolean> {
  try {
    await execFileAsync('aplay', ['-q', '-D', device, PRIME_WAV], { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

/** 真实跑一个子进程（默认实现）；测试可以注入 `options.run` 绕过。 */
export function spawnRun(file: string, args: string[], input?: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(file, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      env: { ...process.env, OMP_NUM_THREADS: process.env.OMP_NUM_THREADS ?? '4' },
    });
    child.stdin?.end(input ?? '');
    let stderr = '';
    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(0, 300) || `${file} exited ${code}`));
    });
  });
}
