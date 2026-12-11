import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MINUTE_MS, createInitialState, transition } from '../web/js/timer.js';
import { formatFocusTime, summarizeProgress, toDayKey } from '../web/js/progress.js';

const JST = () => 9 * 60;
const UTC = () => 0;
const jstDayKey = (ms) => toDayKey(ms, JST);
const WORK_MS = 25 * MINUTE_MS;

const entry = (sessionId, isoTime, durationMs = WORK_MS) => ({
  sessionId,
  completedAt: Date.parse(isoTime),
  durationMs,
});

describe('toDayKey', () => {
  test('タイムゾーンのずれを反映した日付を返す', () => {
    const ms = Date.parse('2026-12-10T15:30:00Z'); // 日本時間では 12/11 0:30

    assert.equal(toDayKey(ms, JST), '2026-12-11');
    assert.equal(toDayKey(ms, UTC), '2026-12-10');
  });

  test('日付が変わる境界', () => {
    assert.equal(jstDayKey(Date.parse('2026-12-11T23:59:59.999+09:00')), '2026-12-11');
    assert.equal(jstDayKey(Date.parse('2026-12-12T00:00:00+09:00')), '2026-12-12');
  });

  test('月や年をまたぐ日付も 0 埋めで返す', () => {
    assert.equal(jstDayKey(Date.parse('2026-12-31T23:00:00Z')), '2027-01-01');
    assert.equal(jstDayKey(Date.parse('2027-03-04T12:00:00+09:00')), '2027-03-04');
  });

  test('ずれは時刻ごとに求める（夏時間に対応できる）', () => {
    const calls = [];
    toDayKey(123, (ms) => {
      calls.push(ms);
      return 0;
    });

    assert.deepEqual(calls, [123]);
  });

  test('既定では実行環境のタイムゾーンを使う', () => {
    const now = Date.now();
    const local = new Date(now);
    const expected = `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;

    assert.equal(toDayKey(now), expected);
  });
});

describe('summarizeProgress', () => {
  const history = [
    entry('a', '2026-12-10T23:50:00+09:00'),
    entry('b', '2026-12-11T09:25:00+09:00'),
    entry('c', '2026-12-11T10:00:00+09:00'),
    entry('d', '2026-12-11T23:59:00+09:00', 30 * MINUTE_MS),
    entry('e', '2026-12-12T00:10:00+09:00'),
  ];

  test('対象日に完了した作業だけを数える', () => {
    assert.deepEqual(summarizeProgress(history, '2026-12-11', jstDayKey), {
      completedCount: 3,
      focusMs: 80 * MINUTE_MS,
    });
  });

  test('該当がなければ 0', () => {
    assert.deepEqual(summarizeProgress(history, '2026-12-20', jstDayKey), { completedCount: 0, focusMs: 0 });
    assert.deepEqual(summarizeProgress([], '2026-12-11', jstDayKey), { completedCount: 0, focusMs: 0 });
  });

  test('日をまたいだ作業は完了した日に計上する', () => {
    const startedYesterday = transition(
      createInitialState(),
      { type: 'start', sessionId: 'night' },
      Date.parse('2026-12-11T23:50:00+09:00'),
    );
    const done = transition(startedYesterday, { type: 'tick' }, startedYesterday.endsAt);

    assert.equal(summarizeProgress(done.history, '2026-12-11', jstDayKey).completedCount, 0);
    assert.equal(summarizeProgress(done.history, '2026-12-12', jstDayKey).completedCount, 1);
  });

  test('休憩は完了回数にも集中時間にも含まれない', () => {
    let state = createInitialState();
    let now = Date.parse('2026-12-11T09:00:00+09:00');
    for (let i = 0; i < 4; i += 1) {
      state = transition(state, { type: 'start', sessionId: `s${i}` }, now);
      now = state.endsAt;
      state = transition(state, { type: 'tick' }, now);
    }

    assert.deepEqual(summarizeProgress(state.history, '2026-12-11', jstDayKey), {
      completedCount: 2,
      focusMs: 50 * MINUTE_MS,
    });
  });
});

describe('formatFocusTime', () => {
  const cases = [
    [0, '0分'],
    [59_999, '0分'],
    [25 * MINUTE_MS, '25分'],
    [60 * MINUTE_MS, '1時間'],
    [100 * MINUTE_MS, '1時間40分'],
    [125 * MINUTE_MS + 59_000, '2時間5分'],
    [-MINUTE_MS, '0分'],
  ];

  for (const [ms, expected] of cases) {
    test(`${ms}ms は ${expected}`, () => {
      assert.equal(formatFocusTime(ms), expected);
    });
  }
});
