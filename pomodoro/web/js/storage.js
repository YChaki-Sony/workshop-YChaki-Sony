// 保存データの検証と読み書き。ストレージは引数で受け取る（本番は localStorage）。

export const STORAGE_KEY = 'pomodoro-timer';
export const SCHEMA_VERSION = 1;

const PHASES = new Set(['work', 'shortBreak', 'longBreak']);
const STATUSES = new Set(['idle', 'running', 'paused']);

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isTime = (value) => Number.isFinite(value) && value >= 0;
const isPositive = (value) => Number.isFinite(value) && value > 0;

function isValidHistoryEntry(entry) {
  return (
    isObject(entry) &&
    typeof entry.sessionId === 'string' &&
    isTime(entry.completedAt) &&
    isPositive(entry.durationMs)
  );
}

export function isValidState(state) {
  if (!isObject(state)) return false;
  if (!PHASES.has(state.phase) || !STATUSES.has(state.status)) return false;
  if (!isPositive(state.durationMs)) return false;
  if (!isTime(state.remainingMs) || state.remainingMs > state.durationMs) return false;
  if (!Number.isInteger(state.completedWorkCount) || state.completedWorkCount < 0) return false;
  if (!Array.isArray(state.history) || !state.history.every(isValidHistoryEntry)) return false;

  if (state.status === 'running') {
    return isTime(state.endsAt) && typeof state.sessionId === 'string';
  }
  if (state.status === 'paused') {
    return state.endsAt === null && typeof state.sessionId === 'string';
  }
  return state.endsAt === null && state.sessionId === null;
}

export function serializeState(state) {
  return JSON.stringify({ version: SCHEMA_VERSION, state });
}

// 読み込み結果。失敗時は reason で「未保存」「破損」「未対応のバージョン」を区別する。
export function parseSnapshot(text) {
  if (text === null || text === undefined) return { ok: false, reason: 'empty' };

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'corrupt' };
  }

  if (!isObject(data) || !Number.isInteger(data.version)) return { ok: false, reason: 'corrupt' };
  if (data.version !== SCHEMA_VERSION) {
    return { ok: false, reason: 'unsupportedVersion', version: data.version };
  }
  if (!isValidState(data.state)) return { ok: false, reason: 'corrupt' };
  return { ok: true, state: data.state };
}

export function loadSnapshot(storage) {
  let text;
  try {
    text = storage.getItem(STORAGE_KEY);
  } catch (error) {
    return { ok: false, reason: 'unavailable', error };
  }
  return parseSnapshot(text);
}

export function saveSnapshot(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, serializeState(state));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}
