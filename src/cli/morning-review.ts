import { bootstrapFromEnv } from '../app/bootstrap.js';
import { sendPrivate } from './qq-send.js';

/** 早上一条简短复盘：昨天没回完的、今天记着的事。只发一条，不刷屏。 */
const { config, clock, events, governor, deferQueue: queue, intents } = await bootstrapFromEnv();
const now = clock.now();
const owner = config.ownerIds[0];
if (owner === undefined) process.exit(0);

await queue.expire(now, config.schedule.defer.staleMinutes);
await intents.expire(now);
const pending = await queue.pending(now);
const due = await intents.pending(now);

const bits: string[] = [];
if (pending.length > 0) bits.push(`有 ${pending.length} 条昨天没来得及回`);
if (due.length > 0) bits.push(`记着 ${due.length} 件要问你的事`);
if (bits.length === 0) process.exit(0);

if (await governor.isPaused()) {
  console.log('风控暂停中，早上不打扰');
  process.exit(0);
}

const text = `早上好。${bits.join('，')}，今天下班我接着弄。`;
if (!(await governor.gate('private', owner, text))) process.exit(0);
const code = await sendPrivate(config.transport, owner, text);
if (code !== 0) process.exit(1);
await governor.record('private', owner, text);
await events.append({ type: 'proactive', chatId: owner, capability: 'L2', reason: 'morning-review' });
console.log(`已发送: ${text}`);
