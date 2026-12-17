// 付錢公平權重。純函式。

import { FAIR_WINDOW_DAYS } from './config.js';
import { isWithinDays } from './dates.js';

/** 某成員在最近 windowDays 天內付款幾次。payments: [{memberId, date}] */
export function countRecentPayments(memberId, payments, today, windowDays = FAIR_WINDOW_DAYS) {
  let k = 0;
  for (const p of payments) {
    if (p && p.memberId === memberId && isWithinDays(p.date, today, windowDays)) k++;
  }
  return k;
}

/**
 * 公平權重：w = 1 / (1 + k)，k = 最近 windowDays 天的付款次數。
 * fair=false 時每人權重都是 1。
 */
export function fairWeights(memberIds, payments, today, { fair = true, windowDays = FAIR_WINDOW_DAYS } = {}) {
  return memberIds.map((id) => {
    if (!fair) return 1;
    return 1 / (1 + countRecentPayments(id, payments, today, windowDays));
  });
}

/** 把權重換成百分比（總和 100）。 */
export function weightPercents(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return weights.map(() => 0);
  return weights.map((w) => (w / total) * 100);
}
