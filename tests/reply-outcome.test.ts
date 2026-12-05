import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatOutcomeReport, summarizeOutcomes } from '../src/app/outcome-report.js';
import type { ReplyOutcome } from '../src/app/reply-outcome.js';
import {
  JsonlOutcomeStore,
  ReplyOutcomeTracker,
  decideConfidence,
  overlapScore,
  tokens,
} from '../src/app/reply-outcome.js';

function fakeClock(start = 1_000_000) {
  let at = start;
  return {
    now: () => new Date(at),
    advance(ms: number) {
      at += ms;
    },
    set(ms: number) {
      at = ms;
    },
  };
}

function memorySink() {
  const written: ReplyOutcome[] = [];
  return {
    written,
    sink: {
      append: async (record: ReplyOutcome) => {
        written.push(record);
      },
    },
  };
}

test('没人接：结算成 none，延迟为 null', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 60_000 });

  tracker.recordSent('g1', 'group', '今天好热啊');
  clock.advance(60_000);
  await tracker.sweep();

  assert.equal(written.length, 1);
  const record = written[0];
  assert.ok(record !== undefined);
  assert.equal(record.confidence, 'none');
  assert.equal(record.replies, 0);
  assert.equal(record.latencyMs, null);
  assert.equal(tracker.pendingCount(), 0);
});

test('60 秒内接话且话题重叠：high', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 300_000 });

  tracker.recordSent('g1', 'group', '今天好热啊，空调开几度');
  clock.advance(10_000);
  tracker.observe('g1', '空调我一般开二十六度');
  clock.advance(300_000);
  await tracker.sweep();

  const record = written[0];
  assert.ok(record !== undefined);
  assert.equal(record.replies, 1);
  assert.equal(record.latencyMs, 10_000);
  assert.equal(record.confidence, 'high');
});

test('60 秒内接话但话题不重叠：medium', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 300_000 });

  tracker.recordSent('g1', 'group', '今天好热啊');
  clock.advance(20_000);
  tracker.observe('g1', '有人看到我钥匙了吗');
  clock.advance(300_000);
  await tracker.sweep();

  const record = written[0];
  assert.ok(record !== undefined);
  assert.equal(record.confidence, 'medium');
});

test('超过 60 秒才接：low', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 300_000 });

  tracker.recordSent('g1', 'group', '今天好热啊');
  clock.advance(180_000);
  tracker.observe('g1', '确实热');
  clock.advance(300_000);
  await tracker.sweep();

  const record = written[0];
  assert.ok(record !== undefined);
  assert.equal(record.confidence, 'low');
});

test('窗口外的消息不算接话', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 60_000 });

  tracker.recordSent('g1', 'group', '今天好热啊');
  clock.advance(90_000);
  tracker.observe('g1', '好热');
  clock.advance(60_000);
  await tracker.sweep();

  const record = written[0];
  assert.ok(record !== undefined);
  assert.equal(record.replies, 0);
  assert.equal(record.confidence, 'none');
});

test('同一会话连发两条：前一条先被结算', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 300_000 });

  tracker.recordSent('g1', 'group', '第一句');
  clock.advance(5_000);
  tracker.observe('g1', '接一句');
  clock.advance(5_000);
  tracker.recordSent('g1', 'group', '第二句');
  clock.advance(300_000);
  await tracker.sweep();

  assert.equal(written.length, 2);
  assert.equal(written[0]?.replies, 1);
  assert.equal(written[1]?.replies, 0);
});

test('不同会话互不干扰', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 60_000 });

  tracker.recordSent('g1', 'group', '一句');
  tracker.recordSent('p1', 'private', '另一句');
  clock.advance(10_000);
  tracker.observe('p1', '回了私聊');
  clock.advance(120_000);
  await tracker.sweep();

  const byChat = new Map(written.map((item) => [item.chatId, item]));
  assert.equal(byChat.get('g1')?.replies, 0);
  assert.equal(byChat.get('p1')?.replies, 1);
});

test('话题重叠：共享一个中文二元组就算', () => {
  assert.ok(overlapScore('今天好热啊', '今天好热') >= 1);
  assert.equal(overlapScore('今天好热', '明天吃啥'), 0);
  assert.ok(tokens('hello world').has('hello'));
});

test('置信度边界：59 秒算快，61 秒算慢', () => {
  assert.equal(decideConfidence({ replies: 1, latencyMs: 59_000, overlap: 1, fastMs: 60_000 }), 'high');
  assert.equal(decideConfidence({ replies: 1, latencyMs: 61_000, overlap: 1, fastMs: 60_000 }), 'low');
  assert.equal(decideConfidence({ replies: 0, latencyMs: null, overlap: 0, fastMs: 60_000 }), 'none');
});

test('报表：汇总比例、置信度、按会话和小时', () => {
  const make = (over: Partial<ReplyOutcome>): ReplyOutcome => ({
    v: 1,
    at: '2026-12-03T12:05:00.000Z',
    chatId: 'g1',
    chatType: 'group',
    sentAt: '2026-12-03T12:00:00.000Z',
    latencyMs: null,
    replies: 0,
    mentionCount: 0,
    confidence: 'none',
    sentPreview: 'x',
    ...over,
  });
  const report = summarizeOutcomes([
    make({ replies: 1, latencyMs: 10_000, confidence: 'high' }),
    make({ replies: 0, confidence: 'none' }),
    make({ chatId: 'p1', chatType: 'private', replies: 1, latencyMs: 30_000, confidence: 'medium' }),
  ]);

  assert.equal(report.total, 3);
  assert.equal(report.replied, 2);
  assert.equal(report.byConfidence.high, 1);
  assert.equal(report.byConfidence.none, 1);
  assert.equal(report.medianLatencyMs, 20_000);
  assert.equal(report.byChat[0]?.chatId, 'g1');
  assert.equal(report.byChat[0]?.total, 2);
  assert.match(formatOutcomeReport(report), /被接 66\.7%/u);
});

test('JSONL sink 会真正落盘', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-outcome-'));
  const file = join(dir, 'outcomes.jsonl');
  try {
    const clock = fakeClock();
    const tracker = new ReplyOutcomeTracker({ clock, sink: new JsonlOutcomeStore(file), windowMs: 1_000 });
    tracker.recordSent('g1', 'group', '一句话');
    clock.advance(2_000);
    const records = await tracker.sweep();
    assert.equal(records.length, 1);
    const text = await readFile(file, 'utf8');
    assert.match(text, /"chatId":"g1"/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('sink 写盘失败不会抛给调用方，只记 dropped', async () => {
  const clock = fakeClock();
  const sink = {
    append: async () => {
      throw new Error('disk full');
    },
  };
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 1_000 });
  tracker.recordSent('g1', 'group', '一句话');
  clock.advance(2_000);
  const records = await tracker.sweep(); // 不应抛
  assert.equal(records.length, 1);
  assert.equal(tracker.droppedCount(), 1);
});

test('有 appendMany 时走批量，不再逐条写', async () => {
  const clock = fakeClock();
  let singleCalls = 0;
  let batchCalls = 0;
  let batchSize = 0;
  const sink = {
    append: async () => {
      singleCalls += 1;
    },
    appendMany: async (records: readonly unknown[]) => {
      batchCalls += 1;
      batchSize = records.length;
    },
  };
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 1_000 });
  tracker.recordSent('g1', 'group', '一');
  tracker.recordSent('g2', 'group', '二');
  tracker.recordSent('g3', 'group', '三');
  clock.advance(2_000);
  await tracker.sweep();
  assert.equal(batchCalls, 1);
  assert.equal(batchSize, 3);
  assert.equal(singleCalls, 0);
});

test('会话数超过上限时先结算最老的', async () => {
  const clock = fakeClock();
  const { sink, written } = memorySink();
  const tracker = new ReplyOutcomeTracker({ clock, sink, windowMs: 10_000, maxPending: 2 });
  tracker.recordSent('g1', 'group', '一');
  tracker.recordSent('g2', 'group', '二');
  tracker.recordSent('g3', 'group', '三');
  assert.equal(tracker.pendingCount(), 2);
  clock.advance(10_000);
  await tracker.sweep();
  const chats = written.map((item) => item.chatId).sort();
  assert.deepEqual(chats, ['g1', 'g2', 'g3']);
});
