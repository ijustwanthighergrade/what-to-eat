import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSegments, computeSpinDelta, indexAtRotation, truncateLabel } from '../js/wheel.js';
import { pickIndex } from '../js/pick.js';

test('扇形大小與權重成正比', () => {
  const segs = computeSegments([1, 3]);
  assert.deepEqual(segs, [{ start: 0, end: 90 }, { start: 90, end: 360 }]);
});

test('先抽籤、再轉到那一格：任何起始角度、任何落點，指針都停在被抽中的扇形', () => {
  const weights = [1, 0, 2, 0.5, 3];
  for (let i = 0; i < 3000; i++) {
    const index = pickIndex(weights, () => (i * 0.6180339887) % 1);
    const current = (i * 137.5) % 720 - 200;
    const jitter = ((i * 0.754877666) % 1) * 0.7 + 0.15;
    const delta = computeSpinDelta(current, weights, index, jitter, 4);
    assert.ok(delta >= 4 * 360 && delta < 5 * 360 + 1e-6);
    assert.equal(indexAtRotation(current + delta, weights), index);
  }
});

test('權重 0 的扇形不能被指定為停止位置', () => {
  assert.throws(() => computeSpinDelta(0, [1, 0, 1], 1), /不可能被選中/);
});

test('標籤過長截斷加 …', () => {
  assert.equal(truncateLabel('短', 8), '短');
  assert.equal(truncateLabel('一二三四五六七八', 8), '一二三四五六七八');
  assert.equal(truncateLabel('一二三四五六七八九', 8), '一二三四五六七…');
});
