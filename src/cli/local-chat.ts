import { readFile, writeFile } from 'node:fs/promises';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { humanizeReply } from '../app/reply-style.js';
import { collectWebContext } from '../app/web-context.js';
import { BingSearch } from '../adapters/web-search.js';
import type { Message } from '../core/types.js';
import type { RecentLine } from '../ports/context.js';

/**
 * 单机试聊：不经过 QQ，直接走同一套人格 / 记忆 / 上下文。
 * 用法：node dist/src/cli/local-chat.js "想说的话"
 *      node dist/src/cli/local-chat.js --reset
 */
const file = process.env.LOCAL_CHAT_FILE ?? 'data/local-chat.json';
const args = process.argv.slice(2);

if (args[0] === '--reset') {
  await writeFile(file, '[]');
  console.log('本地对话已清空');
  process.exit(0);
}

const text = args.join(' ').trim();
if (text.length === 0) {
  console.error('用法: node dist/src/cli/local-chat.js "想说的话"（--reset 清空）');
  process.exit(1);
}

const { models, storage, context } = await bootstrapFromEnv();
const memories = await storage.query({ limit: 8 });
let lines: RecentLine[] = [];
try {
  lines = JSON.parse(await readFile(file, 'utf8')) as RecentLine[];
} catch {
  lines = [];
}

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
const messages = context.build({
  message,
  capability: 'L2',
  memories,
  transcript: lines.slice(-40),
  now,
  senderRole: 'owner',
  ...(webResults !== undefined ? { webResults } : {}),
});

const result = await models.resolve('strong').complete({ messages, budgetTokens: 400, capability: 'L2' });
const reply = humanizeReply(result.text).trim();
console.log(`她：${reply}`);
console.log(`(本地试聊 · ${result.usage.promptTokens}p/${result.usage.completionTokens}c · ¥${result.usage.costCny.toFixed(6)})`);

lines = [...lines, { at: now.getTime(), who: '主人', text }, { at: now.getTime() + 1, text: reply }].slice(-40);
await writeFile(file, JSON.stringify(lines, null, 2));
