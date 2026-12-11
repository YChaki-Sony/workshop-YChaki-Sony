import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { MINUTE_MS, createInitialState, transition } from '../web/js/timer.js';
import { STORAGE_KEY, loadSnapshot, saveSnapshot } from '../web/js/storage.js';
import { toDayKey } from '../web/js/progress.js';
import { NOTICES, createController } from '../web/js/controller.js';
import { MemoryStorage, UnavailableStorage, createClock } from './helpers.js';

const T0 = Date.parse('2026-12-11T10:00:00+09:00');
const WORK_MS = 25 * MINUTE_MS;
const jstDayKey = (ms) => toDayKey(ms, () => 9 * 60);

function setup({ storage = new MemoryStorage(), at = T0 } = {}) {
  const now = createClock(at);
  let counter = 0;
  const controller = createController({
    storage,
    now,
    newSessionId: () => `s${(counter += 1)}`,
    dayKeyOf: jstDayKey,
  });
  return { controller, storage, now };
}

describe('起動', () => {
  test('保存データがなければ初期状態で始まり、何も書き込まない', () => {
    const { controller, storage } = setup();

    assert.deepEqual(controller.getState(), createInitialState());
    assert.equal(storage.writes, 0);
    assert.equal(controller.getView().notice, null);
  });

  test('実行中の状態を復元し、終了予定時刻から残り時間を求める', () => {
    const storage = new MemoryStorage();
    const running = transition(createInitialState(), { type: 'start', sessionId: 'x' }, T0);
    saveSnapshot(storage, running);

    const { controller } = setup({ storage, at: T0 + 10 * MINUTE_MS });

    assert.equal(controller.getState().status, 'running');
    assert.equal(controller.getView().timeText, '15:00');
  });

  test('閉じている間に終了していれば、復元時に完了を記録して保存する', () => {
    const storage = new MemoryStorage();
    saveSnapshot(storage, transition(createInitialState(), { type: 'start', sessionId: 'x' }, T0));

    const { controller } = setup({ storage, at: T0 + 2 * WORK_MS });

    assert.equal(controller.getState().phase, 'shortBreak');
    assert.equal(controller.getView().completedCount, '1');
    assert.equal(loadSnapshot(storage).state.history.length, 1);
  });

  test('壊れた保存データは上書きせず、通知する', () => {
    const storage = new MemoryStorage({ [STORAGE_KEY]: '{broken' });
    const { controller } = setup({ storage });

    controller.pressPrimary();

    assert.equal(controller.getView().notice, NOTICES.corrupt);
    assert.equal(storage.getItem(STORAGE_KEY), '{broken');
  });

  test('未対応のバージョンは上書きせず、通知する', () => {
    const text = JSON.stringify({ version: 2, state: {} });
    const storage = new MemoryStorage({ [STORAGE_KEY]: text });
    const { controller } = setup({ storage });

    controller.pressPrimary();

    assert.equal(controller.getView().notice, NOTICES.unsupportedVersion);
    assert.equal(storage.getItem(STORAGE_KEY), text);
  });

  test('保存データを破棄すると、現在の状態で上書きして通知を消す', () => {
    const storage = new MemoryStorage({ [STORAGE_KEY]: '{broken' });
    const { controller } = setup({ storage });
    controller.pressPrimary();

    controller.discardSavedData();

    assert.equal(controller.getView().notice, null);
    assert.equal(controller.getState().status, 'running');
    assert.deepEqual(loadSnapshot(storage), { ok: true, state: controller.getState() });
  });

  test('破棄した後は、状態の変化を再び保存する', () => {
    const storage = new MemoryStorage({ [STORAGE_KEY]: '{broken' });
    const { controller } = setup({ storage });
    controller.discardSavedData();

    controller.pressPrimary();

    assert.equal(loadSnapshot(storage).state.status, 'running');
  });

  test('ストレージを利用できなくてもタイマーは動く', () => {
    const { controller } = setup({ storage: new UnavailableStorage() });

    assert.equal(controller.pressPrimary(), true);
    assert.equal(controller.getState().status, 'running');
    assert.equal(controller.getView().notice, NOTICES.unavailable);
  });
});

describe('保存', () => {
  test('状態が変わったときだけ保存する', () => {
    const { controller, storage, now } = setup();

    controller.pressPrimary();
    assert.equal(storage.writes, 1);

    now.advance(1_000);
    controller.tick();
    controller.tick();
    assert.equal(storage.writes, 1);

    controller.pressPrimary();
    assert.equal(storage.writes, 2);
    assert.equal(loadSnapshot(storage).state.status, 'paused');
  });

  test('再読み込みすると、保存した状態と進捗が残る', () => {
    const first = setup();
    first.controller.pressPrimary();
    first.now.advance(WORK_MS);
    first.controller.tick();

    const second = setup({ storage: first.storage, at: first.now() });

    assert.deepEqual(second.controller.getState(), first.controller.getState());
    assert.equal(second.controller.getView().completedCount, '1');
    assert.equal(second.controller.getView().focusTime, '25分');
  });

  test('書き込みに失敗したら通知し、成功したら通知を消す', () => {
    const { controller, storage } = setup();

    storage.failWrites = true;
    controller.pressPrimary();
    assert.equal(controller.getView().notice, NOTICES.saveFailed);
    assert.equal(controller.getState().status, 'running');

    storage.failWrites = false;
    controller.pressPrimary();
    assert.equal(controller.getView().notice, null);
  });
});

describe('操作', () => {
  test('主ボタンで開始・一時停止・再開を切り替え、開始時に新しいセッションを割り当てる', () => {
    const { controller, now } = setup();

    controller.pressPrimary();
    assert.equal(controller.getState().sessionId, 's1');
    now.advance(MINUTE_MS);
    controller.pressPrimary();
    assert.equal(controller.getView().primaryLabel, '再開');
    controller.pressPrimary();
    assert.equal(controller.getView().primaryLabel, '一時停止');
    assert.equal(controller.getState().sessionId, 's1');
  });

  test('今日の進捗を表示用の文字列で返す', () => {
    const { controller, now } = setup();
    for (let i = 0; i < 4; i += 1) {
      controller.pressPrimary();
      now.advance(WORK_MS);
      controller.tick();
      controller.pressPrimary();
      now.advance(5 * MINUTE_MS);
      controller.tick();
    }

    const view = controller.getView();
    assert.equal(view.completedCount, '4');
    assert.equal(view.focusTime, '1時間40分');
  });
});

describe('タブへの復帰', () => {
  test('バックグラウンドの間に終了していれば、復帰時の更新で完了を記録する', () => {
    const { controller, now } = setup();
    controller.pressPrimary();

    now.advance(WORK_MS + 3 * MINUTE_MS);
    controller.tick();

    assert.equal(controller.getState().phase, 'shortBreak');
    assert.equal(controller.getState().status, 'idle');
    assert.equal(controller.getView().completedCount, '1');
    assert.equal(controller.getState().history[0].completedAt, T0 + WORK_MS);
  });

  test('日をまたいだ作業は、終了予定時刻の日に計上する', () => {
    const { controller, now } = setup({ at: Date.parse('2026-12-11T23:50:00+09:00') });
    controller.pressPrimary();

    now.set(Date.parse('2026-12-12T08:00:00+09:00'));
    controller.tick();

    const [entry] = controller.getState().history;
    assert.equal(jstDayKey(entry.completedAt), '2026-12-12');
    assert.equal(controller.getView().completedCount, '1');
  });

  test('終了予定が前日なら、翌日の進捗には含めない', () => {
    const { controller, now } = setup({ at: Date.parse('2026-12-11T23:00:00+09:00') });
    controller.pressPrimary();

    now.set(Date.parse('2026-12-12T08:00:00+09:00'));
    controller.tick();

    assert.equal(controller.getState().history.length, 1);
    assert.equal(jstDayKey(controller.getState().history[0].completedAt), '2026-12-11');
    assert.equal(controller.getView().completedCount, '0');
    assert.equal(controller.getView().focusTime, '0分');
  });
});

describe('別のタブでの変更', () => {
  test('イベント受信前に復帰しても、別タブの一時停止を上書きしない', () => {
    const first = setup();
    first.controller.pressPrimary();
    const second = setup({ storage: first.storage });
    second.now.advance(MINUTE_MS);
    second.controller.pressPrimary();
    const paused = first.storage.getItem(STORAGE_KEY);
    const writes = first.storage.writes;

    first.now.advance(2 * WORK_MS);
    assert.equal(first.controller.tick(), false);

    assert.equal(first.storage.getItem(STORAGE_KEY), paused);
    assert.equal(first.storage.writes, writes);
    assert.equal(first.controller.getState().history.length, 0);
    assert.equal(first.controller.getView().locked, true);
    assert.equal(first.controller.getView().notice, NOTICES.externalChange);
  });

  test('未保存の状態から別タブが保存した場合も上書きしない', () => {
    const first = setup();
    const second = setup({ storage: first.storage });
    second.controller.pressPrimary();
    const saved = first.storage.getItem(STORAGE_KEY);

    assert.equal(first.controller.pressPrimary(), false);
    assert.equal(first.storage.getItem(STORAGE_KEY), saved);
    assert.equal(first.controller.getState().status, 'idle');
    assert.equal(first.controller.getView().locked, true);
  });

  test('読み込んだ状態が別タブで削除された場合も上書きしない', () => {
    const storage = new MemoryStorage();
    saveSnapshot(storage, transition(createInitialState(), { type: 'start', sessionId: 'x' }, T0));
    const { controller, now } = setup({ storage });
    storage.items.delete(STORAGE_KEY);

    now.advance(WORK_MS);
    assert.equal(controller.tick(), false);
    assert.equal(storage.getItem(STORAGE_KEY), null);
    assert.equal(controller.getState().history.length, 0);
    assert.equal(controller.getView().notice, NOTICES.externalChange);
  });

  test('保存前の読み込みに失敗した場合、状態を変更せず再試行できる', () => {
    const { controller, storage } = setup();
    const getItem = storage.getItem.bind(storage);
    storage.getItem = () => { throw new Error('SecurityError'); };

    assert.equal(controller.pressPrimary(), false);
    assert.equal(controller.getState().status, 'idle');
    assert.equal(controller.getView().notice, NOTICES.saveFailed);
    assert.equal(storage.writes, 0);

    storage.getItem = getItem;
    assert.equal(controller.pressPrimary(), true);
    assert.equal(controller.getView().notice, null);
  });

  test('破損データが別タブで変更された場合、破棄して上書きしない', () => {
    const storage = new MemoryStorage({ [STORAGE_KEY]: '{broken' });
    const { controller } = setup({ storage });
    storage.setItem(STORAGE_KEY, 'changed');

    controller.discardSavedData();

    assert.equal(storage.getItem(STORAGE_KEY), 'changed');
    assert.equal(controller.getView().locked, true);
    assert.equal(controller.getView().notice, NOTICES.externalChange);
  });

  test('同じキーが変更されたら操作を止めて、再読み込みを案内する', () => {
    const { controller, storage } = setup();
    controller.pressPrimary();
    const writes = storage.writes;

    controller.handleStorageChange(STORAGE_KEY);

    const view = controller.getView();
    assert.equal(view.locked, true);
    assert.equal(view.notice, NOTICES.externalChange);
    assert.equal(view.notice.action.type, 'reload');
    assert.equal(controller.pressPrimary(), false);
    assert.equal(controller.reset(), false);
    controller.discardSavedData();
    assert.equal(storage.writes, writes);
    assert.equal(controller.getState().status, 'running');
  });

  test('ストレージ全体が消去されたときも検出する', () => {
    const { controller } = setup();

    controller.handleStorageChange(null);

    assert.equal(controller.getView().locked, true);
  });

  test('関係のないキーの変更は無視する', () => {
    const { controller } = setup();

    controller.handleStorageChange('other-app');

    assert.equal(controller.getView().locked, false);
    assert.equal(controller.getView().notice, null);
  });

  test('停止した後は、終了時刻を過ぎても完了を記録しない（別のタブの状態を優先する）', () => {
    const { controller, storage, now } = setup();
    controller.pressPrimary();
    controller.handleStorageChange(STORAGE_KEY);
    const writes = storage.writes;

    now.advance(2 * WORK_MS);
    controller.tick();

    assert.equal(storage.writes, writes);
    assert.equal(controller.getState().history.length, 0);
  });
});

describe('読み上げ通知', () => {
  test('開始・一時停止・完了のたびに新しい通知を出す', () => {
    const { controller, now } = setup();
    const texts = [];
    const record = () => texts.push(controller.getView().announcement);

    controller.pressPrimary();
    record();
    controller.pressPrimary();
    record();
    controller.pressPrimary();
    record();
    now.advance(WORK_MS);
    controller.tick();
    record();

    assert.deepEqual(
      texts.map((a) => a.text),
      ['作業を開始しました。', '一時停止しました。', '再開しました。', '作業が終わりました。次は休憩です。'],
    );
    assert.deepEqual(texts.map((a) => a.id), [1, 2, 3, 4]);
  });

  test('残り時間が減るだけでは通知しない', () => {
    const { controller, now } = setup();
    controller.pressPrimary();
    const before = controller.getView().announcement;

    now.advance(MINUTE_MS);
    controller.tick();

    assert.equal(controller.getView().announcement, before);
  });
});
