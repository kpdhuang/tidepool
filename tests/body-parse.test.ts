import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseBodyCommand } from '../src/app/body-parse.js';

test('前进 30 厘米 → move 命令', () => {
  const command = parseBodyCommand('前进 30 厘米');
  assert.ok(command && command.type === 'move');
  if (command && command.type === 'move') {
    assert.ok(command.durationMs > 0);
    assert.ok(command.v > 0);
  }
});

test('左转 90 度 → 原地转向', () => {
  const command = parseBodyCommand('左转 90 度');
  assert.ok(command && command.type === 'move');
  if (command && command.type === 'move') {
    assert.equal(command.v, 0);
    assert.ok(command.w < 0);
  }
});

test('停/急停 → stop', () => {
  assert.equal(parseBodyCommand('停')?.type, 'stop');
  assert.equal(parseBodyCommand('急停')?.type, 'stop');
});

test('听不懂就返回 null', () => {
  assert.equal(parseBodyCommand('今天天气不错'), null);
});
