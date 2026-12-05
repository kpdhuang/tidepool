import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** 判断 pid 是不是还活着、而且确实是 tidepool（防止 pid 复用误判）。 */
async function looksLikeTidepool(pid: number): Promise<boolean> {
  try {
    const cmd = await readFile(`/proc/${pid}/cmdline`, 'utf8');
    return cmd.includes('main.js');
  } catch {
    return false;
  }
}

export interface LockOptions {
  pid?: number;
  /** 测试注入：判断某个 pid 是否仍然占着 */
  probe?: (pid: number) => Promise<boolean>;
}

export type LockResult =
  | { ok: true; release: () => Promise<void> }
  | { ok: false; pid: number };

/**
 * 单实例锁：两个实例同时连 NapCat，群里每条消息都会回两遍、花两遍钱。
 * 锁文件丢了/过期了都不影响启动，只有真的还有活着的实例才拒绝。
 */
export async function acquireInstanceLock(file: string, options: LockOptions = {}): Promise<LockResult> {
  const probe = options.probe ?? looksLikeTidepool;
  const self = options.pid ?? process.pid;
  const raw = await readFile(file, 'utf8').catch(() => undefined);
  const pid = raw === undefined ? Number.NaN : Number(raw.trim());
  if (Number.isInteger(pid) && pid > 0 && pid !== self && (await probe(pid))) {
    return { ok: false, pid };
  }
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, String(self), { encoding: 'utf8', mode: 0o600 });
  return {
    ok: true,
    release: async () => {
      const current = await readFile(file, 'utf8').catch(() => undefined);
      if (current !== undefined && Number(current.trim()) === self) {
        await unlink(file).catch(() => undefined);
      }
    },
  };
}
