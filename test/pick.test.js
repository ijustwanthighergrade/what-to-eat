import test from 'node:test';
import assert from 'node:assert/strict';
import { pickIndex, randomUnit } from '../js/pick.js';

test('rand=0 選到第一個有權重的選項', () => {
  assert.equal(pickIndex([1, 1, 1], () => 0), 0);
  assert.equal(pickIndex([0, 1, 1], () => 0), 1); // 第 0 個權重為 0，不能中
});

test('rand 接近 1 選到最後一個有權重的選項', () => {
  const almostOne = 1 - Number.EPSILON / 2; // 小於 1 的最大 double
  assert.equal(pickIndex([1, 1, 1], () => almostOne), 2);
  assert.equal(pickIndex([1, 1, 0], () => almostOne), 1); // 最後一個權重 0，不能中
});

test('權重邊界：rand 剛好在分界點', () => {
  // 權重 [1,1] 總和 2；rand=0.5 → target=1，剛好是第 0 格的結尾，屬於第 1 格 [1,2)
  assert.equal(pickIndex([1, 1], () => 0.5), 1);
  assert.equal(pickIndex([1, 1], () => 0.4999999), 0);
});

test('權重為 0 的選項永遠不會被選中（掃過很多 rand）', () => {
  const w = [0, 3, 0, 1, 0];
  for (let i = 0; i < 2000; i++) {
    const idx = pickIndex(w, () => i / 2000);
    assert.ok(idx === 1 || idx === 3, `不該選到 ${idx}`);
  }
  for (let i = 0; i < 2000; i++) {
    const idx = pickIndex(w); // 真亂數
    assert.ok(idx === 1 || idx === 3);
  }
});

test('非法輸入丟錯', () => {
  assert.throws(() => pickIndex([]), /非空陣列/);
  assert.throws(() => pickIndex('abc'), /非空陣列/);
  assert.throws(() => pickIndex([1, -1]), /非負/);
  assert.throws(() => pickIndex([1, NaN]), /非負/);
  assert.throws(() => pickIndex([1, Infinity]), /非負/);
  assert.throws(() => pickIndex([1, '2']), /非負/);
  assert.throws(() => pickIndex([0, 0]), /大於 0/);
  assert.throws(() => pickIndex([1, 2], () => 1), /\[0,1\)/);
  assert.throws(() => pickIndex([1, 2], () => -0.1), /\[0,1\)/);
  assert.throws(() => pickIndex([1, 2], () => NaN), /\[0,1\)/);
});

test('randomUnit 落在 [0,1)', () => {
  for (let i = 0; i < 1000; i++) {
    const r = randomUnit();
    assert.ok(r >= 0 && r < 1);
  }
});

test('10 萬次抽籤的分布符合權重比例（絕對誤差容許 0.01）', () => {
  const weights = [1, 2, 3, 0, 4];
  const total = 10;
  const N = 100000;
  const counts = new Array(weights.length).fill(0);
  for (let i = 0; i < N; i++) counts[pickIndex(weights)]++;
  assert.equal(counts[3], 0);
  weights.forEach((w, i) => {
    const expected = w / total;
    const actual = counts[i] / N;
    // 標準差最大約 sqrt(0.25/100000)=0.0016，0.01 約 6 個標準差，幾乎不會誤報。
    assert.ok(Math.abs(actual - expected) < 0.01, `index ${i}：期望 ${expected}，實際 ${actual}`);
  });
});
