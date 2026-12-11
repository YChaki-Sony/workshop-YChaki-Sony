// テスト用のストレージ。localStorage と同じ getItem / setItem を持つ。
export class MemoryStorage {
  constructor(initial = {}) {
    this.items = new Map(Object.entries(initial));
    this.failWrites = false;
    this.writes = 0;
  }

  getItem(key) {
    return this.items.has(key) ? this.items.get(key) : null;
  }

  setItem(key, value) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.writes += 1;
    this.items.set(key, String(value));
  }
}

export class UnavailableStorage {
  getItem() {
    throw new Error('SecurityError');
  }

  setItem() {
    throw new Error('SecurityError');
  }
}

// 手動で進められる時計
export function createClock(startMs) {
  let current = startMs;
  const now = () => current;
  now.advance = (ms) => {
    current += ms;
  };
  now.set = (ms) => {
    current = ms;
  };
  return now;
}
