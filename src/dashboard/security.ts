import { readFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';

function bareHost(value: string): string {
  return value.toLowerCase().trim().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
}

function extraHosts(): string[] {
  return (process.env.TIDEPOOL_DASHBOARD_HOSTS ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
}

/** 允许的本机/私有网络主机名：localhost、本机名、Tailnet（*.ts.net / 100.x）、额外配置。 */
export function isAllowedHostName(name: string): boolean {
  const host = bareHost(name);
  if (host === '127.0.0.1' || host === 'localhost' || host === '::1') return true;
  if (host === hostname().toLowerCase()) return true;
  if (host.endsWith('.ts.net')) return true;
  if (/^100\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  // 私有局域网（热点/家用 WiFi）
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return extraHosts().includes(host);
}

/** Host 必须是本机/私有网络，挡 DNS rebinding。 */
export function isLocalHost(header: string | undefined): boolean {
  return header !== undefined && isAllowedHostName(header);
}

/** 浏览器是不是就在这台机器上（loopback Host）；tailnet/局域网访问不算。 */
export function isLoopbackHost(header: string | undefined): boolean {
  if (header === undefined) return false;
  const host = bareHost(header);
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

/**
 * Origin 给了就必须是本机/私有网络；没给（curl、ESP32、测试）放行。
 * 跨站浏览器 POST 一定带 Origin，会被挡；不带 Origin 的都是本机脚本/固件，
 * 它们已经受 Host 白名单和敏感接口的自定义头/token 保护。
 */
export function isLocalOrigin(header: string | undefined): boolean {
  if (header === undefined) return true;
  try {
    const url = new URL(header);
    return (url.protocol === 'http:' || url.protocol === 'https:') && isAllowedHostName(url.hostname);
  } catch {
    return false;
  }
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
