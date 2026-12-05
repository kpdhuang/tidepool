import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTestStats } from '../src/health/scan.js';

test('解析测试统计', () => {
  const stats = parseTestStats('ℹ tests 10\nℹ pass 9\nℹ fail 1');
  assert.equal(stats.pass, 9);
  assert.equal(stats.fail, 1);
  assert.equal(parseTestStats('no output').fail, 1);
});
