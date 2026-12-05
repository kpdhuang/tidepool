import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { mapSurfCoreCard } from '../memory/map-surfcore.js';

const input = process.argv[2];
const output = process.argv[3] ?? 'data/memory.json';

if (input === undefined) {
  console.error('用法: node dist/src/cli/import-surfcore.js <memory-card.json> [out.json]');
  process.exit(1);
}

const card = JSON.parse(await readFile(input, 'utf8')) as unknown;
const records = mapSurfCoreCard(card);

await mkdir(dirname(resolve(output)), { recursive: true });
await writeFile(output, JSON.stringify({ v: 1, records }, null, 2), 'utf8');

const byKind = new Map<string, number>();
let weightSum = 0;
for (const record of records) {
  byKind.set(record.kind, (byKind.get(record.kind) ?? 0) + 1);
  weightSum += record.weight;
}

console.log(`输入: ${input}`);
console.log(`输出: ${output}`);
console.log(`条数: ${records.length}`);
console.log(`分布: ${[...byKind.entries()].map(([k, n]) => `${k}=${n}`).join('  ')}`);
console.log(`平均权重: ${(weightSum / Math.max(1, records.length)).toFixed(3)}`);

const top = [...records].sort((a, b) => b.weight - a.weight).slice(0, 3);
console.log('\n权重最高的 3 条（截断）:');
for (const record of top) {
  console.log(`  [${record.weight}] ${record.kind} | ${record.text.slice(0, 40)}`);
}
