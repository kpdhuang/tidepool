import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wsEndpoint } from '../src/cli/qq-send.js';

test('没 token 时地址原样返回', () => {
  assert.equal(wsEndpoint({ url: 'ws://127.0.0.1:3001' }), 'ws://127.0.0.1:3001');
  assert.equal(wsEndpoint({ url: 'ws://127.0.0.1:3001', accessToken: '' }), 'ws://127.0.0.1:3001');
});

test('有 token 时拼 access_token，和主连接一致', () => {
  assert.equal(
    wsEndpoint({ url: 'ws://127.0.0.1:3001', accessToken: 'abc-123' }),
    'ws://127.0.0.1:3001?access_token=abc-123',
  );
  assert.equal(
    wsEndpoint({ url: 'ws://127.0.0.1:3001?x=1', accessToken: 'a b' }),
    'ws://127.0.0.1:3001?x=1&access_token=a%20b',
  );
});
