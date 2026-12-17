// 店家資料的篩選、排序、評論節錄。純函式，不碰 DOM 或 google 全域物件。
//
// ShopData 形狀（places.js 產生）：
//   { id, name, address, lat, lng, rating|null, userRatingCount|null,
//     priceLevel|null,                       // 'FREE'|'INEXPENSIVE'|'MODERATE'|'EXPENSIVE'|'VERY_EXPENSIVE'
//     priceRange|null,                       // { currency, start, end|null }  單位：該幣別的元
//     mapsUrl, reviews[], reviewSummary|null }

import {
  BUDGET_OPTIONS,
  DEFAULT_TOP_N,
  MAX_HIGHLIGHT_CHARS,
  MAX_HIGHLIGHT_SENTENCES,
  PRICE_LEVEL_ESTIMATE,
  PRICE_LEVEL_LABELS,
  REVIEW_KEYWORDS,
} from './config.js';
import { isWithinDays } from './dates.js';

// ---------- 小工具 ----------

/** 只接受 https 網址；其他（javascript:、data: 等）一律當作沒有。 */
export function safeHttpsUrl(u) {
  if (typeof u !== 'string') return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const LEVEL_BY_NUMBER = ['FREE', 'INEXPENSIVE', 'MODERATE', 'EXPENSIVE', 'VERY_EXPENSIVE'];

/**
 * 把各種形式的價位等級統一成 'FREE'|'INEXPENSIVE'|'MODERATE'|'EXPENSIVE'|'VERY_EXPENSIVE'|null。
 * 接受：google.maps.places.PriceLevel 常數字串（'INEXPENSIVE'）、REST 風格（'PRICE_LEVEL_INEXPENSIVE'）、
 * 文件敘述風格（'Very Expensive'）、0..4 的數字。
 */
export function normalizePriceLevel(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return LEVEL_BY_NUMBER[v] ?? null;
  if (typeof v !== 'string') return null;
  const s = v.trim().toUpperCase().replace(/^PRICE_LEVEL_/, '').replace(/[\s-]+/g, '_');
  return Object.prototype.hasOwnProperty.call(PRICE_LEVEL_ESTIMATE, s) ? s : null;
}

// ---------- 距離 ----------

const EARTH_RADIUS_M = 6371008.8;

/** haversine 公式，回傳兩點距離（公尺）。a、b: {lat, lng}（度） */
export function haversineMeters(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(m) {
  if (!Number.isFinite(m)) return '';
  return m < 1000 ? `${Math.round(m)} 公尺` : `${(m / 1000).toFixed(1)} 公里`;
}

/** 距離篩選。沒有座標的店無法驗證距離，一併排除並計入 excluded。 */
export function filterByDistance(shops, origin, radiusM) {
  const kept = [];
  let excluded = 0;
  for (const s of shops) {
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) { excluded++; continue; }
    const distanceM = haversineMeters(origin, { lat: s.lat, lng: s.lng });
    if (distanceM > radiusM) { excluded++; continue; }
    kept.push({ ...s, distanceM });
  }
  return { kept, excluded };
}

// ---------- 排除最近吃過 ----------

/** history: [{placeId, date}]；在最近 days 天內吃過的店被排除。days<=0 不排除。 */
export function excludeRecent(shops, history, today, days) {
  if (!(days > 0)) return { kept: shops.slice(), excluded: 0 };
  const recent = new Set(
    history.filter((h) => isWithinDays(h.date, today, days)).map((h) => h.placeId),
  );
  const kept = shops.filter((s) => !recent.has(s.id));
  return { kept, excluded: shops.length - kept.length };
}

// ---------- 預算 ----------

/**
 * 判斷一家店的價位資訊。
 * 1) priceRange 且幣別為 TWD → 用區間
 * 2) 否則若有 priceLevel → 用推估表（estimated=true）
 * 3) 否則 unknown
 * （priceRange 幣別不是 TWD 時，該區間不可用；若有 priceLevel 仍可推估，沒有就是未知。）
 */
export function getPriceInfo(shop) {
  const pr = shop.priceRange;
  if (pr && pr.currency === 'TWD' && Number.isFinite(pr.start)) {
    let end = Number.isFinite(pr.end) ? pr.end : null;
    if (end !== null && end <= pr.start) end = pr.start + 1; // 退化成單點
    return { kind: 'range', start: pr.start, end, estimated: false };
  }
  const level = normalizePriceLevel(shop.priceLevel);
  if (level) {
    const est = PRICE_LEVEL_ESTIMATE[level];
    return { kind: 'level', level, start: est.start, end: est.end, estimated: true };
  }
  return { kind: 'unknown' };
}

/** 店的價位區間 [start, end) 與預算區間 [min, max) 是否重疊。end=null 為無上限。 */
export function rangeOverlapsBudget(start, end, budget) {
  return start < budget.max && (end === null || end > budget.min);
}

export function getBudgetOption(id) {
  return BUDGET_OPTIONS.find((b) => b.id === id) ?? BUDGET_OPTIONS[0];
}

/**
 * 預算篩選。回傳的每家店都附上 priceInfo。
 * 預算「不限」時全部保留。價位未知的店依 includeUnknown 決定留不留。
 */
export function filterByBudget(shops, budgetId, includeUnknown = true) {
  const budget = getBudgetOption(budgetId);
  const kept = [];
  let excluded = 0;
  for (const s of shops) {
    const priceInfo = getPriceInfo(s);
    const shop = { ...s, priceInfo };
    if (budget.id === 'any') { kept.push(shop); continue; }
    if (priceInfo.kind === 'unknown') {
      if (includeUnknown) kept.push(shop); else excluded++;
      continue;
    }
    if (rangeOverlapsBudget(priceInfo.start, priceInfo.end, budget)) kept.push(shop);
    else excluded++;
  }
  return { kept, excluded };
}

/** 價位的顯示文字。 */
export function describePrice(priceInfo) {
  if (!priceInfo || priceInfo.kind === 'unknown') return '價位未知';
  if (priceInfo.kind === 'range') {
    const { start, end } = priceInfo;
    if (end === null) return `NT$${start} 以上`;
    return `NT$${start}～${end}`;
  }
  return `${PRICE_LEVEL_LABELS[priceInfo.level]}（依價位等級推估）`;
}

// ---------- 排序 ----------

/** rating 高到低；同分比 userRatingCount 多的在前；沒有 rating 的排最後。穩定排序。 */
export function sortShops(shops) {
  const hasRating = (s) => typeof s.rating === 'number' && Number.isFinite(s.rating);
  const count = (s) => (Number.isFinite(s.userRatingCount) ? s.userRatingCount : 0);
  return shops
    .map((s, i) => ({ s, i }))
    .sort((a, b) => {
      const ra = hasRating(a.s);
      const rb = hasRating(b.s);
      if (ra !== rb) return ra ? -1 : 1;
      if (ra && a.s.rating !== b.s.rating) return b.s.rating - a.s.rating;
      if (count(a.s) !== count(b.s)) return count(b.s) - count(a.s);
      return a.i - b.i;
    })
    .map((x) => x.s);
}

// ---------- 整條篩選流程 ----------

/**
 * 依序：距離 → 最近吃過 → 預算 → 排序 → 預設勾前 topN 家。
 * 回傳 { shops, stats: {total, distance, recent, budget}, defaultSelectedIds }
 */
export function applyFilters(shops, opts) {
  const {
    origin, radiusM, history = [], today, excludeDays = 0,
    budgetId = 'any', includeUnknown = true, topN = DEFAULT_TOP_N,
  } = opts;
  const d = filterByDistance(shops, origin, radiusM);
  const r = excludeRecent(d.kept, history, today, excludeDays);
  const b = filterByBudget(r.kept, budgetId, includeUnknown);
  const sorted = sortShops(b.kept);
  return {
    shops: sorted,
    stats: { total: shops.length, distance: d.excluded, recent: r.excluded, budget: b.excluded },
    defaultSelectedIds: sorted.slice(0, topN).map((s) => s.id),
  };
}

// ---------- 評論節錄 ----------

const SENTENCE_SPLIT_RE = /[。！？!?\n\r]+/;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 把文字依關鍵字切成片段 [{text, bold}]。只切字串，不產生任何 HTML，
 * 由畫面端用 textContent 建節點顯示。
 */
export function splitByKeywords(text, keywords = REVIEW_KEYWORDS) {
  const sorted = [...keywords].filter(Boolean).sort((a, b) => b.length - a.length);
  if (sorted.length === 0) return [{ text, bold: false }];
  const re = new RegExp(`(${sorted.map(escapeRegExp).join('|')})`, 'i');
  const parts = text.split(re);
  const out = [];
  parts.forEach((p, i) => {
    if (p === '') return;
    out.push({ text: p, bold: i % 2 === 1 });
  });
  return out;
}

function clipAroundKeyword(sentence, keywords, maxChars) {
  if (sentence.length <= maxChars) return sentence;
  const lower = sentence.toLowerCase();
  let pos = -1;
  for (const k of keywords) {
    const i = lower.indexOf(k.toLowerCase());
    if (i !== -1 && (pos === -1 || i < pos)) pos = i;
  }
  const start = Math.max(0, Math.min(pos - Math.floor(maxChars / 3), sentence.length - maxChars));
  const end = start + maxChars;
  return `${start > 0 ? '…' : ''}${sentence.slice(start, end)}${end < sentence.length ? '…' : ''}`;
}

/**
 * 從評論找含關鍵字的句子，最多 max 句（依評論順序，也就是 Google 的相關性順序）。
 * 回傳 Array<Array<{text, bold}>>。
 */
export function extractHighlightSentences(reviews, keywords = REVIEW_KEYWORDS, max = MAX_HIGHLIGHT_SENTENCES) {
  const found = [];
  const seen = new Set();
  const lowerKeywords = keywords.map((k) => k.toLowerCase());
  outer: for (const r of reviews ?? []) {
    const text = typeof r?.text === 'string' ? r.text : '';
    for (const raw of text.split(SENTENCE_SPLIT_RE)) {
      const s = raw.trim();
      if (!s || seen.has(s)) continue;
      const lower = s.toLowerCase();
      if (!lowerKeywords.some((k) => lower.includes(k))) continue;
      seen.add(s);
      found.push(splitByKeywords(clipAroundKeyword(s, keywords, MAX_HIGHLIGHT_CHARS), keywords));
      if (found.length >= max) break outer;
    }
  }
  return found;
}

/**
 * 決定店卡片上的「哪家好吃」顯示內容：
 *   { kind: 'summary', text, disclosureText, ... }   有 Google AI 摘要
 *   { kind: 'sentences', sentences }                 沒摘要，從評論找到推薦句
 *   { kind: 'none', hasReviews }                     都沒有
 */
export function buildHighlight(shop, keywords = REVIEW_KEYWORDS) {
  const sum = shop.reviewSummary;
  if (sum && typeof sum.text === 'string' && sum.text.trim() !== '') {
    return {
      kind: 'summary',
      text: sum.text,
      disclosureText: typeof sum.disclosureText === 'string' ? sum.disclosureText : '',
      flagUrl: sum.flagUrl ?? null,
      reviewsUrl: sum.reviewsUrl ?? null,
    };
  }
  const sentences = extractHighlightSentences(shop.reviews, keywords);
  if (sentences.length > 0) return { kind: 'sentences', sentences };
  return { kind: 'none', hasReviews: (shop.reviews ?? []).length > 0 };
}
