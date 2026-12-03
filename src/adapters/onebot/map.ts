import type { ChatType, ImageRef, Message, OutgoingMessage, VoiceRef } from '../../core/types.js';

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function asId(value: unknown): string | undefined {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return undefined;
}

const CQ_AT = /\[CQ:at,qq=([^,\]]+)[^\]]*\]/g;
const CQ_IMAGE = /\[CQ:image,([^\]]*)\]/g;

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function parseCqImageParams(params: string): ImageRef {
  const fields: Record<string, string> = {};
  for (const part of params.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    fields[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return {
    url: fields['url'],
    file: fields['file'],
    fileId: fields['file_id'] ?? fields['file'],
    summary: fields['summary'],
  };
}

/** 解析字符串消息里的 [CQ:at,qq=...]，同时把 CQ 码从正文里去掉。 */
export function parseCqAt(text: string): { text: string; mentions: string[] } {
  const mentions: string[] = [];
  const cleaned = text
    .replace(CQ_AT, (_match, qq: string) => {
      if (qq !== 'all') mentions.push(qq);
      return '';
    })
    .trim();
  return { text: cleaned, mentions };
}

function parseContent(content: unknown): { text: string; mentions: string[]; images: ImageRef[]; voices: VoiceRef[] } {
  if (typeof content === 'string') {
    const images: ImageRef[] = [];
    const withoutImages = content.replace(CQ_IMAGE, (_match, params: string) => {
      const image = parseCqImageParams(params);
      if (image.url !== undefined || image.file !== undefined || image.fileId !== undefined) {
        images.push(image);
      }
      return '';
    });
    return { ...parseCqAt(withoutImages), images, voices: [] };
  }
  if (!Array.isArray(content)) return { text: '', mentions: [], images: [], voices: [] };

  let text = '';
  const mentions: string[] = [];
  const images: ImageRef[] = [];
  const voices: VoiceRef[] = [];
  for (const raw of content) {
    const segment = asRecord(raw);
    if (segment === undefined) continue;
    const data = asRecord(segment['data']);
    if (segment['type'] === 'text') {
      text += String(data?.['text'] ?? '');
    } else if (segment['type'] === 'at') {
      const qq = asId(data?.['qq']);
      if (qq !== undefined && qq !== 'all') mentions.push(qq);
    } else if (segment['type'] === 'image') {
      const image: ImageRef = {
        url: asString(data?.['url']),
        file: asString(data?.['file']),
        fileId: asString(data?.['file_id']) ?? asString(data?.['file']),
        summary: asString(data?.['summary']),
        subType: asString(data?.['sub_type']),
      };
      if (image.url !== undefined || image.file !== undefined || image.fileId !== undefined) {
        images.push(image);
      }
    } else if (segment['type'] === 'record') {
      const voice: VoiceRef = {
        url: asString(data?.['url']),
        file: asString(data?.['file']),
        fileId: asString(data?.['file_id']) ?? asString(data?.['file']),
      };
      if (voice.url !== undefined || voice.file !== undefined || voice.fileId !== undefined) {
        voices.push(voice);
      }
    }
  }
  return { text: text.trim(), mentions, images, voices };
}

export interface OneBotMappingOptions {
  now?: () => Date;
}

/**
 * OneBot v11 消息事件 → 通道无关的 Message。
 * 只认 post_type=message 且 message_type 合法的私聊/群聊，其余返回 null。
 */
export function fromOneBotEvent(event: unknown, options: OneBotMappingOptions = {}): Message | null {
  const record = asRecord(event);
  if (record === undefined) return null;
  if (record['post_type'] !== 'message') return null;

  const messageType = record['message_type'];
  if (messageType !== 'private' && messageType !== 'group') return null;
  const chatType = messageType as ChatType;

  const senderId = asId(record['user_id']);
  if (senderId === undefined) return null;

  const groupId = asId(record['group_id']);
  const chatId = chatType === 'group' ? groupId : senderId;
  if (chatId === undefined) return null;

  const content = parseContent(record['message']);
  const time = record['time'];
  const at =
    typeof time === 'number' && Number.isFinite(time)
      ? new Date(time * 1000)
      : (options.now ?? (() => new Date()))();

  const messageId = asId(record['message_id']) ?? `${chatType}_${senderId}_${at.getTime()}`;

  const sender = asRecord(record['sender']);
  const senderName = asString(sender?.['card']) ?? asString(sender?.['nickname']);

  return {
    v: 1,
    id: messageId,
    channel: 'qq',
    chatType,
    chatId,
    senderId,
    ...(senderName !== undefined ? { senderName } : {}),
    text: content.text,
    mentions: content.mentions,
    ...(content.images.length > 0 ? { images: content.images } : {}),
    ...(content.voices.length > 0 ? { voices: content.voices } : {}),
    at: at.toISOString(),
  };
}

/** 待发送消息 → OneBot v11 动作（WS 上发 JSON）。 */
export function toOneBotAction(message: OutgoingMessage): {
  action: string;
  params: Record<string, unknown>;
} {
  const segments: Array<Record<string, unknown>> = [];
  if (message.text.trim().length > 0) segments.push({ type: 'text', data: { text: message.text } });
  for (const image of message.images ?? []) {
    const file = image.url ?? image.file ?? image.fileId;
    if (file !== undefined && file.length > 0) segments.push({ type: 'image', data: { file } });
  }
  const content = segments.length > 0 ? segments : message.text;

  if (message.chatType === 'group') {
    return {
      action: 'send_group_msg',
      params: { group_id: message.chatId, message: content },
    };
  }
  return {
    action: 'send_private_msg',
    params: { user_id: message.chatId, message: content },
  };
}
