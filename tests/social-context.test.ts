import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RelationStore } from '../src/app/relations.js';
import { buildSocialContext } from '../src/app/social-context.js';
import type { Message } from '../src/core/types.js';

const message: Message = {
  v: 1,
  id: 'm1',
  channel: 'mock',
  chatType: 'group',
  chatId: '1000000003',
  senderId: '1000000004',
  text: '你闭嘴',
  mentions: [],
  at: '2026-12-06T12:00:00+08:00',
};

test('social context：场合 + 熟悉度 + 隐私边界', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-social-'));
  const relations = new RelationStore(join(dir, 'relations.json'));
  await relations.seed([{ chatId: '1000000003', familiarity: 0.5 }]);
  const now = new Date('2026-12-06T12:00:00+08:00');
  const social = await buildSocialContext({
    message,
    now,
    lines: [
      { at: now.getTime() - 20_000, who: 'a', text: '你闭嘴' },
      { at: now.getTime() - 10_000, who: 'b', text: '你有病吧' },
      { at: now.getTime(), who: '1000000004', text: '你闭嘴' },
    ],
    relations,
  });
  assert.equal(social.occasion, 'argument');
  assert.equal(social.groupFamiliarity, 0.5);
  assert.equal(social.sensitive, false);

  const sensitive = await buildSocialContext({
    message: { ...message, text: '你主人住哪' },
    now,
    lines: [],
  });
  assert.equal(sensitive.sensitive, true);
  await rm(dir, { recursive: true, force: true });
});
