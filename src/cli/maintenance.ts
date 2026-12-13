import { mkdir, writeFile } from 'node:fs/promises';
import { createAutonomyRunner, personaText } from '../autonomy/runtime.js';
import { MAINTENANCE_TOOLS } from '../autonomy/tools.js';
import { loadConfig } from '../config.js';
import { loadDotEnv } from '../app/dotenv.js';
import { scanHealth } from '../health/scan.js';
import { loadPersonaFromDir } from '../persona/file-source.js';
import { sendPrivate } from './qq-send.js';
import { archiveEvents } from '../app/event-archive.js';
import { DeferQueue } from '../app/defer-queue.js';
import { IntentStore } from '../app/intents.js';
import { chmod, readdir, stat } from 'node:fs/promises';

loadDotEnv();
const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');

// 第一步之前先瘦身：events.jsonl 只留最近 30 天，旧的按月归档
const archived = await archiveEvents(config.eventsPath, { keepDays: 30 });
if (archived.archived > 0 || archived.dropped > 0) {
  console.log(JSON.stringify({ events: archived }));
}

// 自维护：清过期队列 + 把 data 下的文件权限收回到 600（有些旧文件是 644）
try {
  const now = new Date();
  const deferQueue = new DeferQueue('data/defer.jsonl');
  const expiredDefer = await deferQueue.expire(now, 720);
  const intents = new IntentStore('data/intents.jsonl');
  const expiredIntents = await intents.expire(now);
  let fixed = 0;
  for (const entry of await readdir('data', { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = `data/${entry.name}`;
    const info = await stat(file);
    if ((info.mode & 0o077) !== 0) {
      try {
        await chmod(file, 0o600);
        fixed += 1;
      } catch {
        // root 拥有的文件改不了就跳过，不影响其余维护
      }
    }
  }
  console.log(JSON.stringify({ expired: { defer: expiredDefer, intents: expiredIntents }, chmod: fixed }));
} catch (error) {
  console.log(JSON.stringify({ selfMaintain: String(error) }));
}

// 第一步：零模型巡检。健康就不花 token、不发消息。
const scan = await scanHealth();
await mkdir('data/reports', { recursive: true });
await writeFile('data/reports/health-latest.json', JSON.stringify(scan, null, 2), { encoding: 'utf8', mode: 0o600 });
console.log(JSON.stringify({ ok: scan.ok, checks: scan.checks }));

if (scan.ok) {
  console.log('健康巡检通过，跳过模型');
  process.exit(0);
}

// 第二步：只有发现问题才叫模型，低步数/低预算。
const persona = config.personaDir ? await loadPersonaFromDir(config.personaDir) : undefined;
const runner = createAutonomyRunner(config, personaText(persona), {
  maxSteps: 6,
  maxCostCny: 0.03,
  // 联网搜索只由主人发起；自维护拿不到 search 工具。
  allowedTools: MAINTENANCE_TOOLS,
});

const issues = scan.checks
  .filter((check) => !check.ok)
  .map((check) => `${check.name}=${check.detail}`)
  .join('；');

const task = [
  `健康巡检发现问题：${issues}`,
  '只做低风险修复：临时文件、过时报告、文档错字、明确的小 bug。',
  '改代码必须跑 npm test；修不好就停下来写清楚原因。',
  '不要改 sudoers/sshd/UFW/netplan/systemd，不要重启自己，不要读 .env 或记忆库。',
  '用两三句话汇报：问题、你做了什么、测试是否通过。',
].join('\n');

let result;
try {
  result = await runner(task);
} catch (error) {
  // 断网/API 超时不该让 timer 单元变成 failed；问题会留在巡检报告里，下次到点再修。
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  console.log(`自维护：模型不可用，跳过本次（${message}）`);
  await writeFile(
    `data/reports/maintenance-${new Date().toISOString().slice(0, 10)}.md`,
    [`# 自维护报告 ${new Date().toISOString()}`, '', `问题：${issues}`, '', `模型不可用，本次跳过：${message}`, ''].join('\n'),
    { encoding: 'utf8', mode: 0o600 },
  ).catch(() => undefined);
  process.exit(0);
}
const report = [
  `# 自维护报告 ${new Date().toISOString()}`,
  '',
  `问题：${issues}`,
  '',
  result.text,
  '',
  `steps=${result.steps} tokens=${result.usage.promptTokens}+${result.usage.completionTokens} cost=¥${result.usage.costCny.toFixed(6)}`,
].join('\n');

await writeFile(`data/reports/maintenance-${new Date().toISOString().slice(0, 10)}.md`, report, { encoding: 'utf8', mode: 0o600 });

const owner = config.ownerIds[0];
if (owner !== undefined) {
  const code = await sendPrivate(config.transport, owner, `自维护：${result.text}`);
  console.error(`qq retcode=${code}`);
}
console.log(result.text);
