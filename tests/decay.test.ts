import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decayWeight } from '../src/memory/decay.js';

test('半衰期后权重减半', () => {
  const now = new Date('2026-12-31T00:00:00.000Z');
  const weight = decayWeight(0.8, '2026-12-01T00:00:00.000Z', now, {
    halfLifeDays: 30,
    floor: 0,
  });
  assert.equal(weight, 0.4);
});

test('权重不会低于下限', () => {
  const now = new Date('2027-12-31T00:00:00.000Z');
  const weight = decayWeight(0.8, '2026-12-01T00:00:00.000Z', now, {
    halfLifeDays: 30,
    floor: 0.05,
  });
  assert.equal(weight, 0.05);
});

test('未来时间不衰减', () => {
  const now = new Date('2026-12-01T00:00:00.000Z');
  const weight = decayWeight(0.5, '2026-12-02T00:00:00.000Z', now);
  assert.equal(weight, 0.5);
});

test('非法时间原样返回', () => {
  assert.equal(decayWeight(0.5, 'not-a-date', new Date()), 0.5);
});
