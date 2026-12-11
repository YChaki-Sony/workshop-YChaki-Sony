// 日付キーの生成と「今日の進捗」の集計。DOM・時計には依存しない。

const MINUTE_MS = 60_000;

// 実行環境のタイムゾーンでの UTC からのずれ（分）。夏時間を考慮して時刻ごとに求める。
export function localOffsetMinutes(epochMs) {
  return -new Date(epochMs).getTimezoneOffset();
}

// 指定した時刻の、利用者の地域での日付を "YYYY-MM-DD" で返す
export function toDayKey(epochMs, offsetMinutesOf = localOffsetMinutes) {
  const shifted = new Date(epochMs + offsetMinutesOf(epochMs) * MINUTE_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// 対象日に完了した作業の回数と、その作業時間の合計を返す
export function summarizeProgress(history, dayKey, dayKeyOf = toDayKey) {
  let completedCount = 0;
  let focusMs = 0;
  for (const entry of history) {
    if (dayKeyOf(entry.completedAt) !== dayKey) continue;
    completedCount += 1;
    focusMs += entry.durationMs;
  }
  return { completedCount, focusMs };
}

// 例：100 分 → "1時間40分"、120 分 → "2時間"、25 分 → "25分"
export function formatFocusTime(ms) {
  const totalMinutes = Math.floor(Math.max(0, ms) / MINUTE_MS);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}分`;
  if (minutes === 0) return `${hours}時間`;
  return `${hours}時間${minutes}分`;
}
