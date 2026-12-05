import { bootstrapFromEnv } from '../app/bootstrap.js';
import { LateReplies } from '../app/late-replies.js';
import { sendPrivate } from './qq-send.js';

/** 漏回补偿：把 10 分钟前跳过的私聊补一句，像刚看到。 */
const { config, clock, model, governor, paths, events } = await bootstrapFromEnv();
const now = clock.now();
const owner = config.ownerIds[0];
if (owner === undefined) process.exit(0);

const queue = new LateReplies(paths.lateReplies ?? 'data/late.jsonl');
const due = await queue.due(now);
if (due.length === 0) process.exit(0);
if (await governor.isPaused()) process.exit(0);

const item = due[0];
if (item === undefined) process.exit(0);
if (Date.parse(item.dueAt) < now.getTime() - 6 * 3_600_000) {
  await queue.mark(item.id, 'expired');
  process.exit(0);
}

const result = await model.complete({
  messages: [
    { role: 'system', content: '你是这个群的 AI 群友，说话短、口语化，不要客服腔。' },
    {
      role: 'user',
      content: `你十分钟前没顾上回这条消息：「${item.text.slice(0, 200)}」。现在补一句，可以带“刚看到”，别解释太多。`,
    },
  ],
  budgetTokens: 200,
  capability: 'L2',
});
const text = result.text.trim().slice(0, 200);
if (text.length === 0) process.exit(0);
if (!(await governor.gate('private', owner, text, {}, { maxWaitMs: 10_000 }))) process.exit(0);
const code = await sendPrivate(config.transport, owner, text);
if (code !== 0) {
  await governor.noteFailure();
  process.exit(1);
}
await governor.noteSuccess();
await governor.record('private', owner, text);
await queue.mark(item.id, 'sent');
await events.append({ type: 'proactive', chatId: owner, capability: 'L2', reason: 'late-reply' });
console.log(`补发: ${text}`);
