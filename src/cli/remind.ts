import { loadConfig } from '../config.js';
import { ReminderStore } from '../reminders/store.js';
import { sendPrivate } from './qq-send.js';

const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');
const owner = config.ownerIds[0];
if (owner === undefined) process.exit(0);

const store = new ReminderStore();
const now = new Date();
const { final, advance } = await store.due(now);

for (const reminder of advance) {
  const code = await sendPrivate(config.transport, owner, `还有10分钟：${reminder.text}`);
  if (code === 0) await store.markSent(reminder.id, 'advanceSentAt', now);
}

for (const reminder of final) {
  const code = await sendPrivate(config.transport, owner, `⏰ 提醒：${reminder.text}`);
  if (code === 0) await store.markSent(reminder.id, 'sentAt', now);
}
