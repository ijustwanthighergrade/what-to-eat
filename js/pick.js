// 依權重抽籤。純函式（rand 可注入，方便測試）。

/** 用 crypto.getRandomValues 產生 [0,1) 的亂數（32 位元精度）。 */
export function randomUnit() {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0] / 4294967296;
}

/**
 * 依權重回傳被選中的索引 0..n-1。
 * 權重必須是有限非負數、總和 > 0，否則丟錯。權重為 0 的選項永遠不會被選中。
 * rand 必須回傳 [0,1) 的有限數，否則丟錯。
 */
export function pickIndex(weights, rand = randomUnit) {
  if (!Array.isArray(weights) || weights.length === 0) {
    throw new Error('weights 必須是非空陣列');
  }
  let total = 0;
  for (const w of weights) {
    if (typeof w !== 'number' || !Number.isFinite(w) || w < 0) {
      throw new Error('每個權重都必須是有限的非負數');
    }
    total += w;
  }
  if (!(total > 0)) throw new Error('權重總和必須大於 0');

  const r = rand();
  if (typeof r !== 'number' || !Number.isFinite(r) || r < 0 || r >= 1) {
    throw new Error('rand() 必須回傳 [0,1) 的數字');
  }

  const target = r * total;
  let cum = 0;
  let lastPositive = -1;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] > 0) {
      lastPositive = i;
      cum += weights[i];
      if (target < cum) return i;
    }
  }
  // 浮點誤差導致 target 剛好落在總和邊緣時，落在最後一個有權重的選項。
  return lastPositive;
}
