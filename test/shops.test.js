import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFilters,
  buildHighlight,
  excludeRecent,
  extractHighlightSentences,
  filterByBudget,
  filterByDistance,
  getPriceInfo,
  haversineMeters,
  normalizePriceLevel,
  safeHttpsUrl,
  sortShops,
  splitByKeywords,
  describePrice,
} from '../js/shops.js';

const TODAY = '2026-12-16';
const shop = (over = {}) => ({
  id: 'p1', name: '店', lat: 25, lng: 121, rating: 4, userRatingCount: 10,
  priceLevel: null, priceRange: null, mapsUrl: null, reviews: [], reviewSummary: null, ...over,
});
const twd = (start, end) => ({ currency: 'TWD', start, end });

// ---------- haversine ----------
test('haversine：赤道上經度差 1 度 ≈ 111.19 km（容許 ±100 m）', () => {
  const d = haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
  assert.ok(Math.abs(d - 111195) < 100, `實際 ${d}`);
});
test('haversine：同點為 0；緯度差 1 度 ≈ 111.19 km；赤道到北極 ≈ 10007.5 km（容許 ±1 km）', () => {
  assert.equal(haversineMeters({ lat: 25, lng: 121 }, { lat: 25, lng: 121 }), 0);
  assert.ok(Math.abs(haversineMeters({ lat: 10, lng: 50 }, { lat: 11, lng: 50 }) - 111195) < 100);
  assert.ok(Math.abs(haversineMeters({ lat: 0, lng: 0 }, { lat: 90, lng: 0 }) - 10007543) < 1000);
});
test('距離篩選：超過半徑排除並計數，剛好等於半徑保留', () => {
  const origin = { lat: 0, lng: 0 };
  const near = shop({ id: 'near', lat: 0, lng: 0.005 });  // 約 556 m
  const far = shop({ id: 'far', lat: 0, lng: 0.02 });     // 約 2224 m
  const noLoc = shop({ id: 'noloc', lat: null, lng: null });
  const r = filterByDistance([near, far, noLoc], origin, 1000);
  assert.deepEqual(r.kept.map((s) => s.id), ['near']);
  assert.equal(r.excluded, 2);
  const exact = haversineMeters(origin, { lat: 0, lng: 0.005 });
  assert.equal(filterByDistance([near], origin, exact).kept.length, 1);
  assert.equal(filterByDistance([near], origin, exact - 0.001).kept.length, 0);
});

// ---------- 排序 ----------
test('排序：分數高在前', () => {
  const r = sortShops([shop({ id: 'a', rating: 4.0 }), shop({ id: 'b', rating: 4.8 }), shop({ id: 'c', rating: 4.4 })]);
  assert.deepEqual(r.map((s) => s.id), ['b', 'c', 'a']);
});
test('排序：同分比評論數，多的在前', () => {
  const r = sortShops([
    shop({ id: 'a', rating: 4.5, userRatingCount: 10 }),
    shop({ id: 'b', rating: 4.5, userRatingCount: 300 }),
    shop({ id: 'c', rating: 4.5, userRatingCount: null }),
  ]);
  assert.deepEqual(r.map((s) => s.id), ['b', 'a', 'c']);
});
test('排序：沒有評分的排最後（即使有很多評論數）', () => {
  const r = sortShops([
    shop({ id: 'none', rating: null, userRatingCount: 9999 }),
    shop({ id: 'low', rating: 1.0, userRatingCount: 1 }),
  ]);
  assert.deepEqual(r.map((s) => s.id), ['low', 'none']);
});

// ---------- 預算 ----------
const ids = (r) => r.kept.map((s) => s.id);

test('預算：priceRange 重疊邊界 [start,end)', () => {
  // 區間 [200,400)
  const s = shop({ id: 's', priceRange: twd(200, 400) });
  assert.deepEqual(ids(filterByBudget([s], 'lt200')), []);          // end=400>0 但 start=200 不 < 200 → 不重疊
  assert.deepEqual(ids(filterByBudget([s], '200-400')), ['s']);
  assert.deepEqual(ids(filterByBudget([s], '400-1000')), []);       // end=400 不 > 400 → 不重疊（上限不含）
  assert.deepEqual(ids(filterByBudget([s], 'gte1000')), []);
  // 區間 [100,200)：剛好貼著 200 的下緣
  const t = shop({ id: 't', priceRange: twd(100, 200) });
  assert.deepEqual(ids(filterByBudget([t], 'lt200')), ['t']);
  assert.deepEqual(ids(filterByBudget([t], '200-400')), []);
  // 跨界 [150,450) 同時落在三個預算
  const u = shop({ id: 'u', priceRange: twd(150, 450) });
  assert.deepEqual(ids(filterByBudget([u], 'lt200')), ['u']);
  assert.deepEqual(ids(filterByBudget([u], '200-400')), ['u']);
  assert.deepEqual(ids(filterByBudget([u], '400-1000')), ['u']);
  assert.deepEqual(ids(filterByBudget([u], 'gte1000')), []);
});
test('預算：end 缺 = 無上限', () => {
  const s = shop({ id: 's', priceRange: twd(1000, null) });
  assert.deepEqual(ids(filterByBudget([s], 'gte1000')), ['s']);
  assert.deepEqual(ids(filterByBudget([s], '400-1000')), []);       // start=1000 不 < 1000
  const open = shop({ id: 'o', priceRange: twd(300, null) });
  assert.deepEqual(ids(filterByBudget([open], 'gte1000')), ['o']);  // 無上限會延伸到 1000 以上
  assert.deepEqual(ids(filterByBudget([open], 'lt200')), []);
});
test('預算：不限時全部保留（含價位未知，即使取消勾選）', () => {
  const list = [shop({ id: 'a', priceRange: twd(900, 1200) }), shop({ id: 'b' })];
  const r = filterByBudget(list, 'any', false);
  assert.deepEqual(ids(r), ['a', 'b']);
  assert.equal(r.excluded, 0);
});
test('預算：沒有 priceRange 時用 priceLevel 推估，並標記 estimated', () => {
  const s = shop({ id: 's', priceLevel: 'MODERATE' });
  const r = filterByBudget([s], '200-400');
  assert.deepEqual(ids(r), ['s']);
  assert.equal(r.kept[0].priceInfo.estimated, true);
  assert.match(describePrice(r.kept[0].priceInfo), /依價位等級推估/);
  assert.deepEqual(ids(filterByBudget([s], 'lt200')), []);
  assert.deepEqual(ids(filterByBudget([shop({ id: 'v', priceLevel: 'VERY_EXPENSIVE' })], 'gte1000')), ['v']);
  assert.deepEqual(ids(filterByBudget([shop({ id: 'i', priceLevel: 'INEXPENSIVE' })], 'lt200')), ['i']);
});
test('預算：priceRange 優先於 priceLevel', () => {
  const s = shop({ id: 's', priceRange: twd(1000, 1500), priceLevel: 'INEXPENSIVE' });
  assert.deepEqual(ids(filterByBudget([s], 'lt200')), []);
  assert.equal(getPriceInfo(s).estimated, false);
});
test('預算：價位未知預設包含，取消勾選時排除並計數', () => {
  const list = [shop({ id: 'known', priceRange: twd(250, 300) }), shop({ id: 'unknown' })];
  const incl = filterByBudget(list, '200-400'); // 預設 includeUnknown=true
  assert.deepEqual(ids(incl), ['known', 'unknown']);
  assert.equal(incl.kept[1].priceInfo.kind, 'unknown');
  assert.equal(describePrice(incl.kept[1].priceInfo), '價位未知');
  const excl = filterByBudget(list, '200-400', false);
  assert.deepEqual(ids(excl), ['known']);
  assert.equal(excl.excluded, 1);
});
test('預算：非 TWD 幣別的區間視為不可用（無 priceLevel → 價位未知）', () => {
  const usd = shop({ id: 'usd', priceRange: { currency: 'USD', start: 10, end: 20 } });
  assert.equal(getPriceInfo(usd).kind, 'unknown');
  assert.deepEqual(ids(filterByBudget([usd], '200-400', true)), ['usd']);
  assert.deepEqual(ids(filterByBudget([usd], '200-400', false)), []);
  // 有 priceLevel 時退而用推估
  const usd2 = shop({ id: 'usd2', priceRange: { currency: 'USD', start: 10, end: 20 }, priceLevel: 'EXPENSIVE' });
  assert.equal(getPriceInfo(usd2).kind, 'level');
});
test('normalizePriceLevel 接受各種寫法', () => {
  assert.equal(normalizePriceLevel('INEXPENSIVE'), 'INEXPENSIVE');
  assert.equal(normalizePriceLevel('PRICE_LEVEL_MODERATE'), 'MODERATE');
  assert.equal(normalizePriceLevel('Very Expensive'), 'VERY_EXPENSIVE');
  assert.equal(normalizePriceLevel(0), 'FREE');
  assert.equal(normalizePriceLevel(4), 'VERY_EXPENSIVE');
  assert.equal(normalizePriceLevel('PRICE_LEVEL_UNSPECIFIED'), null);
  assert.equal(normalizePriceLevel(null), null);
  assert.equal(normalizePriceLevel(9), null);
});

// ---------- 排除吃過 ----------
test('排除吃過：N=3 時今天、昨天、前天排除，第 3 天前（差 3 天）不排除', () => {
  const shops = ['d0', 'd1', 'd2', 'd3'].map((id) => shop({ id }));
  const history = [
    { placeId: 'd0', date: '2026-12-16' },
    { placeId: 'd1', date: '2026-12-15' },
    { placeId: 'd2', date: '2026-12-14' },
    { placeId: 'd3', date: '2026-12-13' },
  ];
  const r = excludeRecent(shops, history, TODAY, 3);
  assert.deepEqual(r.kept.map((s) => s.id), ['d3']);
  assert.equal(r.excluded, 3);
});
test('排除吃過：N=0 不排除任何店；N=1 只排除今天', () => {
  const shops = [shop({ id: 'a' }), shop({ id: 'b' })];
  const history = [{ placeId: 'a', date: TODAY }, { placeId: 'b', date: '2026-12-15' }];
  assert.equal(excludeRecent(shops, history, TODAY, 0).kept.length, 2);
  assert.equal(excludeRecent(shops, history, TODAY, 0).excluded, 0);
  assert.deepEqual(excludeRecent(shops, history, TODAY, 1).kept.map((s) => s.id), ['b']);
});
test('排除吃過：跨月份的天數計算正確', () => {
  const r = excludeRecent([shop({ id: 'a' })], [{ placeId: 'a', date: '2026-11-30' }], '2026-12-02', 3);
  assert.equal(r.excluded, 1); // 差 2 天
  const r2 = excludeRecent([shop({ id: 'a' })], [{ placeId: 'a', date: '2026-11-29' }], '2026-12-02', 3);
  assert.equal(r2.excluded, 0); // 差 3 天
});

// ---------- 整條流程 ----------
test('applyFilters：依序計數並預設勾前 N 家', () => {
  const origin = { lat: 0, lng: 0 };
  const shops = [
    shop({ id: 'far', lat: 0, lng: 1, rating: 5 }),
    shop({ id: 'ate', lat: 0, lng: 0.001, rating: 5 }),
    shop({ id: 'pricey', lat: 0, lng: 0.001, rating: 4.9, priceRange: twd(2000, 3000) }),
    shop({ id: 'ok1', lat: 0, lng: 0.001, rating: 4.5, priceRange: twd(100, 150) }),
    shop({ id: 'ok2', lat: 0, lng: 0.001, rating: 4.7 }),
  ];
  const r = applyFilters(shops, {
    origin, radiusM: 1000, history: [{ placeId: 'ate', date: TODAY }], today: TODAY,
    excludeDays: 3, budgetId: 'lt200', includeUnknown: true, topN: 1,
  });
  assert.deepEqual(r.stats, { total: 5, distance: 1, recent: 1, budget: 1 });
  assert.deepEqual(r.shops.map((s) => s.id), ['ok2', 'ok1']);
  assert.deepEqual(r.defaultSelectedIds, ['ok2']);
});

// ---------- 評論節錄 ----------
test('有 reviewSummary 時用摘要（含 disclosureText）', () => {
  const s = shop({
    reviewSummary: { text: '很多人推薦牛肉麵', disclosureText: '由 Gemini 摘要', flagUrl: null, reviewsUrl: null },
    reviews: [{ text: '超好吃。' }],
  });
  const hl = buildHighlight(s);
  assert.equal(hl.kind, 'summary');
  assert.equal(hl.text, '很多人推薦牛肉麵');
  assert.equal(hl.disclosureText, '由 Gemini 摘要');
});
test('空白摘要不算有摘要，改用評論句', () => {
  const s = shop({ reviewSummary: { text: '  ' }, reviews: [{ text: '牛肉麵很好吃。' }] });
  assert.equal(buildHighlight(s).kind, 'sentences');
});
test('評論依 。！？!?換行 分句，只留含關鍵字的句子，關鍵字標粗', () => {
  const sents = extractHighlightSentences([{ text: '環境普通。牛肉麵超好吃！服務還行\n必點招牌滷肉飯?' }]);
  assert.equal(sents.length, 2);
  assert.deepEqual(sents[0], [
    { text: '牛肉麵超', bold: false }, { text: '好吃', bold: true },
  ]);
  assert.deepEqual(sents[1], [
    { text: '必點', bold: true }, { text: '招牌', bold: true }, { text: '滷肉飯', bold: false },
  ]);
});
test('評論節錄最多 3 句（跨評論，依評論順序）', () => {
  const reviews = [
    { text: '好吃。推薦。美味。' },
    { text: '大推！超讚！' },
  ];
  const sents = extractHighlightSentences(reviews);
  assert.equal(sents.length, 3);
  assert.deepEqual(sents.map((s) => s.map((x) => x.text).join('')), ['好吃', '推薦', '美味']);
  assert.equal(extractHighlightSentences(reviews, undefined, 2).length, 2);
});
test('關鍵字不分大小寫（CP值 / cp值），重複句子只算一次', () => {
  const sents = extractHighlightSentences([{ text: 'cp值高。cp值高。' }, { text: 'cp值高' }]);
  assert.equal(sents.length, 1);
  assert.deepEqual(sents[0], [{ text: 'cp值', bold: true }, { text: '高', bold: false }]);
  assert.equal(extractHighlightSentences([{ text: 'CP值高' }]).length, 1); // 大寫也命中
});
test('沒有命中關鍵字 → kind=none，並指出有沒有評論可看', () => {
  const withReviews = buildHighlight(shop({ reviews: [{ text: '普通。還行。' }] }));
  assert.deepEqual(withReviews, { kind: 'none', hasReviews: true });
  assert.deepEqual(buildHighlight(shop({ reviews: [] })), { kind: 'none', hasReviews: false });
});
test('含 <script> 的評論：回傳的只是純字串片段，不是 HTML', () => {
  const evil = '<script>alert(1)</script>超好吃<img src=x onerror=alert(2)>';
  const sents = extractHighlightSentences([{ text: evil }]);
  assert.equal(sents.length, 1);
  for (const seg of sents[0]) {
    assert.equal(typeof seg.text, 'string');
    assert.deepEqual(Object.keys(seg).sort(), ['bold', 'text']);
  }
  // 片段拼回去必須與原句完全相同：沒有跳脫、沒有加標籤、沒有修改。
  assert.equal(sents[0].map((s) => s.text).join(''), evil);
  assert.deepEqual(sents[0].filter((s) => s.bold).map((s) => s.text), ['好吃']);
});
test('過長的句子會以關鍵字為中心截斷並加 …', () => {
  const long = `${'甲'.repeat(300)}好吃${'乙'.repeat(300)}`;
  const sents = extractHighlightSentences([{ text: long }]);
  const joined = sents[0].map((s) => s.text).join('');
  assert.ok(joined.length <= 102);
  assert.ok(joined.includes('好吃'));
  assert.ok(joined.startsWith('…') && joined.endsWith('…'));
});
test('splitByKeywords 沒有關鍵字時回傳單一片段', () => {
  assert.deepEqual(splitByKeywords('普通', ['好吃']), [{ text: '普通', bold: false }]);
});
test('safeHttpsUrl 只接受 https', () => {
  assert.equal(safeHttpsUrl('https://maps.google.com/?cid=1'), 'https://maps.google.com/?cid=1');
  assert.equal(safeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpsUrl('http://example.com'), null);
  assert.equal(safeHttpsUrl('data:text/html,hi'), null);
  assert.equal(safeHttpsUrl(undefined), null);
});
