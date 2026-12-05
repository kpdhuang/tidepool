import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { aggregateEvents } from '../reports/aggregate.js';
import { buildWeeklyReport, isoWeek } from '../reports/weekly.js';
import { collectProfile } from '../system/profile.js';
import { loadConfig } from '../config.js';
import { sendPrivate } from './qq-send.js';
import type { AgentEvent } from '../app/event-store.js';

const positional = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const eventsPath = positional[0] ?? 'data/events.jsonl';
const outPath = positional[1];
const shouldSend = process.argv.includes('--send');
const configArg = process.argv.find((arg) => arg.startsWith('--config='));
const configPath = configArg?.slice('--config='.length) ?? 'config/tidepool.json';

let events: AgentEvent[] = [];
try {
  const raw = await readFile(eventsPath, 'utf8');
  events = raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .map((line) => JSON.parse(line) as AgentEvent);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

const { summary, ignoredCount, opsCount, proactiveCount } = aggregateEvents(events);
const now = new Date();
const target =
  outPath ??
  `data/reports/weekly-${now.getUTCFullYear()}-W${String(isoWeek(now)).padStart(2, '0')}.md`;

const report = buildWeeklyReport({
  generatedAt: now,
  periodStart: new Date(now.getTime() - 7 * 86_400_000),
  periodEnd: now,
  summary,
  ignoredCount,
  machine: collectProfile(),
  notes: [`运维指令 ${opsCount} 次`, `主动搭话 ${proactiveCount} 次`],
  suggestions: ['检查 NapCat 连接与每日预算曲线'],
});

let healthLine = '未找到健康快照';
try {
  const health = JSON.parse(await readFile('data/reports/health-latest.json', 'utf8')) as {
    ok?: boolean;
    checks?: Array<{ name: string; ok: boolean; detail: string }>;
  };
  const bad = (health.checks ?? []).filter((check) => !check.ok);
  healthLine = health.ok === true ? '通过' : `异常 ${bad.map((check) => check.name).join('、')}`;
} catch {
  healthLine = '未找到健康快照';
}

let stickerCount = 0;
try {
  const doc = JSON.parse(await readFile('data/stickers.json', 'utf8')) as { records?: unknown[] };
  stickerCount = doc.records?.length ?? 0;
} catch {
  stickerCount = 0;
}

let pendingProposals = 0;
try {
  const raw = await readFile('data/proposals.jsonl', 'utf8');
  pendingProposals = raw
    .split('\n')
    .filter((line) => line.trim().length > 0)
    .filter((line) => {
      try {
        return (JSON.parse(line) as { status?: string }).status === 'pending';
      } catch {
        return false;
      }
    }).length;
} catch {
  pendingProposals = 0;
}

const extra = [
  '',
  '## 健康与成长',
  '',
  `- 健康巡检：${healthLine}`,
  `- 表情包库存：${stickerCount} 张`,
  `- 待审批提案：${pendingProposals} 个`,
].join('\n');
const fullReport = `${report}${extra}`;

await mkdir(dirname(resolve(target)), { recursive: true });
await writeFile(target, fullReport, { encoding: 'utf8', mode: 0o600 });
console.log(`已生成: ${target}`);

if (shouldSend) {
  const config = await loadConfig(configPath);
  const owner = config.ownerIds[0];
  if (owner === undefined) {
    console.log('未配置 ownerIds，跳过推送');
  } else {
    const code = await sendPrivate(config.transport, owner, fullReport.slice(0, 1000));
    console.log(`已推送 QQ: retcode=${code}`);
  }
}
