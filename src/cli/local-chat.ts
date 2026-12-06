import { bootstrapFromEnv } from '../app/bootstrap.js';
import { LocalChat } from '../composition/local-chat.js';

/**
 * 单机试聊：不经过 QQ，直接走同一套人格 / 记忆 / 上下文。
 * 读总记忆+群记忆；聊过的内容会写进长期记忆（QQ 侧也能检索到）。
 * 用法：node dist/src/cli/local-chat.js "想说的话"
 *      node dist/src/cli/local-chat.js --reset
 */
const args = process.argv.slice(2);
const runtime = await bootstrapFromEnv();
const chat = new LocalChat(runtime);

if (args[0] === '--reset') {
  await chat.reset();
  console.log('本地对话已清空（长期记忆不动）');
  process.exit(0);
}

const text = args.join(' ').trim();
if (text.length === 0) {
  console.error('用法: node dist/src/cli/local-chat.js "想说的话"（--reset 清空）');
  process.exit(1);
}

const result = await chat.chat(text);
console.log(`她：${result.reply}`);
console.log(`(本地试聊 · ¥${result.costCny.toFixed(6)})`);
