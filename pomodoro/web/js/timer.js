// タイマーの状態遷移。DOM・時計・ストレージに依存しない純粋関数だけを置く。

export const MINUTE_MS = 60_000;

export const DEFAULT_SETTINGS = Object.freeze({
  workMs: 25 * MINUTE_MS,
  shortBreakMs: 5 * MINUTE_MS,
  longBreakMs: 15 * MINUTE_MS,
  longBreakInterval: 4,
});

export function durationOf(phase, settings = DEFAULT_SETTINGS) {
  switch (phase) {
    case 'work':
      return settings.workMs;
    case 'shortBreak':
      return settings.shortBreakMs;
    case 'longBreak':
      return settings.longBreakMs;
    default:
      throw new Error(`unknown phase: ${phase}`);
  }
}

export function createInitialState(settings = DEFAULT_SETTINGS) {
  return {
    phase: 'work',
    status: 'idle',
    durationMs: settings.workMs,
    remainingMs: settings.workMs,
    endsAt: null,
    sessionId: null,
    // 長い休憩の判定に使う、これまでに完了した作業の回数
    completedWorkCount: 0,
    // 完了した作業セッションの履歴（休憩は記録しない）
    history: [],
  };
}

export function getRemainingMs(state, nowMs) {
  if (state.status === 'running') {
    return Math.max(0, state.endsAt - nowMs);
  }
  return state.remainingMs;
}

export function isExpired(state, nowMs) {
  return state.status === 'running' && nowMs >= state.endsAt;
}

export function nextPhase(phase, completedWorkCount, settings = DEFAULT_SETTINGS) {
  if (phase !== 'work') return 'work';
  return completedWorkCount % settings.longBreakInterval === 0 ? 'longBreak' : 'shortBreak';
}

// 完了の記録と次のフェーズへの切り替えを 1 回の更新で行う。次のフェーズは自動で開始しない。
function completeSession(state, settings) {
  const alreadyRecorded = state.history.some((entry) => entry.sessionId === state.sessionId);
  const recordsWork = state.phase === 'work' && !alreadyRecorded;
  const completedWorkCount = state.completedWorkCount + (recordsWork ? 1 : 0);
  const history = recordsWork
    ? [
        ...state.history,
        {
          sessionId: state.sessionId,
          // タブ復帰が遅れても、完了時刻は終了予定時刻とする
          completedAt: state.endsAt,
          durationMs: state.durationMs,
        },
      ]
    : state.history;
  const phase = nextPhase(state.phase, completedWorkCount, settings);
  const durationMs = durationOf(phase, settings);

  return {
    ...state,
    phase,
    status: 'idle',
    durationMs,
    remainingMs: durationMs,
    endsAt: null,
    sessionId: null,
    completedWorkCount,
    history,
  };
}

// 状態・操作・現在時刻を受け取り、新しい状態を返す。変化がなければ同じオブジェクトを返す。
export function transition(state, action, nowMs, settings = DEFAULT_SETTINGS) {
  // どの操作でも、終了時刻を過ぎていれば先に完了させる（終了後のリセットで完了が失われないように）
  const settled = isExpired(state, nowMs) ? completeSession(state, settings) : state;
  return applyAction(settled, action, nowMs);
}

function applyAction(state, action, nowMs) {
  switch (action.type) {
    case 'start':
      if (state.status !== 'idle') return state;
      return {
        ...state,
        status: 'running',
        endsAt: nowMs + state.remainingMs,
        sessionId: action.sessionId ?? `session-${nowMs}`,
      };

    case 'pause':
      if (state.status !== 'running') return state;
      return {
        ...state,
        status: 'paused',
        remainingMs: getRemainingMs(state, nowMs),
        endsAt: null,
      };

    case 'resume':
      if (state.status !== 'paused') return state;
      return { ...state, status: 'running', endsAt: nowMs + state.remainingMs };

    case 'reset':
      if (state.status === 'idle' && state.remainingMs === state.durationMs) return state;
      return {
        ...state,
        status: 'idle',
        remainingMs: state.durationMs,
        endsAt: null,
        sessionId: null,
      };

    case 'tick':
      return state;

    default:
      throw new Error(`unknown action: ${action.type}`);
  }
}
