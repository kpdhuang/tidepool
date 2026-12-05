import { readFile } from 'node:fs/promises';
import { formatOutcomeReport, summarizeOutcomes } from '../app/outcome-report.js';
import type { ReplyOutcome } from '../app/reply-outcome.js';

const file = process.argv[2] ?? 'data/outcomes.jsonl';

let raw = '';
try {
  raw = await readFile(file, 'utf8');
} catch {
  console.log(`没有 ${file} —— 先让机器人跑一段时间，有了发言记录再看。`);
  process.exit(0);
}

const records: ReplyOutcome[] = [];
let skipped = 0;
for (const line of raw.split('\n')) {
  if (line.trim().length === 0) continue;
  try {
    records.push(JSON.parse(line) as ReplyOutcome);
  } catch {
    skipped += 1;
  }
}

console.log(formatOutcomeReport(summarizeOutcomes(records)));
if (skipped > 0) console.log(`\n（跳过了 ${skipped} 行解析失败的记录）`);
