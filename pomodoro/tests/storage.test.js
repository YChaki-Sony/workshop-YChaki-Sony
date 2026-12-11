import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MINUTE_MS, createInitialState, transition } from '../web/js/timer.js';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  isValidState,
  loadSnapshot,
  parseSnapshot,
  saveSnapshot,
  serializeState,
} from '../web/js/storage.js';
import { MemoryStorage, UnavailableStorage } from './helpers.js';

const T0 = Date.UTC(2026, 11, 11, 1, 0, 0);

const states = () => {
  const idle = createInitialState();
  const running = transition(idle, { type: 'start', sessionId: 's1' }, T0);
  const paused = transition(running, { type: 'pause' }, T0 + MINUTE_MS);
  const completed = transition(running, { type: 'tick' }, running.endsAt);
  return { idle, running, paused, completed };
};

describe('保存と読み込み', () => {
  for (const [name, state] of Object.entries(states())) {
    test(`${name} の状態を保存して読み込むと元に戻る`, () => {
      const storage = new MemoryStorage();

      assert.deepEqual(saveSnapshot(storage, state), { ok: true });
      assert.deepEqual(loadSnapshot(storage), { ok: true, state });
    });
  }

  test('バージョンを付けて 1 つのキーに保存する', () => {
    const storage = new MemoryStorage();
    saveSnapshot(storage, states().idle);

    assert.deepEqual([...storage.items.keys()], [STORAGE_KEY]);
    assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).version, SCHEMA_VERSION);
  });
});

describe('読み込みの異常', () => {
  test('未保存', () => {
    assert.deepEqual(loadSnapshot(new MemoryStorage()), { ok: false, reason: 'empty' });
  });

  test('壊れた JSON', () => {
    const storage = new MemoryStorage({ [STORAGE_KEY]: '{"version":1,' });

    assert.deepEqual(loadSnapshot(storage), { ok: false, reason: 'corrupt' });
  });

  test('未対応のバージョン', () => {
    const text = JSON.stringify({ version: 99, state: states().idle });

    assert.deepEqual(parseSnapshot(text), { ok: false, reason: 'unsupportedVersion', version: 99 });
  });

  const corruptTexts = {
    'JSON が null': 'null',
    'JSON が配列': '[]',
    'バージョンがない': JSON.stringify({ state: createInitialState() }),
    'バージョンが文字列': JSON.stringify({ version: '1', state: createInitialState() }),
    '状態がない': JSON.stringify({ version: SCHEMA_VERSION }),
  };
  for (const [name, text] of Object.entries(corruptTexts)) {
    test(`形式が不正：${name}`, () => {
      assert.deepEqual(parseSnapshot(text), { ok: false, reason: 'corrupt' });
    });
  }

  test('ストレージを利用できない', () => {
    const result = loadSnapshot(new UnavailableStorage());

    assert.equal(result.ok, false);
    assert.equal(result.reason, 'unavailable');
  });

  test('ストレージが null', () => {
    assert.equal(loadSnapshot(null).reason, 'unavailable');
  });
});

describe('書き込みの失敗', () => {
  test('例外を投げずに失敗を返す', () => {
    const storage = new MemoryStorage();
    storage.failWrites = true;
    const result = saveSnapshot(storage, states().idle);

    assert.equal(result.ok, false);
    assert.match(result.error.message, /Quota/);
  });
});

describe('isValidState', () => {
  const { idle, running, paused } = states();
  const invalid = {
    '未知のフェーズ': { ...idle, phase: 'nap' },
    '未知の状態': { ...idle, status: 'done' },
    '時間が 0': { ...idle, durationMs: 0, remainingMs: 0 },
    '残り時間が全体より長い': { ...idle, remainingMs: idle.durationMs + 1 },
    '残り時間が負': { ...paused, remainingMs: -1 },
    '残り時間が数値でない': { ...idle, remainingMs: '1500000' },
    '実行中なのに終了予定時刻がない': { ...running, endsAt: null },
    '実行中なのにセッションがない': { ...running, sessionId: null },
    '一時停止中なのに終了予定時刻がある': { ...paused, endsAt: T0 },
    '開始前なのにセッションがある': { ...idle, sessionId: 's1' },
    '完了回数が負': { ...idle, completedWorkCount: -1 },
    '完了回数が小数': { ...idle, completedWorkCount: 1.5 },
    '履歴が配列でない': { ...idle, history: {} },
    '履歴の時刻が不正': { ...idle, history: [{ sessionId: 'a', completedAt: 'x', durationMs: 1 }] },
    '履歴の時間が 0': { ...idle, history: [{ sessionId: 'a', completedAt: T0, durationMs: 0 }] },
    '履歴にセッションがない': { ...idle, history: [{ completedAt: T0, durationMs: 1 }] },
  };

  for (const [name, state] of Object.entries(invalid)) {
    test(`不正：${name}`, () => {
      assert.equal(isValidState(state), false);
      assert.deepEqual(parseSnapshot(serializeState(state)), { ok: false, reason: 'corrupt' });
    });
  }

  test('正常な状態はすべて有効', () => {
    for (const state of Object.values(states())) assert.equal(isValidState(state), true);
  });
});
