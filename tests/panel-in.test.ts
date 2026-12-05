import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { createPanelInServer } from '../src/app/panel-in.js';

async function start(options: { maxBytes?: number } = {}) {
  const received: string[] = [];
  const server = createPanelInServer({
    token: 'test-token',
    onMessage: (text) => received.push(text),
    ...options,
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}/say`;
  return { server, url, received };
}

const auth = { 'x-panel-token': 'test-token' };

test('没 token / token 不对都拒绝', async () => {
  const { server, url, received } = await start();
  try {
    const none = await fetch(url, { method: 'POST', body: '{"text":"在吗"}' });
    assert.equal(none.status, 401);
    const wrong = await fetch(url, {
      method: 'POST',
      headers: { 'x-panel-token': 'nope' },
      body: '{"text":"在吗"}',
    });
    assert.equal(wrong.status, 401);
    assert.deepEqual(received, []);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('正确 token + 文本 → 202 并转给 Agent', async () => {
  const { server, url, received } = await start();
  try {
    const ok = await fetch(url, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ text: '  在吗  ' }),
    });
    assert.equal(ok.status, 202);
    assert.deepEqual(received, ['在吗']);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('空文本、坏 JSON、超大 body 都拒绝', async () => {
  const { server, url, received } = await start({ maxBytes: 64 });
  try {
    const empty = await fetch(url, { method: 'POST', headers: auth, body: '{"text":"   "}' });
    assert.equal(empty.status, 400);

    const bad = await fetch(url, { method: 'POST', headers: auth, body: '{oops' });
    assert.equal(bad.status, 400);

    const big = await fetch(url, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ text: 'x'.repeat(200) }),
    });
    assert.equal(big.status, 413);
    assert.deepEqual(received, []);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('别的路径 404', async () => {
  const { server, url } = await start();
  try {
    const get = await fetch(url);
    assert.equal(get.status, 404);
    const other = await fetch(url.replace('/say', '/nope'), { method: 'POST', headers: auth });
    assert.equal(other.status, 404);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
