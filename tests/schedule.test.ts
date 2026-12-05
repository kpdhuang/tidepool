import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_SCHEDULE,
  budgetForLength,
  isComplexText,
  isMicroOffline,
  parseMinutes,
  pastDeferTime,
  periodAt,
} from '../src/app/schedule.js';

// 北京时间 = UTC+8；2026-12-02 是周三，12-05 是周六
const beijing = (hhmm: string, day = '2026-12-02'): Date => new Date(`${day}T${hhmm}:00+08:00`);

test('时段表：每个边界都对', () => {
  assert.equal(periodAt(beijing('07:29')), null);
  assert.equal(periodAt(beijing('07:30'))?.name, 'morning');
  assert.equal(periodAt(beijing('09:29'))?.name, 'morning');
  assert.equal(periodAt(beijing('09:30'))?.name, 'work_am');
  assert.equal(periodAt(beijing('09:30'))?.defer, true);
  assert.equal(periodAt(beijing('11:59'))?.name, 'work_am');
  assert.equal(periodAt(beijing('12:00'))?.name, 'lunch');
  assert.equal(periodAt(beijing('13:45'))?.name, 'gap');
  assert.equal(periodAt(beijing('14:00'))?.name, 'work_pm');
  assert.equal(periodAt(beijing('17:29'))?.name, 'work_pm');
  assert.equal(periodAt(beijing('17:30'))?.name, 'commute');
  assert.equal(periodAt(beijing('18:00'))?.name, 'commute');
  assert.equal(periodAt(beijing('20:00'))?.name, 'evening');
  assert.equal(periodAt(beijing('22:45'))?.name, 'wind_down');
});

test('23:30 之后到 07:30 不在线', () => {
  assert.equal(periodAt(beijing('23:29'))?.name, 'wind_down');
  assert.equal(periodAt(beijing('23:30')), null);
  assert.equal(periodAt(beijing('23:45')), null);
  assert.equal(periodAt(beijing('03:00')), null);
  assert.equal(periodAt(beijing('07:29')), null);
  assert.notEqual(periodAt(beijing('07:30')), null);
});

test('周末整天走晚间模式', () => {
  const sat = periodAt(beijing('10:00', '2026-12-05'));
  assert.equal(sat?.name, 'evening');
  assert.equal(sat?.defer, false);
});

test('长度映射到 token 预算', () => {
  assert.equal(budgetForLength('very_short'), 120);
  assert.equal(budgetForLength('short'), 200);
  assert.equal(budgetForLength('normal'), 400);
  assert.equal(budgetForLength('long'), 800);
});

test('复杂问题判断', () => {
  assert.equal(isComplexText('在吗'), false);
  assert.equal(isComplexText('为什么这个服务老是掉线'), true);
  assert.equal(isComplexText('帮我看看报错'), true);
  assert.equal(isComplexText('这'.repeat(80)), true);
});

test('17:30 之后才处理积压', () => {
  assert.equal(pastDeferTime(beijing('17:29')), false);
  assert.equal(pastDeferTime(beijing('17:30')), true);
  assert.equal(pastDeferTime(beijing('20:00')), true);
});

test('主人私聊默认不攒问题', () => {
  assert.equal(DEFAULT_SCHEDULE.defer.applyToOwner, false);
});

test('时间解析', () => {
  assert.equal(parseMinutes('07:30'), 450);
  assert.equal(parseMinutes('23:30'), 1410);
  assert.ok(DEFAULT_SCHEDULE.periods.length >= 8);
});


test('每天的空档是稳定的，且落在白天', () => {
  const a = isMicroOffline(beijing('10:00'));
  const b = isMicroOffline(beijing('10:00'));
  assert.equal(a, b);
  // 半夜不应该被算成「人不在」（那时本来就离线）
  assert.equal(isMicroOffline(beijing('03:00')), false);
});
