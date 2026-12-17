// Canvas 轉盤。幾何計算是純函式（可測試）；繪製與動畫只在 createWheel 之後才碰 DOM。
//
// 約定：指針固定在最上方（12 點鐘方向）。扇形從 12 點鐘方向開始順時針排列。
// 轉盤順時針旋轉 rotationDeg 度後，指針指到的是「轉盤上」從起點算起的
// (-rotationDeg mod 360) 度的位置。

import { WHEEL_LABEL_MAX_CHARS } from './config.js';

const mod360 = (x) => ((x % 360) + 360) % 360;

/** 回傳每個扇形的起訖角度（度，從起點順時針）。權重 0 的扇形角度為 0。 */
export function computeSegments(weights) {
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  return weights.map((w) => {
    const start = (acc / total) * 360;
    acc += w;
    return { start, end: (acc / total) * 360 };
  });
}

/**
 * 算出要讓指針停在第 index 個扇形內需要旋轉的總角度（含額外轉的圈數）。
 * jitter ∈ [0,1)：停在扇形內的相對位置（0.5 = 正中央）。
 * 回傳的是「要增加的角度」，最終旋轉 = currentDeg + 回傳值。
 */
export function computeSpinDelta(currentDeg, weights, index, jitter = 0.5, spins = 5) {
  const segs = computeSegments(weights);
  const seg = segs[index];
  if (!seg || !(seg.end > seg.start)) throw new Error('這個選項的扇形大小為 0，不可能被選中');
  const j = Math.min(0.999, Math.max(0.001, jitter));
  const targetOnWheel = seg.start + (seg.end - seg.start) * j; // 轉盤上要對準指針的角度
  const finalMod = mod360(-targetOnWheel);
  const delta = mod360(finalMod - mod360(currentDeg));
  return spins * 360 + delta;
}

/** 轉盤旋轉 rotationDeg 後，指針指到哪個扇形。 */
export function indexAtRotation(rotationDeg, weights) {
  const onWheel = mod360(-rotationDeg);
  const segs = computeSegments(weights);
  for (let i = 0; i < segs.length; i++) {
    if (onWheel >= segs[i].start && onWheel < segs[i].end) return i;
  }
  return segs.length - 1;
}

/** 過長的標籤截斷加「…」。以字元（含中文）計算。 */
export function truncateLabel(text, max = WHEEL_LABEL_MAX_CHARS) {
  const chars = Array.from(String(text));
  if (chars.length <= max) return chars.join('');
  return `${chars.slice(0, max - 1).join('')}…`;
}

const COLORS = ['#f6b26b', '#93c47d', '#6fa8dc', '#e06666', '#8e7cc3', '#ffd966', '#76a5af', '#c27ba0', '#b6d7a8', '#f9cb9c'];

/**
 * 建立轉盤。items: [{label, weight}]。
 * spin(index) 讓動畫停在 index（結果由呼叫端先用 pickIndex 決定），回傳 Promise<index>。
 */
export function createWheel(canvas, { size = 320 } = {}) {
  const ctx = canvas.getContext('2d');
  const dpr = globalThis.devicePixelRatio || 1;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  canvas.style.width = '100%';
  canvas.style.maxWidth = `${size}px`;
  canvas.style.aspectRatio = '1 / 1';

  let items = [];
  let rotation = 0;
  let spinning = false;

  function draw() {
    const w = canvas.width;
    const cx = w / 2;
    const cy = w / 2;
    const radius = w / 2 - 14 * dpr;
    ctx.clearRect(0, 0, w, w);

    if (items.length === 0) {
      ctx.fillStyle = '#eee';
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#888';
      ctx.font = `${16 * dpr}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('尚無選項', cx, cy);
    } else {
      const weights = items.map((i) => i.weight);
      const segs = computeSegments(weights);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((rotation * Math.PI) / 180);
      segs.forEach((seg, i) => {
        if (!(seg.end > seg.start)) return;
        // 0 度 = 12 點鐘方向；canvas 的 0 弧度在 3 點鐘，所以減 90 度。
        const a0 = ((seg.start - 90) * Math.PI) / 180;
        const a1 = ((seg.end - 90) * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, radius, a0, a1);
        ctx.closePath();
        ctx.fillStyle = COLORS[i % COLORS.length];
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2 * dpr;
        ctx.stroke();

        const span = seg.end - seg.start;
        if (span < 6) return; // 太窄不寫字
        ctx.save();
        ctx.rotate((a0 + a1) / 2);
        ctx.fillStyle = '#222';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const fontPx = Math.max(10, Math.min(16, span * 0.9)) * dpr;
        ctx.font = `bold ${fontPx}px sans-serif`;
        ctx.fillText(truncateLabel(items[i].label), radius - 10 * dpr, 0);
        ctx.restore();
      });
      ctx.restore();
    }

    // 指針（固定在上方）
    ctx.fillStyle = '#c0392b';
    ctx.beginPath();
    ctx.moveTo(cx - 12 * dpr, 2 * dpr);
    ctx.lineTo(cx + 12 * dpr, 2 * dpr);
    ctx.lineTo(cx, 26 * dpr);
    ctx.closePath();
    ctx.fill();
  }

  function setItems(next) {
    items = next.map((i) => ({ label: String(i.label), weight: i.weight }));
    draw();
  }

  function prefersReducedMotion() {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function spin(index, { durationMs = 3500, rand = Math.random } = {}) {
    if (spinning) return Promise.reject(new Error('轉盤正在轉'));
    const weights = items.map((i) => i.weight);
    const delta = computeSpinDelta(rotation, weights, index, 0.15 + rand() * 0.7, 4 + Math.floor(rand() * 3));
    const from = rotation;
    const to = from + delta;

    if (prefersReducedMotion()) {
      rotation = mod360(to);
      draw();
      return Promise.resolve(index);
    }

    spinning = true;
    return new Promise((resolve) => {
      const t0 = performance.now();
      const frame = (now) => {
        const t = Math.min(1, (now - t0) / durationMs);
        const eased = 1 - (1 - t) ** 3; // ease-out cubic
        rotation = from + (to - from) * eased;
        draw();
        if (t < 1) {
          requestAnimationFrame(frame);
        } else {
          rotation = mod360(to);
          spinning = false;
          draw();
          resolve(index);
        }
      };
      requestAnimationFrame(frame);
    });
  }

  draw();
  return { setItems, spin, isSpinning: () => spinning };
}
