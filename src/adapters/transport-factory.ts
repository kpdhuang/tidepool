/** 按配置拼通道：OneBot 永远在，其余平台都是可选项。 */
import { MultiplexTransport } from './transport-multiplex.js';
import { OneBotTransport } from './onebot/transport.js';
import { TelegramTransport } from './transport-telegram.js';
import type { TransportPort } from '../ports/transport.js';

export interface TelegramChannelConfig {
  enabled: boolean;
  token: string;
  allowedChats?: string[];
}

export interface ChannelsConfig {
  telegram?: TelegramChannelConfig;
}

export function buildTransports(options: {
  onebot: { url: string; accessToken?: string };
  channels?: ChannelsConfig;
  log?: (line: string) => void;
}): TransportPort {
  const transports: TransportPort[] = [new OneBotTransport(options.onebot)];

  const telegram = options.channels?.telegram;
  if (telegram?.enabled === true && telegram.token.length > 0) {
    options.log?.('experimental Telegram 通道（未在真实环境验证）');
    transports.push(
      new TelegramTransport({
        token: telegram.token,
        ...(telegram.allowedChats !== undefined ? { allowedChats: telegram.allowedChats } : {}),
        ...(options.log !== undefined ? { log: options.log } : {}),
      }),
    );
  }

  return transports.length === 1 ? (transports[0] as TransportPort) : new MultiplexTransport(transports);
}
