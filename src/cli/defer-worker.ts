import { readFile, writeFile } from 'node:fs/promises';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { pickCanned } from '../app/canned.js';
import { periodAt, pastDeferTime } from '../app/schedule.js';
import { dayKey } from '../core/time.js';
import { sendPrivate } from './qq-send.js';

/** 下班后消化积压：一条一条回，间隔 20-180 秒，每批最多 3 条。 */
const { config, clock, model, governor, deferQueue: queue, paths } = await bootstrapFromEnv();
const now = clock.now();
const schedule = config.schedule;

function exit(message: string): never {
  console.log(message);
  process.exit(0);
}

if (!schedule.defer.enabled) exit('defer 未启用');
if (!pastDeferTime(now, schedule)) exit('还没到下班时间');
if (periodAt(now, schedule) === null) exit('不在线时段');
const owner = config.ownerIds[0];
if (owner === undefined) exit('没有主人');

await queue.expire(now, schedule.defer.staleMinutes);
const pending = await queue.pending(now);
if (pending.length === 0) exit('没有积压');

if (await governor.isPaused()) exit('风控暂停中');

interface DripState {
  window: string;
  count: number;
  nextAt: number;
  /** 已经发过「刚看到」的日期；一晚只发一次，不跟着档位重复 */
  catchupDay?: string;
}
const statePath = paths.dripState;
let state: DripState = { window: '', count: 0, nextAt: 0 };
try {
  state = JSON.parse(await readFile(statePath, 'utf8')) as DripState;
} catch {
  // 第一次跑
}

const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: schedule.timezone, hourCycle: 'h23', hour: '2-digit' }).format(now));
const window = hour >= 22 ? '22:00' : hour >= 19 ? '19:30' : '17:30';
if (state.window !== window) {
  state = { window, count: 0, nextAt: 0, ...(state.catchupDay !== undefined ? { catchupDay: state.catchupDay } : {}) };
}
if (state.count >= schedule.defer.maxPerBatch) exit(`本批已发 ${state.count} 条，留到下一档`);
if (now.getTime() < state.nextAt) exit('还没到下一句的时间');

const item = pending[0];
if (item === undefined) exit('没有待回');

const prompt = `主人上班时问过你：“${item.text.slice(0, 300)}”。现在他下班了，用你的口吻回他，简短（一两句），不要提“积压/队列”；就说现在有空了/刚忙完，别假装刚刚才看到。`;
const result = await model.complete({
  messages: [
    { role: 'system', content: '你是这个群的 AI 群友，说话短、口语化，不要客服腔。' },
    { role: 'user', content: prompt },
  ],
  budgetTokens: 300,
  capability: 'L2',
});
const text = result.text.trim().slice(0, 200);
if (text.length === 0) exit('模型没有给出内容');

const today = dayKey(now);
if (state.catchupDay !== today) {
  const catchup = await pickCanned('catchup', { statePath: paths.cannedState });
  if (await governor.gate('private', owner, catchup)) {
    await sendPrivate(config.transport, owner, catchup);
    await governor.record('private', owner, catchup);
  }
  state.catchupDay = today;
}

if (!(await governor.gate('private', owner, text))) exit('发送治理拦下');
const code = await sendPrivate(config.transport, owner, text);
console.log(`已回积压: retcode=${code} id=${item.id} text=${text}`);
if (code !== 0) exit('发送失败');

await governor.record('private', owner, text);
await queue.mark(item.id, 'sent', now);
state.count += 1;
state.nextAt = now.getTime() + 20_000 + Math.floor(Math.random() * 160_000);
await writeFile(statePath, JSON.stringify(state));
