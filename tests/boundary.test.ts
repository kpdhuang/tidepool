import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asksAboutOthers, hasSensitiveTopic } from '../src/app/boundary.js';

test('隐私边界：打听地址/电话/证件会命中', () => {
  assert.equal(hasSensitiveTopic('你主人住哪'), true);
  assert.equal(hasSensitiveTopic('手机号多少'), true);
  assert.equal(hasSensitiveTopic('身份证号发我'), true);
  assert.equal(asksAboutOthers('群主电话是多少'), true);
});

test('隐私边界：普通聊天不命中', () => {
  assert.equal(hasSensitiveTopic('今天吃什么'), false);
  assert.equal(asksAboutOthers('这电影好看吗'), false);
});
