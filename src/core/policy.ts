import type { Capability, Message } from './types.js';

export interface PolicyConfig {
  ownerIds: readonly string[];
  /** 能用 ! 指令；私聊可正常聊天（L2），群里仍只回指令 */
  adminIds?: readonly string[];
}

export function isOwner(message: Message, config: PolicyConfig): boolean {
  return config.ownerIds.includes(message.senderId);
}

export function isAdmin(message: Message, config: PolicyConfig): boolean {
  return (config.adminIds ?? []).includes(message.senderId);
}

/** 能下指令的人：主人或管理员。 */
export function isOperator(message: Message, config: PolicyConfig): boolean {
  return isOwner(message, config) || isAdmin(message, config);
}

/**
 * 能力分级是安全边界的一部分，不是提示词的一部分。
 * 陌生人永远 L0；主人在私聊/群聊都能拿 L2，! 指令拿 L3。
 * 群白名单与“只有主人能用指令”由 Agent/Policy 再兜一层。
 */
export function resolveCapability(message: Message, config: PolicyConfig): Capability {
  const trimmed = message.text.trimStart();
  const isCommand = trimmed.startsWith('!') || trimmed.startsWith('！');
  if (isOwner(message, config)) return isCommand ? 'L3' : 'L2';
  // 管理员：私聊可以正常聊（L2），群里仍只回指令
  if (isAdmin(message, config)) {
    if (isCommand) return 'L3';
    return message.chatType === 'private' ? 'L2' : 'L0';
  }
  return 'L0';
}
