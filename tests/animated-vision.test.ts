import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { AnimatedVision } from '../src/adapters/vision/animated.js';

test('动图拆帧后按顺序描述', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-anim-test-'));
  const file = join(dir, 'a.gif');
  await writeFile(file, Buffer.from('GIF89a' + 'x'.repeat(30)));
  let cleaned = false;
  const inner = {
    describe: async (images: readonly { file?: string }[]) => `描述 ${images[0]?.file ?? ''}`,
  };
  const vision = new AnimatedVision(inner, {
    extract: async () => ({
      frames: [join(dir, '1.png'), join(dir, '2.png')],
      durationSeconds: 1.2,
      cleanup: async () => { cleaned = true; },
    }),
  });
  const text = await vision.describe([{ file }]);
  assert.ok(text.includes('动图 2 帧'));
  assert.ok(text.includes('第1帧'));
  assert.ok(text.includes('第2帧'));
  assert.equal(cleaned, true);
});
