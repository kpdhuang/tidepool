import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { bootstrapFromEnv } from '../app/bootstrap.js';
import { computeTuning } from '../app/tuning.js';
import type { AgentEvent } from '../app/event-store.js';
import type { ReplyOutcome } from '../app/reply-outcome.js';

const execFileAsync = promisify(execFile);
const apply = process.argv.includes('--apply');
const restart = process.argv.includes('--restart');
const { config, clock, paths } = await bootstrapFromEnv();
const now = clock.now();

async function readJsonl<T>(file: string): Promise<T[]> {
  try {
    const raw = await readFile(file, 'utf8');
    return raw
      .split('\n')
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line) as T)
      .filter((item) => item !== null);
  } catch {
    return [];
  }
}

const events = await readJsonl<AgentEvent>(config.eventsPath);
const outcomes = await readJsonl<ReplyOutcome>(paths.outcomes);
const current = {
  followUpProbability: config.policy.followUpProbability ?? 0.85,
  maxEngagedTurns: config.policy.maxEngagedTurns ?? 8,
  followUpMs: config.policy.followUpMs ?? 300_000,
};
const result = computeTuning({ events, outcomes, current, now });

await mkdir('data/reports', { recursive: true });
await writeFile('data/reports/tuning-latest.json', JSON.stringify({ at: now.toISOString(), current, ...result }, null, 2), {
  encoding: 'utf8',
  mode: 0o600,
});

const changed = Object.keys(result.overrides).length > 0;
if (changed) {
  await writeFile('config/tuning.json', JSON.stringify({ at: now.toISOString(), policy: result.overrides }, null, 2), 'utf8');
  if (apply && restart) {
    try {
      await execFileAsync('sudo', ['-n', 'systemctl', 'restart', 'tidepool']);
      console.log('已写入 config/tuning.json 并重启 tidepool');
    } catch (error) {
      console.error('写入成功，但重启失败：', error instanceof Error ? error.message : error);
    }
  }
}

console.log(JSON.stringify({ applied: changed && apply, metrics: result.metrics, overrides: result.overrides, notes: result.notes }, null, 2));
