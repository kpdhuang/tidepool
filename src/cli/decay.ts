import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { DEFAULT_DECAY, decayWeight, type DecayOptions } from '../memory/decay.js';
import type { MemoryRecord } from '../core/types.js';

interface StoreDocument {
  v: 1;
  records: MemoryRecord[];
}

const file = process.argv[2] ?? 'data/memory.json';
const dryRun = process.argv.includes('--dry-run');
const options: DecayOptions = DEFAULT_DECAY;

const doc = JSON.parse(await readFile(file, 'utf8')) as StoreDocument;
if (doc.v !== 1 || !Array.isArray(doc.records)) throw new Error(`存储格式非法: ${file}`);

const now = new Date();
let before = 0;
let after = 0;
let changed = 0;

const next = doc.records.map((record) => {
  if (record.status !== 'active') return record;
  const weight = decayWeight(record.weight, record.updatedAt, now, options);
  before += record.weight;
  after += weight;
  if (weight !== record.weight) changed += 1;
  return { ...record, weight };
});

const count = Math.max(1, next.length);
console.log(`记录: ${next.length}  变更: ${changed}`);
console.log(`平均权重: ${(before / count).toFixed(3)} -> ${(after / count).toFixed(3)}`);

if (!dryRun) {
  await mkdir(dirname(resolve(file)), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify({ v: 1, records: next }, null, 2), 'utf8');
  await rename(tmp, file);
  console.log(`已写回: ${file}`);
} else {
  console.log('dry-run，未写回');
}
