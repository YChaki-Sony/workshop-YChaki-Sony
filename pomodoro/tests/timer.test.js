import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MINUTE_MS,
  createInitialState,
  getRemainingMs,
  nextPhase,
  transition,
} from '../web/js/timer.js';

const T0 = Date.UTC(2026, 11, 11, 1, 0, 0);
const WORK_MS = 25 * MINUTE_MS;

const start = (state, nowMs = T0, sessionId = 's1') =>
  transition(state, { type: 'start', sessionId }, nowMs);

describe('初期状態', () => {
  test('開始前の作業 25 分', () => {
    const state = createInitialState();

    assert.equal(state.phase, 'work');
    assert.equal(state.status, 'idle');
    assert.equal(state.durationMs, WORK_MS);
    assert.equal(getRemainingMs(state, T0), WORK_MS);
  });
});

describe('開始', () => {
  test('終了予定時刻を設定して実行中になる', () => {
    const state = start(createInitialState());

    assert.equal(state.status, 'running');
    assert.equal(state.endsAt, T0 + WORK_MS);
    assert.equal(state.sessionId, 's1');
  });

  test('残り時間は終了予定時刻から算出する', () => {
    const state = start(createInitialState());

    assert.equal(getRemainingMs(state, T0 + 10_000), WORK_MS - 10_000);
    assert.equal(getRemainingMs(state, T0 + WORK_MS + 5_000), 0);
  });

  test('実行中に開始しても状態は変わらない', () => {
    const running = start(createInitialState());

    assert.equal(start(running, T0 + 1_000, 's2'), running);
  });
});

describe('一時停止と再開', () => {
  test('一時停止すると残り時間が確定する', () => {
    const paused = transition(start(createInitialState()), { type: 'pause' }, T0 + 60_000);

    assert.equal(paused.status, 'paused');
    assert.equal(paused.remainingMs, WORK_MS - 60_000);
    assert.equal(paused.endsAt, null);
  });

  test('一時停止中は時刻が進んでも残り時間が減らない', () => {
    const paused = transition(start(createInitialState()), { type: 'pause' }, T0 + 60_000);

    assert.equal(getRemainingMs(paused, T0 + 10 * MINUTE_MS), WORK_MS - 60_000);
  });

  test('再開すると残り時間をもとに終了予定時刻を設定し直す', () => {
    const paused = transition(start(createInitialState()), { type: 'pause' }, T0 + 60_000);
    const resumed = transition(paused, { type: 'resume' }, T0 + 10 * MINUTE_MS);

    assert.equal(resumed.status, 'running');
    assert.equal(resumed.endsAt, T0 + 10 * MINUTE_MS + WORK_MS - 60_000);
    assert.equal(resumed.sessionId, 's1');
  });

  test('開始前の一時停止・再開は無視する', () => {
    const idle = createInitialState();

    assert.equal(transition(idle, { type: 'pause' }, T0), idle);
    assert.equal(transition(idle, { type: 'resume' }, T0), idle);
  });
});

describe('リセット', () => {
  test('実行中にリセットすると現在のフェーズの開始前に戻る', () => {
    const reset = transition(start(createInitialState()), { type: 'reset' }, T0 + 60_000);

    assert.equal(reset.phase, 'work');
    assert.equal(reset.status, 'idle');
    assert.equal(reset.remainingMs, WORK_MS);
    assert.equal(reset.endsAt, null);
    assert.equal(reset.sessionId, null);
  });

  test('一時停止中もリセットできる', () => {
    const paused = transition(start(createInitialState()), { type: 'pause' }, T0 + 60_000);

    assert.equal(transition(paused, { type: 'reset' }, T0).remainingMs, WORK_MS);
  });

  test('開始前のリセットは状態を変えない', () => {
    const idle = createInitialState();

    assert.equal(transition(idle, { type: 'reset' }, T0), idle);
  });
});

test('未知の操作はエラーになる', () => {
  assert.throws(() => transition(createInitialState(), { type: 'unknown' }, T0), /unknown action/);
});

test('元の状態オブジェクトを書き換えない', () => {
  const idle = Object.freeze(createInitialState());

  assert.doesNotThrow(() => start(idle));
});

// 作業を開始して終了時刻まで進めた状態を返す
const completeWork = (state, startAt, sessionId) => {
  const running = start(state, startAt, sessionId);
  return transition(running, { type: 'tick' }, running.endsAt);
};

describe('完了の判定', () => {
  test('終了の直前は完了しない', () => {
    const running = start(createInitialState());

    assert.equal(transition(running, { type: 'tick' }, T0 + WORK_MS - 1), running);
  });

  test('終了時刻ちょうどで完了し、短い休憩の開始前になる', () => {
    const done = completeWork(createInitialState(), T0, 's1');

    assert.equal(done.phase, 'shortBreak');
    assert.equal(done.status, 'idle');
    assert.equal(done.remainingMs, 5 * MINUTE_MS);
    assert.equal(done.durationMs, 5 * MINUTE_MS);
    assert.equal(done.endsAt, null);
    assert.equal(done.sessionId, null);
  });

  test('作業の完了を履歴に 1 件記録する（完了時刻は終了予定時刻）', () => {
    const done = completeWork(createInitialState(), T0, 's1');

    assert.deepEqual(done.history, [{ sessionId: 's1', completedAt: T0 + WORK_MS, durationMs: WORK_MS }]);
    assert.equal(done.completedWorkCount, 1);
  });

  test('完了の後に何度更新しても、履歴は増えず次のフェーズも自動で始まらない', () => {
    const done = completeWork(createInitialState(), T0, 's1');
    const later = transition(done, { type: 'tick' }, T0 + 3 * WORK_MS);

    assert.equal(later, done);
    assert.equal(later.history.length, 1);
    assert.equal(later.status, 'idle');
  });

  test('すでに記録済みのセッションは重複して記録しない', () => {
    const running = start(createInitialState());
    const stale = {
      ...running,
      completedWorkCount: 1,
      history: [{ sessionId: 's1', completedAt: T0 + WORK_MS, durationMs: WORK_MS }],
    };
    const done = transition(stale, { type: 'tick' }, T0 + WORK_MS);

    assert.equal(done.history.length, 1);
    assert.equal(done.completedWorkCount, 1);
  });

  test('休憩の完了は履歴に記録しない', () => {
    const breakIdle = completeWork(createInitialState(), T0, 's1');
    const breakDone = completeWork(breakIdle, T0 + WORK_MS, 'b1');

    assert.equal(breakDone.phase, 'work');
    assert.equal(breakDone.history.length, 1);
    assert.equal(breakDone.completedWorkCount, 1);
  });

  test('終了時刻を過ぎてからのリセットでも、先に完了を記録する', () => {
    const running = start(createInitialState());
    const reset = transition(running, { type: 'reset' }, T0 + WORK_MS + 1_000);

    assert.equal(reset.phase, 'shortBreak');
    assert.equal(reset.history.length, 1);
  });

  test('終了時刻を過ぎてからの一時停止は、完了として扱う', () => {
    const running = start(createInitialState());
    const paused = transition(running, { type: 'pause' }, T0 + WORK_MS);

    assert.equal(paused.status, 'idle');
    assert.equal(paused.phase, 'shortBreak');
  });

  test('一時停止中は終了時刻を過ぎても完了しない', () => {
    const paused = transition(start(createInitialState()), { type: 'pause' }, T0 + 1_000);

    assert.equal(transition(paused, { type: 'tick' }, T0 + 10 * WORK_MS), paused);
  });

  test('途中でリセットした作業は履歴に記録しない', () => {
    const reset = transition(start(createInitialState()), { type: 'reset' }, T0 + WORK_MS - 1);

    assert.deepEqual(reset.history, []);
    assert.equal(reset.phase, 'work');
  });
});

describe('フェーズの順番', () => {
  test('作業 4 回ごとに長い休憩、それ以外は短い休憩', () => {
    let state = createInitialState();
    let now = T0;
    const phases = [];

    for (let i = 0; i < 10; i += 1) {
      state = completeWork(state, now, `s${i}`);
      now += 60 * MINUTE_MS;
      phases.push(state.phase);
    }

    assert.deepEqual(phases, [
      'shortBreak', 'work', 'shortBreak', 'work', 'shortBreak', 'work', 'longBreak', 'work', 'shortBreak', 'work',
    ]);
  });

  test('長い休憩は 15 分', () => {
    let state = createInitialState();
    for (let i = 0; i < 7; i += 1) state = completeWork(state, T0 + i * 60 * MINUTE_MS, `s${i}`);

    assert.equal(state.phase, 'longBreak');
    assert.equal(state.remainingMs, 15 * MINUTE_MS);
  });

  test('nextPhase は完了回数から次のフェーズを決める', () => {
    assert.equal(nextPhase('work', 1), 'shortBreak');
    assert.equal(nextPhase('work', 4), 'longBreak');
    assert.equal(nextPhase('work', 8), 'longBreak');
    assert.equal(nextPhase('shortBreak', 1), 'work');
    assert.equal(nextPhase('longBreak', 4), 'work');
  });

  test('設定を渡すと時間と長い休憩の間隔を変えられる', () => {
    const settings = { workMs: 1_000, shortBreakMs: 200, longBreakMs: 500, longBreakInterval: 2 };
    let state = createInitialState(settings);
    const run = (s, at, id) => {
      const running = transition(s, { type: 'start', sessionId: id }, at, settings);
      return transition(running, { type: 'tick' }, running.endsAt, settings);
    };

    state = run(state, T0, 'a');
    assert.equal(state.remainingMs, 200);
    state = run(run(state, T0 + 10_000, 'b'), T0 + 20_000, 'c');
    assert.equal(state.phase, 'longBreak');
    assert.equal(state.remainingMs, 500);
  });
});
