import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseConsolidated, selectEpisodes, dedupeFacts } from '../src/memory/consolidate.js';
import type { MemoryRecord } from '../src/core/types.js';

test('合并结果只接受合法 fact/preference', () => {
  const facts = parseConsolidated('```json\n[{"kind":"fact","text":"主人住在南京"},{"kind":"bad","text":"x"},{"kind":"preference","text":"喜欢猫"}]\n```');
  assert.deepEqual(facts, [
    { kind: 'fact', text: '主人住在南京' },
    { kind: 'preference', text: '喜欢猫' },
  ]);
});

test('未合并 episode 会被选中，已处理的不再选', () => {
  const base = {
    v: 1 as const, kind: 'episode' as const, tags: [], weight: 0.5, source: 't',
    status: 'active' as const, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
  };
  const records: MemoryRecord[] = [
    { ...base, id: 'a', text: 'A' },
    { ...base, id: 'b', text: 'B' },
  ];
  assert.deepEqual(selectEpisodes(records, ['a']).map((r) => r.id), ['b']);
  assert.equal(dedupeFacts([{ kind: 'fact', text: 'A' }], records).length, 0);
});
