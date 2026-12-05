import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const LOCAL_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;

/** Host 必须是本机，挡 DNS rebinding。 */
export function isLocalHost(header: string | undefined): boolean {
  return header !== undefined && LOCAL_HOST.test(header);
}

/** Origin 缺省可以（同源导航），给了就必须是本机。 */
export function isLocalOrigin(header: string | undefined): boolean {
  return header === undefined || LOCAL_ORIGIN.test(header);
}

const chatHits = new Map<string, number[]>();

/** 简单限流：每个进程每分钟最多 8 次面板发消息。 */
export function allowChat(root: string): boolean {
  const now = Date.now();
  const hits = (chatHits.get(root) ?? []).filter((at) => now - at < 60_000);
  if (hits.length >= 8) {
    chatHits.set(root, hits);
    return false;
  }
  hits.push(now);
  chatHits.set(root, hits);
  return true;
}

const panelTokenCache = new Map<string, { at: number; token?: string }>();

/** 读面板 token（缓存 30 秒）；没有就返回 undefined，绝不创建。 */
export async function panelToken(root: string): Promise<string | undefined> {
  const cached = panelTokenCache.get(root);
  if (cached !== undefined && Date.now() - cached.at < 30_000) return cached.token;
  try {
    const token = (await readFile(join(root, 'data', 'panel-token'), 'utf8')).trim();
    panelTokenCache.set(root, { at: Date.now(), token });
    return token;
  } catch {
    return undefined;
  }
}
