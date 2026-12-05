import { mkdir, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * 跨进程的文件锁：用 mkdir 的原子性抢锁，配合超时与陈旧锁清理。
 * 只用于「读-改-写」同一份 JSON 的低频操作，不追求高并发性能。
 */
export async function withFileLock<T>(
  target: string,
  task: () => Promise<T>,
  options: { timeoutMs?: number; staleMs?: number } = {},
): Promise<T> {
  const lock = `${target}.lock`;
  const timeoutMs = options.timeoutMs ?? 3_000;
  const staleMs = options.staleMs ?? 10_000;
  const started = Date.now();
  await mkdir(dirname(target), { recursive: true });

  for (;;) {
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        const info = await stat(lock);
        if (Date.now() - info.mtimeMs > staleMs) {
          await rm(lock, { recursive: true, force: true });
          continue;
        }
      } catch {
        // 锁刚被释放，重试
      }
      if (Date.now() - started > timeoutMs) throw new Error(`文件锁超时: ${target}`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }

  try {
    return await task();
  } finally {
    await rm(lock, { recursive: true, force: true }).catch(() => undefined);
  }
}
