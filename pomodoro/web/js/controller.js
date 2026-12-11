// 画面制御のうち DOM に依存しない部分。状態の保持・保存・通知の管理を行う。

import { DEFAULT_SETTINGS, createInitialState, transition } from './timer.js';
import { describeChange, primaryAction, timerView } from './view.js';
import { formatFocusTime, summarizeProgress, toDayKey } from './progress.js';
import { STORAGE_KEY, parseSnapshot, saveSnapshot, serializeState } from './storage.js';

export const NOTICES = {
  corrupt: {
    kind: 'corrupt',
    message: '保存データが壊れているため読み込めませんでした。破棄するまで、状態は保存されません。',
    action: { type: 'discard', label: '保存データを破棄' },
  },
  unsupportedVersion: {
    kind: 'unsupportedVersion',
    message: '保存データの形式に対応していないため読み込めませんでした。破棄するまで、状態は保存されません。',
    action: { type: 'discard', label: '保存データを破棄' },
  },
  unavailable: {
    kind: 'unavailable',
    message: 'ブラウザーの保存領域を利用できないため、状態は保存されません。',
    action: null,
  },
  saveFailed: {
    kind: 'saveFailed',
    message: '状態を保存できませんでした。再読み込みすると、直前の変更が失われる可能性があります。',
    action: null,
  },
  externalChange: {
    kind: 'externalChange',
    message: '別のタブで状態が変更されました。表示を最新にするため、ページを再読み込みしてください。',
    action: { type: 'reload', label: '再読み込み' },
  },
};

export function createController({
  storage,
  now = () => Date.now(),
  newSessionId = () =>
    crypto.randomUUID?.() ??
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join(''),
  dayKeyOf = toDayKey,
  settings = DEFAULT_SETTINGS,
}) {
  let state;
  let notice = null;
  // 読み込めなかった保存データを黙って上書きしないためのフラグ
  let canSave = true;
  // 別のタブで状態が変わったら、古い状態で上書きしないよう操作を止める
  let locked = false;
  // 読み上げ用の通知。同じ文でも再度読み上げられるよう、連番を付ける
  let announcement = { id: 0, text: '' };

  let lastSnapshot;
  let loaded;
  try {
    lastSnapshot = storage.getItem(STORAGE_KEY);
    loaded = parseSnapshot(lastSnapshot);
  } catch {
    loaded = { ok: false, reason: 'unavailable' };
  }
  if (loaded.ok) {
    state = loaded.state;
  } else {
    state = createInitialState(settings);
    if (loaded.reason !== 'empty') {
      canSave = false;
      notice = NOTICES[loaded.reason];
    }
  }

  function persist() {
    if (!canSave) return;
    const result = saveSnapshot(storage, state);
    if (!result.ok) {
      notice = NOTICES.saveFailed;
    } else {
      lastSnapshot = serializeState(state);
      if (notice === NOTICES.saveFailed) notice = null;
    }
  }

  function snapshotUnchanged() {
    try {
      if (storage.getItem(STORAGE_KEY) === lastSnapshot) return true;
      locked = true;
      notice = NOTICES.externalChange;
    } catch {
      notice = NOTICES.saveFailed;
    }
    return false;
  }

  // 状態が変わったときだけ保存する
  function update(action) {
    if (locked) return false;
    const next = transition(state, action, now(), settings);
    if (next === state) return false;
    if (canSave && !snapshotUnchanged()) return false;
    const text = describeChange(state, next);
    if (text !== null) announcement = { id: announcement.id + 1, text };
    state = next;
    persist();
    return true;
  }

  // 復元した時点で終了時刻を過ぎていれば、ここで完了させる
  update({ type: 'tick' });

  return {
    getState: () => state,

    pressPrimary() {
      const type = primaryAction(state.status);
      return update(type === 'start' ? { type, sessionId: newSessionId() } : { type });
    },

    reset: () => update({ type: 'reset' }),

    // 定期更新とタブ復帰時に呼ぶ。終了時刻を過ぎていれば完了させる。
    tick: () => update({ type: 'tick' }),

    // 読み込めなかった保存データを、現在の状態で上書きして保存を再開する
    discardSavedData() {
      if (locked) return;
      if (!snapshotUnchanged()) return;
      canSave = true;
      notice = null;
      persist();
    },

    // 別のタブでストレージが変更されたときに呼ぶ（key が null のときは全消去）
    handleStorageChange(key) {
      if (key !== STORAGE_KEY && key !== null) return;
      locked = true;
      notice = NOTICES.externalChange;
    },

    getView() {
      const nowMs = now();
      const progress = summarizeProgress(state.history, dayKeyOf(nowMs), dayKeyOf);
      return {
        ...timerView(state, nowMs),
        completedCount: String(progress.completedCount),
        focusTime: formatFocusTime(progress.focusMs),
        notice,
        locked,
        announcement,
      };
    },
  };
}
