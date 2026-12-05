import { mkdir, writeFile } from 'node:fs/promises';
import { scanHealth } from '../health/scan.js';

const report = await scanHealth();
await mkdir('data/reports', { recursive: true });
await writeFile('data/reports/health-latest.json', JSON.stringify(report, null, 2), { encoding: 'utf8', mode: 0o600 });
console.log(JSON.stringify(report));
process.exit(report.ok ? 0 : 1);
