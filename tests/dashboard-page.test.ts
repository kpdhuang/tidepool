import assert from 'node:assert/strict';
import { test } from 'node:test';

test('内联脚本必须是合法 JS（防止模板字符串吞掉反斜杠）', async () => {
  const { PAGE_HTML } = await import('../src/dashboard/page.js');
  const js = PAGE_HTML.split('<script>')[1]?.split('</script>')[0] ?? '';
  assert.ok(js.length > 1000);
  assert.doesNotThrow(() => new Function(js));
});
