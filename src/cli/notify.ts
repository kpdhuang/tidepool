import { loadConfig } from '../config.js';
import { sendPrivate } from './qq-send.js';

const text = process.argv.slice(2).join(' ').trim();
if (text.length === 0) {
  console.error('用法: node dist/src/cli/notify.js "消息"');
  process.exit(1);
}

const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');
const owner = config.ownerIds[0];
if (owner === undefined) {
  console.error('未配置 ownerIds');
  process.exit(1);
}

const code = await sendPrivate(config.transport, owner, text);
console.log(`retcode=${code}`);
