import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const TOKEN_BYTES = 24;
const MIN_TOKEN_LENGTH = 16;

/**
 * 面板注入口的 token：`data/panel-token`，600 权限。
 * 没有或太短就重新生成；返回的就是下次请求要带的 `x-panel-token`。
 */
export async function loadPanelToken(root: string = process.cwd()): Promise<string> {
  const file = join(root, 'data', 'panel-token');
  try {
    const token = (await readFile(file, 'utf8')).trim();
    if (token.length >= MIN_TOKEN_LENGTH) return token;
  } catch {
    // 没有就生成
  }
  const token = randomBytes(TOKEN_BYTES).toString('hex');
  await mkdir(join(root, 'data'), { recursive: true });
  await writeFile(file, token, { encoding: 'utf8', mode: 0o600 });
  return token;
}
