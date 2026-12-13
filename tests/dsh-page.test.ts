import assert from 'node:assert/strict';
import { test } from 'node:test';

test('DSH 包装页：iframe + 返回仪表盘', async () => {
  const { dshPage } = await import('../src/dashboard/page/dsh-page.js');
  const html = dshPage({ kiosk: false });
  assert.match(html, /<iframe id="frm"/);
  assert.match(html, /href="\/"/);
  assert.match(html, /api\/dsh\/url/);
});

test('DSH 包装页：kiosk 下返回时保留 kiosk 参数', async () => {
  const { dshPage } = await import('../src/dashboard/page/dsh-page.js');
  const html = dshPage({ kiosk: true });
  assert.match(html, /href="\/\?kiosk=1"/);
});
