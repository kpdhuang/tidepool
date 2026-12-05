import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { humanizeReply } from '../app/reply-style.js';
import { collectWebContext } from '../app/web-context.js';
import { BingSearch } from '../adapters/web-search.js';
import type { Message } from '../core/types.js';
import type { RecentLine } from '../ports/context.js';

let runtimePromise: Promise<Awaited<ReturnType<typeof bootstrapFromEnv>>> | undefined;

/** 仪表盘本地试聊：不过 QQ，和 CLI 共用 data/local-chat.json。 */
export async function localChat(
  root: string,
  text: string,
): Promise<{ reply: string; costCny: number }> {
  const runtime = await (runtimePromise ??= bootstrapFromEnv(join(root, 'config', 'tidepool.json')));
  const file = join(root, 'data', 'local-chat.json');
  let lines: RecentLine[] = [];
  try {
    lines = JSON.parse(await readFile(file, 'utf8')) as RecentLine[];
  } catch {
    lines = [];
  }
  const memories = await runtime.storage.query({ limit: 8 });
  const now = new Date();
  const message: Message = {
    v: 1,
    id: `local_${now.getTime()}`,
    channel: 'qq',
    chatType: 'private',
    chatId: 'local',
    senderId: 'local-owner',
    text,
    mentions: [],
    at: now.toISOString(),
  };
  const webResults = await collectWebContext(text, new BingSearch());
  const messages = runtime.context.build({
    message,
    capability: 'L2',
    memories,
    transcript: lines.slice(-40),
    now,
    senderRole: 'owner',
    ...(webResults !== undefined ? { webResults } : {}),
  });
  const result = await runtime.models.resolve('strong').complete({ messages, budgetTokens: 400, capability: 'L2' });
  const reply = humanizeReply(result.text).trim();
  if (reply.length > 0) {
    lines = [...lines, { at: now.getTime(), who: '主人', text }, { at: now.getTime() + 1, text: reply }].slice(-40);
    await writeFile(file, JSON.stringify(lines, null, 2));
  }
  return { reply, costCny: result.usage.costCny };
}
