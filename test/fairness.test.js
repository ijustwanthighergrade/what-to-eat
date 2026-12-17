import test from 'node:test';
import assert from 'node:assert/strict';
import { countRecentPayments, fairWeights, weightPercents } from '../js/fairness.js';

const TODAY = '2026-12-16';

test('沒付過 = 權重 1', () => {
  assert.deepEqual(fairWeights(['a', 'b'], [], TODAY), [1, 1]);
});

test('付過 1 次 = 0.5，2 次 = 1/3', () => {
  const pays = [{ memberId: 'a', date: '2026-12-15' }];
  assert.deepEqual(fairWeights(['a', 'b'], pays, TODAY), [0.5, 1]);
  const pays2 = [...pays, { memberId: 'a', date: TODAY }];
  assert.equal(fairWeights(['a'], pays2, TODAY)[0], 1 / 3);
});

test('14 天外不算（差 13 天算、差 14 天不算）', () => {
  const in13 = [{ memberId: 'a', date: '2026-12-03' }]; // 差 13 天
  const out14 = [{ memberId: 'a', date: '2026-12-02' }]; // 差 14 天
  assert.equal(countRecentPayments('a', in13, TODAY), 1);
  assert.equal(countRecentPayments('a', out14, TODAY), 0);
  assert.deepEqual(fairWeights(['a'], out14, TODAY), [1]);
});

test('只算該成員自己的付款', () => {
  const pays = [{ memberId: 'b', date: TODAY }];
  assert.deepEqual(fairWeights(['a', 'b'], pays, TODAY), [1, 0.5]);
});

test('公平模式關閉時每人權重 1', () => {
  const pays = [{ memberId: 'a', date: TODAY }, { memberId: 'a', date: TODAY }];
  assert.deepEqual(fairWeights(['a', 'b'], pays, TODAY, { fair: false }), [1, 1]);
});

test('weightPercents 總和 100', () => {
  const p = weightPercents([0.5, 1, 1]);
  assert.ok(Math.abs(p.reduce((a, b) => a + b, 0) - 100) < 1e-9);
  assert.equal(p[0], 20);
});
