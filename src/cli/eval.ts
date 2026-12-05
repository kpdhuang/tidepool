/**
 * 社交判断评测：重放合成场景，检查「该说时说、该沉默时沉默」。
 *
 *   node dist/src/cli/eval.js            # 跑全部
 *   node dist/src/cli/eval.js --json     # 机器可读
 *   node dist/src/cli/eval.js --scenario quiet-hours --verbose
 */
import { readFile, writeFile } from 'node:fs/promises';
import { SCENARIOS } from '../eval/scenarios.js';
import { runScenario } from '../eval/runner.js';
import { compareBaseline, toBaseline, type Baseline } from '../eval/baseline.js';

const args = process.argv.slice(2);
function flag(name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? undefined : args[index + 1];
}
const json = args.includes('--json');
const verbose = args.includes('--verbose');
const only = flag('scenario');
const baselinePath = flag('baseline');
const writeBaselinePath = flag('write-baseline');
const scenarios = only === undefined ? SCENARIOS : SCENARIOS.filter((item) => item.id === only);

if (scenarios.length === 0) {
  console.error(`没有场景：${only ?? ''}`);
  process.exit(2);
}

const results = [];
for (const scenario of scenarios) results.push(await runScenario(scenario));

if (writeBaselinePath !== undefined) {
  await writeFile(writeBaselinePath, `${JSON.stringify(toBaseline(results), null, 2)}\n`);
  console.log(`基线已写入 ${writeBaselinePath}`);
}

let comparison = null;
if (baselinePath !== undefined) {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8')) as Baseline;
  comparison = compareBaseline(baseline, results);
}

const totals = {
  scenarios: results.length,
  passed: results.filter((item) => item.passed).length,
  steps: results.reduce((sum, item) => sum + item.metrics.total, 0),
  matched: results.reduce((sum, item) => sum + item.metrics.matched, 0),
  falseReply: results.reduce((sum, item) => sum + item.metrics.falseReply, 0),
  falseSilence: results.reduce((sum, item) => sum + item.metrics.falseSilence, 0),
  lowConfidenceSilence: results.reduce((sum, item) => sum + item.metrics.lowConfidenceSilence, 0),
};

if (json) {
  console.log(JSON.stringify({ totals, results, comparison }, null, 2));
  process.exit(totals.matched === totals.steps && (comparison === null || comparison.ok) ? 0 : 1);
}

for (const result of results) {
  const mark = result.passed ? '✅' : '❌';
  const m = result.metrics;
  console.log(`${mark} ${result.id}  ${m.matched}/${m.total}  误回=${m.falseReply} 误沉默=${m.falseSilence} 低把握=${m.lowConfidenceSilence}`);
  if (verbose || !result.passed) {
    for (const step of result.steps) {
      const ok = step.ok ? ' ' : '✗';
      console.log(
        `   ${ok} ${step.message.id} [${step.outcome}${step.reason !== undefined ? `:${step.reason}` : ''}] ` +
          `期望 ${step.message.expected}${step.message.reason !== undefined ? `:${step.message.reason}` : ''}` +
          (step.detail !== undefined ? ` — ${step.detail}` : ''),
      );
    }
  }
}
console.log('');
console.log(
  `场景 ${totals.passed}/${totals.scenarios} 通过 · 步骤 ${totals.matched}/${totals.steps} · ` +
    `误回 ${totals.falseReply} · 误沉默 ${totals.falseSilence} · 低把握沉默 ${totals.lowConfidenceSilence}`,
);

if (comparison !== null) {
  if (comparison.regressions.length === 0) {
    console.log(`基线：✅ 无回归${comparison.improvements.length > 0 ? `（${comparison.improvements.length} 项改善）` : ''}`);
  } else {
    console.log('基线：❌ 发现回归');
    for (const item of comparison.regressions.slice(0, 10)) {
      console.log(`  ${item.id}.${item.field}: ${item.before} → ${item.after}`);
    }
  }
}

process.exit(totals.matched === totals.steps && (comparison === null || comparison.ok) ? 0 : 1);
