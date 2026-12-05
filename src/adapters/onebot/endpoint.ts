/** WS 目标：NapCat 开了 access_token 之后，所有客户端都必须带上。 */
export interface WsTarget {
  url: string;
  accessToken?: string;
}

/** 拼出带 access_token 的 WS 地址；主连接、CLI 发消息、健康探针共用这一份逻辑。 */
export function wsEndpoint(target: WsTarget): string {
  const token = target.accessToken;
  if (token === undefined || token.length === 0) return target.url;
  const separator = target.url.includes('?') ? '&' : '?';
  return `${target.url}${separator}access_token=${encodeURIComponent(token)}`;
}
