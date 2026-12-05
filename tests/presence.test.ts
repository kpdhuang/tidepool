import assert from 'node:assert/strict';
import { mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_SCHEDULE } from '../src/app/schedule.js';
import { DEFAULT_PRESENCE, Presence, riskPaused } from '../src/app/presence.js';
import type { ClockPort } from '../src/ports/clock.js';

class MutableClock implements ClockPort {
  constructor(private current: Date) {}
  now(): Date {
    return this.current;
  }
  set(iso: string): void {
    this.current = new Date(iso);
  }
}

/** 上海时间转 UTC 的 ISO 字符串 */
function sh(iso: string): string {
  return new Date(`${iso}+08:00`).toISOString();
}

function makePresence(options: {
  clock: MutableClock;
  apply?: (status: number) => Promise<void>;
  paused?: () => Promise<boolean>;
}) {
  const applied: number[] = [];
  const presence = new Presence({
    clock: options.clock,
    schedule: DEFAULT_SCHEDULE,
    config: DEFAULT_PRESENCE,
    paused: options.paused ?? (async () => false),
    apply:
      options.apply ??
      (async (status) => {
        applied.push(status);
      }),
  });
  return { presence, applied };
}

test('在线状态映射：睡觉隐身、上班离开、其余在线', () => {
  const cases: Array<[string, number]> = [
    ['2026-12-01T06:00:00', DEFAULT_PRESENCE.invisible], // 睡着
    ['2026-12-01T08:00:00', DEFAULT_PRESENCE.online], // 刚醒
    ['2026-12-01T10:00:00', DEFAULT_PRESENCE.away], // 上班
    ['2026-12-01T12:30:00', DEFAULT_PRESENCE.online], // 午休
    ['2026-12-01T15:00:00', DEFAULT_PRESENCE.away], // 下午上班
    ['2026-12-01T20:00:00', DEFAULT_PRESENCE.online], // 晚上
    ['2026-12-01T23:45:00', DEFAULT_PRESENCE.invisible], // 睡了
  ];
  for (const [time, expected] of cases) {
    const clock = new MutableClock(new Date(sh(time)));
    const { presence } = makePresence({ clock });
    assert.equal(presence.target(), expected, `${time} 应该是 ${expected}`);
  }
});

test('切换一次后不重复下发', async () => {
  const clock = new MutableClock(new Date(sh('2026-12-01T10:00:00')));
  const { presence, applied } = makePresence({ clock });

  assert.equal(await presence.sync(), DEFAULT_PRESENCE.away);
  assert.equal(await presence.sync(), undefined, '状态没变不该重复调用');
  assert.deepEqual(applied, [DEFAULT_PRESENCE.away]);
});

test('防抖：短时间内来回切只认第一次', async () => {
  const clock = new MutableClock(new Date(sh('2026-12-01T11:59:00')));
  const { presence, applied } = makePresence({ clock });

  await presence.sync(); // work_am → away
  clock.set(sh('2026-12-01T12:01:00')); // 两分钟后进入午休
  assert.equal(await presence.sync(), undefined, '10 分钟内不许再切');
  assert.deepEqual(applied, [DEFAULT_PRESENCE.away]);

  clock.set(sh('2026-12-01T12:30:00')); // 过了防抖窗口
  assert.equal(await presence.sync(), DEFAULT_PRESENCE.online);
});

test('应用失败不当成已生效，下轮会重试', async () => {
  const clock = new MutableClock(new Date(sh('2026-12-01T10:00:00')));
  let attempts = 0;
  const { presence } = makePresence({
    clock,
    apply: async () => {
      attempts += 1;
      throw new Error('未连接');
    },
  });

  assert.equal(await presence.sync(), undefined);
  assert.equal(await presence.sync(), undefined);
  assert.equal(attempts, 2, '失败后没有记录 lastApplied，应该重试');
});

test('风控暂停时不动账号状态', async () => {
  const clock = new MutableClock(new Date(sh('2026-12-01T10:00:00')));
  const { presence, applied } = makePresence({ clock, paused: async () => true });
  assert.equal(await presence.sync(), undefined);
  assert.deepEqual(applied, []);
});

test('风控标记按新鲜度判断', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-presence-'));
  const flag = join(dir, 'qq-risk-controlled');
  const now = new Date('2026-12-01T10:00:00.000Z');

  assert.equal(await riskPaused(dir, now), false, '没有标记就是没暂停');

  await writeFile(flag, '');
  assert.equal(await riskPaused(dir, now), true, '刚写的标记应算暂停');

  const old = new Date(now.getTime() - 7 * 3_600_000);
  await utimes(flag, old, old);
  assert.equal(await riskPaused(dir, now), false, '超过 6 小时的标记不再算');
});
