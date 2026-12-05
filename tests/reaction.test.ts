import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { noteCuriosityReaction } from '../src/interest/reaction.js';
import { loadProfile } from '../src/interest/profile.js';
import { saveState } from '../src/interest/state.js';

test('好奇心消息后的回复会学习兴趣', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-reaction-'));
  const statePath = join(dir, 'state.json');
  const profilePath = join(dir, 'interests.json');
  const now = new Date('2026-12-01T10:00:00.000Z');
  await saveState({
    v: 1,
    date: '2026-12-01',
    sentToday: 1,
    lastSentAt: now.toISOString(),
    seen: [],
    lastItem: { id: 'BV1', title: '猫', url: 'https://x', source: 'bilibili', category: '猫' },
  }, statePath);
  assert.equal(await noteCuriosityReaction('这个好看', { statePath, profilePath, now }), true);
  assert.ok((await loadProfile(profilePath)).likes.includes('猫'));
  await rm(dir, { recursive: true, force: true });
});
