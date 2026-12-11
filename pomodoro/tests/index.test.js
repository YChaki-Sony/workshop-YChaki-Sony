import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('../web/', import.meta.url));
const html = readFileSync(`${webRoot}index.html`, 'utf8');
const css = readFileSync(`${webRoot}styles.css`, 'utf8');

const attributeValues = (name) =>
  [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map((match) => match[1]);

// 段階 2 以降で app.js から書き換える要素
const scriptTargetIds = [
  'phase-label',
  'gauge',
  'time-display',
  'start-button',
  'reset-button',
  'completed-count',
  'focus-time',
  'notice',
  'notice-message',
  'notice-action',
  'announcer',
];

test('ページの言語と文字コード、ビューポートが設定されている', () => {
  assert.match(html, /<html lang="ja">/);
  assert.match(html, /<meta charset="utf-8">/);
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
});

test('読み込むスタイルシートとスクリプトが web/ に存在する', () => {
  const localReferences = [...attributeValues('href'), ...attributeValues('src')].filter(
    (reference) => !/^[a-z]+:|^\/\//i.test(reference),
  );

  assert.deepEqual(localReferences.sort(), ['js/app.js', 'styles.css']);
  for (const reference of localReferences) {
    assert.ok(existsSync(`${webRoot}${reference}`), `${reference} が存在しない`);
  }
});

test('スクリプトを ES モジュールとして読み込む', () => {
  assert.match(html, /<script type="module" src="js\/app\.js"><\/script>/);
});

test('スクリプトから操作する要素の ID がそろっていて、重複しない', () => {
  const ids = attributeValues('id');

  assert.equal(new Set(ids).size, ids.length, `重複した ID がある: ${ids}`);
  for (const id of scriptTargetIds) {
    assert.ok(ids.includes(id), `id="${id}" がない`);
  }
});

test('初期表示は開始前の作業フェーズを表す', () => {
  assert.match(html, /id="phase-label">作業中</);
  assert.match(html, /id="time-display"[^>]*>25:00</);
  assert.match(html, /id="gauge"[^>]*style="--remaining-ratio: 1"/);
});

test('ボタンはすべて type="button" を持つ', () => {
  const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map((match) => match[0]);

  assert.equal(buttons.length, 3);
  for (const button of buttons) {
    assert.match(button, /\stype="button"/);
  }
});

test('aria-labelledby が存在する ID を参照している', () => {
  const ids = new Set(attributeValues('id'));

  for (const reference of attributeValues('aria-labelledby')) {
    assert.ok(ids.has(reference), `aria-labelledby="${reference}" の参照先がない`);
  }
});

test('装飾用のゲージは読み上げの対象外になっている', () => {
  assert.match(html, /<svg class="gauge-ring"[^>]*aria-hidden="true"/);
});

test('HTML で使うクラスがすべて CSS に定義されている', () => {
  const classNames = new Set(attributeValues('class').flatMap((value) => value.split(/\s+/)));

  for (const className of classNames) {
    assert.match(css, new RegExp(`\\.${className}(?![\\w-])`), `.${className} が styles.css にない`);
  }
});

test('ゲージの描画量を --remaining-ratio で制御する', () => {
  assert.match(css, /\.gauge-progress\s*\{[^}]*stroke-dashoffset:\s*calc\(100 \* \(1 - var\(--remaining-ratio\)\)\)/);
  // stroke-dasharray: 100 と組み合わせるため、円の長さを 100 に正規化している
  assert.match(html, /class="gauge-progress"[^>]*pathLength="100"/);
});

test('通知欄は初期状態で非表示で、表示時に読み上げられる', () => {
  assert.match(html, /<div class="notice" id="notice" role="alert" hidden>/);
  // [hidden] より display の指定が優先されないようにしている
  assert.match(css, /\.notice\[hidden\]/);
});

test('初期表示の進捗は 0 件', () => {
  assert.match(html, /id="completed-count">0</);
  assert.match(html, /id="focus-time">0分</);
});

test('状態の変化を読み上げる領域があり、画面には表示しない', () => {
  assert.match(html, /<p class="visually-hidden" id="announcer" aria-live="polite"><\/p>/);
});

test('毎秒変わる残り時間は読み上げ領域にしない', () => {
  assert.doesNotMatch(html, /id="time-display"[^>]*aria-live/);
  assert.match(html, /id="time-display" role="timer"/);
});

test('キーボード操作時のフォーカスを表示する', () => {
  assert.match(css, /\.button:focus-visible\s*\{[^}]*outline:/);
});

test('幅の狭い画面向けの指定がある', () => {
  assert.match(css, /@media \(max-width: 360px\)/);
});
