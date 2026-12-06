import { join } from 'node:path';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { LocalChat } from '../composition/local-chat.js';

let runtimePromise: Promise<Awaited<ReturnType<typeof bootstrapFromEnv>>> | undefined;
let chatPromise: Promise<LocalChat> | undefined;

/** 仪表盘本地试聊：不过 QQ，和 CLI 共用同一套上下文/记忆规则。 */
export async function localChat(
  root: string,
  text: string,
): Promise<{ reply: string; costCny: number }> {
  const runtime = await (runtimePromise ??= bootstrapFromEnv(join(root, 'config', 'tidepool.json')));
  const chat = await (chatPromise ??= Promise.resolve(new LocalChat(runtime)));
  const result = await chat.chat(text);
  return { reply: result.reply, costCny: result.costCny };
}
