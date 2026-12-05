import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const LIMIT = 20_000;

function clip(text: string): string {
  return text.length > LIMIT ? `${text.slice(0, LIMIT)}\n…（已截断）` : text;
}

/**
 * 仪表盘里的网页终端：只在 127.0.0.1 + 自定义请求头下可用。
 * 25 秒超时、20KB 输出上限，够排查问题就行。
 */
export async function runCommand(
  root: string,
  cmd: string,
): Promise<{ ok: boolean; stdout: string; stderr: string; ms: number }> {
  const started = Date.now();
  try {
    const { stdout, stderr } = await execFileAsync('bash', ['-lc', cmd], {
      cwd: root,
      timeout: 25_000,
      maxBuffer: 200_000,
      env: {
        PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
        HOME: process.env.HOME ?? '',
        LANG: 'C.UTF-8',
      },
    });
    return { ok: true, stdout: clip(stdout), stderr: clip(stderr), ms: Date.now() - started };
  } catch (error) {
    const err = error as { stdout?: string; stderr?: string; message?: string; code?: number | string };
    return {
      ok: false,
      stdout: clip(err.stdout ?? ''),
      stderr: clip(err.stderr ?? err.message ?? '执行失败'),
      ms: Date.now() - started,
    };
  }
}
