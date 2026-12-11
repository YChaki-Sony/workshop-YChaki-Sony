import { createController } from './controller.js';

const elements = {
  phase: document.getElementById('phase-label'),
  gauge: document.getElementById('gauge'),
  time: document.getElementById('time-display'),
  start: document.getElementById('start-button'),
  reset: document.getElementById('reset-button'),
  completedCount: document.getElementById('completed-count'),
  focusTime: document.getElementById('focus-time'),
  notice: document.getElementById('notice'),
  noticeMessage: document.getElementById('notice-message'),
  noticeAction: document.getElementById('notice-action'),
  announcer: document.getElementById('announcer'),
};

// プライバシー設定などで localStorage へのアクセス自体が例外になる場合がある
function getStorage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const controller = createController({ storage: getStorage() });

// 同じ値の書き込みを避け、読み上げや再描画を不要に発生させない
function setText(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function renderNotice(notice) {
  elements.notice.hidden = notice === null;
  if (notice === null) return;
  setText(elements.noticeMessage, notice.message);
  elements.noticeAction.hidden = notice.action === null;
  if (notice.action !== null) {
    setText(elements.noticeAction, notice.action.label);
    elements.noticeAction.dataset.action = notice.action.type;
  }
}

let lastAnnouncementId = 0;

function render() {
  const view = controller.getView();
  setText(elements.phase, view.phaseLabel);
  setText(elements.time, view.timeText);
  elements.gauge.style.setProperty('--remaining-ratio', String(view.ratio));
  setText(elements.start, view.primaryLabel);
  setText(elements.completedCount, view.completedCount);
  setText(elements.focusTime, view.focusTime);
  elements.start.disabled = view.locked;
  elements.reset.disabled = view.locked;
  renderNotice(view.notice);

  if (view.announcement.id !== lastAnnouncementId) {
    lastAnnouncementId = view.announcement.id;
    elements.announcer.textContent = view.announcement.text;
  }
}

elements.start.addEventListener('click', () => {
  controller.pressPrimary();
  render();
});
elements.reset.addEventListener('click', () => {
  controller.reset();
  render();
});
elements.noticeAction.addEventListener('click', () => {
  if (elements.noticeAction.dataset.action === 'reload') {
    window.location.reload();
    return;
  }
  controller.discardSavedData();
  render();
});

// バックグラウンドのタブではタイマーが間引かれるため、戻ったときに再計算する
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  controller.tick();
  render();
});

window.addEventListener('storage', (event) => {
  if (event.storageArea !== getStorage()) return;
  controller.handleStorageChange(event.key);
  render();
});

// 表示の更新と完了判定のきっかけとしてだけ使う（時間の計算は終了予定時刻から行う）
setInterval(() => {
  controller.tick();
  render();
}, 250);
render();
