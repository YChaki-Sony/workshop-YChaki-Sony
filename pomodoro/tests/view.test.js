import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MINUTE_MS, createInitialState, transition } from '../web/js/timer.js';
import {
  formatTime,
  phaseLabel,
  primaryAction,
  primaryButtonLabel,
  remainingRatio,
  describeChange,
  timerView,
} from '../web/js/view.js';

const T0 = Date.UTC(2026, 11, 11, 1, 0, 0);

describe('formatTime', () => {
  const cases = [
    [25 * MINUTE_MS, '25:00'],
    [24 * MINUTE_MS + 59_001, '25:00'],
    [24 * MINUTE_MS + 59_000, '24:59'],
    [61_000, '01:01'],
    [1_000, '00:01'],
    [1, '00:01'],
    [0, '00:00'],
    [-500, '00:00'],
    [100 * MINUTE_MS, '100:00'],
  ];

  for (const [ms, expected] of cases) {
    test(`${ms}ms は ${expected}`, () => {
      assert.equal(formatTime(ms), expected);
    });
  }
});

describe('remainingRatio', () => {
  test('満了前は 1、終了時は 0', () => {
    assert.equal(remainingRatio(25 * MINUTE_MS, 25 * MINUTE_MS), 1);
    assert.equal(remainingRatio(0, 25 * MINUTE_MS), 0);
  });

  test('途中は残りの割合', () => {
    assert.equal(remainingRatio(15 * MINUTE_MS, 25 * MINUTE_MS), 0.6);
  });

  test('範囲外の値は 0〜1 に収める', () => {
    assert.equal(remainingRatio(-1, 100), 0);
    assert.equal(remainingRatio(200, 100), 1);
    assert.equal(remainingRatio(10, 0), 0);
  });
});

describe('ラベル', () => {
  test('フェーズごとの表示', () => {
    assert.equal(phaseLabel({ phase: 'work', status: 'idle' }), '作業中');
    assert.equal(phaseLabel({ phase: 'shortBreak', status: 'running' }), '休憩中');
    assert.equal(phaseLabel({ phase: 'longBreak', status: 'idle' }), '長い休憩中');
  });

  test('一時停止中は文字でも分かるようにする', () => {
    assert.equal(phaseLabel({ phase: 'work', status: 'paused' }), '作業中（一時停止中）');
  });

  test('主ボタンの表示と操作は状態に対応する', () => {
    assert.deepEqual(
      ['idle', 'running', 'paused'].map((s) => [primaryButtonLabel(s), primaryAction(s)]),
      [
        ['開始', 'start'],
        ['一時停止', 'pause'],
        ['再開', 'resume'],
      ],
    );
  });
});

describe('timerView', () => {
  test('数字とゲージは同じ残り時間から計算する', () => {
    const running = transition(createInitialState(), { type: 'start', sessionId: 's1' }, T0);
    const view = timerView(running, T0 + 10 * MINUTE_MS);

    assert.deepEqual(view, {
      phaseLabel: '作業中',
      timeText: '15:00',
      ratio: 0.6,
      primaryLabel: '一時停止',
    });
  });

  test('終了時刻を過ぎても 00:00 とゲージ 0 で止まる', () => {
    const running = transition(createInitialState(), { type: 'start', sessionId: 's1' }, T0);
    const view = timerView(running, T0 + 30 * MINUTE_MS);

    assert.equal(view.timeText, '00:00');
    assert.equal(view.ratio, 0);
  });
});

describe('describeChange', () => {
  const idle = createInitialState();
  const running = transition(idle, { type: 'start', sessionId: 's1' }, T0);
  const paused = transition(running, { type: 'pause' }, T0 + 1_000);
  const resumed = transition(paused, { type: 'resume' }, T0 + 2_000);
  const reset = transition(running, { type: 'reset' }, T0 + 1_000);
  const completed = transition(running, { type: 'tick' }, running.endsAt);
  const breakRunning = transition(completed, { type: 'start', sessionId: 'b1' }, running.endsAt);

  const cases = [
    ['開始', idle, running, '作業を開始しました。'],
    ['休憩の開始', completed, breakRunning, '休憩を開始しました。'],
    ['一時停止', running, paused, '一時停止しました。'],
    ['再開', paused, resumed, '再開しました。'],
    ['リセット', running, reset, 'リセットしました。'],
    ['一時停止中のリセット', paused, transition(paused, { type: 'reset' }, T0), 'リセットしました。'],
    ['完了', running, completed, '作業が終わりました。次は休憩です。'],
    ['休憩の完了', breakRunning, transition(breakRunning, { type: 'tick' }, breakRunning.endsAt), '休憩が終わりました。次は作業です。'],
    ['変化なし', running, running, null],
  ];

  for (const [name, prev, next, expected] of cases) {
    test(name, () => {
      assert.equal(describeChange(prev, next), expected);
    });
  }

  test('長い休憩への切り替え', () => {
    const prev = { ...running, completedWorkCount: 3 };
    const next = transition(prev, { type: 'tick' }, running.endsAt);

    assert.equal(describeChange(prev, next), '作業が終わりました。次は長い休憩です。');
  });
});
