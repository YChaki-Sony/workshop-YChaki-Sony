// 状態から表示用の値を計算する。DOM には依存しない。

import { getRemainingMs } from './timer.js';

const PHASE_LABELS = {
  work: '作業中',
  shortBreak: '休憩中',
  longBreak: '長い休憩中',
};

const PRIMARY_BUTTON_LABELS = {
  idle: '開始',
  running: '一時停止',
  paused: '再開',
};

// 秒未満は切り上げる（開始直後は 25:00、残り 0.5 秒は 00:01 と表示する）
export function formatTime(ms) {
  const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function remainingRatio(remainingMs, durationMs) {
  if (durationMs <= 0) return 0;
  return Math.min(1, Math.max(0, remainingMs / durationMs));
}

export function phaseLabel(state) {
  const label = PHASE_LABELS[state.phase];
  return state.status === 'paused' ? `${label}（一時停止中）` : label;
}

export function primaryButtonLabel(status) {
  return PRIMARY_BUTTON_LABELS[status];
}

// 主ボタンを押したときに行う操作
export function primaryAction(status) {
  return { idle: 'start', running: 'pause', paused: 'resume' }[status];
}

export function timerView(state, nowMs) {
  const remainingMs = getRemainingMs(state, nowMs);
  return {
    phaseLabel: phaseLabel(state),
    timeText: formatTime(remainingMs),
    ratio: remainingRatio(remainingMs, state.durationMs),
    primaryLabel: primaryButtonLabel(state.status),
  };
}

const PHASE_NAMES = {
  work: '作業',
  shortBreak: '休憩',
  longBreak: '長い休憩',
};

// 状態の変化を読み上げ用の文にする。毎秒の残り時間は読み上げず、開始・停止・完了時だけ通知する。
export function describeChange(prev, next) {
  if (prev === next) return null;
  if (prev.phase !== next.phase) {
    return `${PHASE_NAMES[prev.phase]}が終わりました。次は${PHASE_NAMES[next.phase]}です。`;
  }
  if (prev.status === 'idle' && next.status === 'running') return `${PHASE_NAMES[next.phase]}を開始しました。`;
  if (prev.status === 'running' && next.status === 'paused') return '一時停止しました。';
  if (prev.status === 'paused' && next.status === 'running') return '再開しました。';
  if (next.status === 'idle') return 'リセットしました。';
  return null;
}
