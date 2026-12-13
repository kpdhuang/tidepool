import { execFile } from 'node:child_process';
import { appendFile, chmod, mkdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { processDevInbox } from '../app/dev-relay.js';
import { AuditLog } from '../autonomy/audit.js';
import { loadConfig } from '../config.js';
import { sendPrivate } from './qq-send.js';

const execFileAsync = promisify(execFile);
const inboxPath = process.env.DEV_INBOX ?? 'data/dev-inbox.jsonl';

const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');
const owner = config.ownerIds[0];
if (owner === undefined) {
  console.error('未配置 ownerIds');
  process.exit(1);
}

const prompt = (text: string): string =>
  [
    '你是 Tidepool 项目的 DSH 开发代理（lead）。主人通过 QQ 机器人「她」转来一条消息。',
    '先读 docs/plans/2026-12-01-autonomy.md 和 git log --oneline -5，了解上下文；不要大改代码。',
    '不要读取或泄露 .env、config/tidepool.json、QQ 数据、记忆库；不要执行破坏性命令。',
    `主人消息：${text}`,
    '用两三句话直接回复主人（会原样发到 QQ）。如果问题需要动手，先说明你打算怎么处理。',
  ].join('\n');

const strip = (text: string): string =>
  text
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/^\[[^\]]+\][^\n]*\n/gm, '')
    .trim();

// Keep the bot's model and transport credentials out of the DSH process.
const devEnv = (): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = {};
  for (const name of ['HOME', 'PATH', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TERM', 'TMPDIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME']) {
    if (process.env[name] !== undefined) env[name] = process.env[name];
  }
  const deepseek = process.env.TIDEPOOL_DEV_DEEPSEEK_API_KEY?.trim();
  const wawapi = process.env.TIDEPOOL_DEV_WAWAPI_API_KEY?.trim();
  if (deepseek) env.DEEPSEEK_API_KEY = deepseek;
  if (wawapi) env.WAWAPI_API_KEY = wawapi;
  return env;
};

const runAgent = async (text: string): Promise<string> => {
  try {
    const { stdout, stderr } = await execFileAsync('dsh', ['headless', prompt(text)], {
      cwd: process.cwd(),
      timeout: 300_000,
      maxBuffer: 5_000_000,
      env: devEnv(),
    });
    const reply = strip(stdout) || strip(stderr);
    if (/no api key|missing api key|api key.*(missing|not configured)|未配置.*(key|密钥)|缺少.*key|没配.*key|没有.*key/i.test(reply)) {
      await mkdir('data', { recursive: true });
      await appendFile('data/dev-relay-errors.log', `${new Date().toISOString()} ${reply.slice(0, 1000)}\n`, 'utf8').catch(() => undefined);
      return '开发代理那边缺 key/配置，我把错误记下来了，等配置好再弄。';
    }
    return reply;
  } catch (error) {
    await mkdir('data', { recursive: true });
    await appendFile(
      'data/dev-relay-errors.log',
      `${new Date().toISOString()} ${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
      'utf8',
    ).catch(() => undefined);
    await chmod('data/dev-relay-errors.log', 0o600).catch(() => undefined);
    return '开发代理没应声，我把错误记到日志了，稍后再试。';
  }
};

const result = await processDevInbox({
  inboxPath,
  runAgent,
  // sendPrivate 负责回填短期上下文，这里不用再记一遍
  send: (text) => sendPrivate(config.transport, owner, text),
  audit: new AuditLog(`${process.cwd()}/data/audit.jsonl`),
});

console.log(JSON.stringify(result));
