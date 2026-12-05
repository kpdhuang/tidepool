import { mkdir, writeFile } from 'node:fs/promises';
import { createAutonomyRunner, personaText } from '../autonomy/runtime.js';
import { MAINTENANCE_TOOLS } from '../autonomy/tools.js';
import { loadConfig } from '../config.js';
import { scanHealth } from '../health/scan.js';
import { loadPersonaFromDir } from '../persona/file-source.js';
import { sendPrivate } from './qq-send.js';
import { archiveEvents } from '../app/event-archive.js';

const config = await loadConfig(process.env.TIDEPOOL_CONFIG ?? 'config/tidepool.json');

// 第一步之前先瘦身：events.jsonl 只留最近 30 天，旧的按月归档
const archived = await archiveEvents(config.eventsPath, { keepDays: 30 });
if (archived.archived > 0 || archived.dropped > 0) {
  console.log(JSON.stringify({ events: archived }));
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

const result = await runner(task);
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
