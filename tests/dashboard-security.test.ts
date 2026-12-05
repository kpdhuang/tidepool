import assert from 'node:assert/strict';
import { hostname } from 'node:os';
import { test } from 'node:test';
import { isAllowedHostName, isLocalHost, isLocalOrigin } from '../src/dashboard/security.js';

test('本机与 Tailnet 主机名放行，陌生域名拒绝', () => {
  assert.equal(isLocalHost('127.0.0.1:8090'), true);
  assert.equal(isLocalHost('localhost:8090'), true);
  assert.equal(isLocalHost('tailnet.example.ts.net:8090'), true);
  assert.equal(isLocalHost('100.101.102.103:8090'), true);
  assert.equal(isLocalHost('evil.example.com'), false);
  assert.equal(isAllowedHostName('[::1]'), true);
});

test('Origin 校验', () => {
  assert.equal(isLocalOrigin(undefined), true);
  assert.equal(isLocalOrigin(`http://${hostname()}:8090`), true);
  assert.equal(isLocalOrigin('http://tailnet.example.ts.net:8090'), true);
  assert.equal(isLocalOrigin('http://evil.example.com'), false);
});
