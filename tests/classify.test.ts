import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyOwnerText } from '../src/memory/classify.js';

test('偏好类原话归类为 preference', () => {
  const draft = classifyOwnerText('我喜欢喝美式');
  assert.equal(draft.kind, 'preference');
  assert.equal(draft.weight, 0.7);
});

test('身份/嘱托类原话归类为 fact', () => {
  assert.equal(classifyOwnerText('我叫黄伊凡').kind, 'fact');
  assert.equal(classifyOwnerText('记住我住 3 号楼').weight, 0.7);
});

test('普通聊天保持 episode', () => {
  const draft = classifyOwnerText('今天有点累');
  assert.equal(draft.kind, 'episode');
  assert.equal(draft.weight, 0.45);
});
