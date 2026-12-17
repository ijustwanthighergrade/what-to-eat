// 畫面組裝與事件。這裡是唯一會大量碰 DOM 的檔案（另一個是 wheel.js 的繪圖）。
// 安全規則：Google 回傳的文字與使用者輸入一律用 textContent / 建節點顯示，不拼 HTML 字串。

import {
  BUDGET_OPTIONS,
  DEFAULT_TOP_N,
  FAIR_WINDOW_DAYS,
  MIN_WHEEL_ITEMS,
  RADIUS_OPTIONS,
  REVIEW_KEYWORDS,
  makeDefaultCategories,
} from './config.js';
import { todayStr } from './dates.js';
import { countRecentPayments, fairWeights, weightPercents } from './fairness.js';
import { pickIndex } from './pick.js';
import {
  classifyError,
  describeGeoError,
  getCurrentPosition,
  getLoadedKey,
  searchShops,
} from './places.js';
import {
  applyFilters,
  buildHighlight,
  describePrice,
  formatDistance,
} from './shops.js';
import { createStore, maskKey, parseImport, serializeExport } from './storage.js';
import { createWheel } from './wheel.js';

const $ = (id) => document.getElementById(id);

/** 建節點小工具。字串子節點一律變成文字節點。 */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

function clear(el) {
  el.replaceChildren();
}

function newId(prefix) {
  return `${prefix}-${globalThis.crypto.randomUUID()}`;
}

// ---------- 狀態 ----------

const store = createStore(window.localStorage);
let data = store.load();
let apiKey = store.getApiKey();

const state = {
  origin: null,
  rawShops: [],
  result: null,        // applyFilters 的結果
  searched: false,
  searchedRadius: null,
  selected: new Set(), // 勾選進轉盤的 Google 店家 id
  manualSelected: new Set(data.manualShops.map((m) => m.id)),
  wheelShops: [],      // 目前店家轉盤的項目
  payerId: null,
};

function persist() {
  try {
    store.save(data);
  } catch (e) {
    setStatus($('data-status'), `儲存失敗（可能是瀏覽器禁止儲存或空間已滿）：${e.message}`, false);
  }
}

function setStatus(el, text, ok = true) {
  el.textContent = text;
  el.classList.toggle('ok', ok && text !== '');
  el.classList.toggle('bad', !ok);
}

function ensureAttendance() {
  const today = todayStr();
  const ids = new Set(data.members.map((m) => m.id));
  if (data.attendance.date !== today) {
    // 決定：隔天自動重設為「全員到場」。
    data.attendance = { date: today, presentIds: data.members.map((m) => m.id) };
    persist();
  } else {
    data.attendance.presentIds = data.attendance.presentIds.filter((id) => ids.has(id));
  }
}

const presentMembers = () => {
  const present = new Set(data.attendance.presentIds);
  return data.members.filter((m) => present.has(m.id));
};

// ---------- 轉盤共用 ----------

const wheels = {
  chooser: createWheel($('wheel-chooser')),
  category: createWheel($('wheel-category')),
  shop: createWheel($('wheel-shop')),
  payer: createWheel($('wheel-payer')),
};

/** 先用 pickIndex 決定結果，再讓動畫停在那一格。回傳被選中的索引，或 null（選項不足）。 */
async function runSpin(wheel, weights, msgEl, buttons) {
  if (weights.length < MIN_WHEEL_ITEMS) {
    setStatus(msgEl, `至少需要 ${MIN_WHEEL_ITEMS} 個選項才能轉（目前 ${weights.length} 個）。`, false);
    return null;
  }
  setStatus(msgEl, '', true);
  const index = pickIndex(weights);
  buttons.forEach((b) => { b.disabled = true; });
  try {
    await wheel.spin(index);
  } finally {
    buttons.forEach((b) => { b.disabled = false; });
  }
  return index;
}

// ---------- 金鑰 ----------

function renderKey() {
  const st = $('key-status');
  if (apiKey) {
    setStatus(st, `已設定金鑰：${maskKey(apiKey)}`, true);
  } else {
    setStatus(st, '尚未設定金鑰。沒有金鑰也能用轉盤與手動店名，只是不能自動找附近店家。', true);
  }
  $('shops-need-key').hidden = Boolean(apiKey);
}

$('key-save').addEventListener('click', () => {
  const v = $('key-input').value.trim();
  if (!v) { setStatus($('key-status'), '請先貼上金鑰', false); return; }
  try {
    store.setApiKey(v);
  } catch (e) {
    setStatus($('key-status'), `儲存失敗：${e.message}`, false);
    return;
  }
  apiKey = v;
  $('key-input').value = '';
  renderKey();
  if (getLoadedKey() !== null && getLoadedKey() !== apiKey) {
    setStatus($('key-status'), `已儲存：${maskKey(apiKey)}。這個頁面已經用舊金鑰載入 Google 地圖，請重新整理頁面讓新金鑰生效。`, true);
  }
});

$('key-clear').addEventListener('click', () => {
  store.clearApiKey();
  apiKey = '';
  $('key-input').value = '';
  renderKey();
  if (getLoadedKey() !== null) {
    setStatus($('key-status'), '已清除金鑰。這個頁面已載入的 Google 地圖仍在記憶體中，請重新整理頁面。', true);
  }
});

// ---------- ① 成員 ----------

function renderMembers() {
  ensureAttendance();
  const list = $('member-list');
  clear(list);
  const present = new Set(data.attendance.presentIds);
  if (data.members.length === 0) {
    list.append(h('li', { class: 'muted' }, '還沒有成員，請先新增。'));
  }
  for (const m of data.members) {
    list.append(h('li', {},
      h('label', { class: 'check grow' },
        h('input', {
          type: 'checkbox',
          checked: present.has(m.id),
          onchange: (e) => {
            const s = new Set(data.attendance.presentIds);
            if (e.target.checked) s.add(m.id); else s.delete(m.id);
            data.attendance.presentIds = data.members.filter((x) => s.has(x.id)).map((x) => x.id);
            persist();
            renderChooser();
            renderPayer();
          },
        }),
        ` ${m.name}`),
      h('button', {
        type: 'button', class: 'small secondary',
        onclick: () => {
          const name = window.prompt('新的名字', m.name);
          if (name === null) return;
          const v = name.trim();
          if (!v) return;
          m.name = v.slice(0, 40);
          persist();
          renderAll();
        },
      }, '改名'),
      h('button', {
        type: 'button', class: 'small secondary',
        onclick: () => {
          if (!window.confirm(`確定刪除「${m.name}」？（付款紀錄會保留）`)) return;
          data.members = data.members.filter((x) => x.id !== m.id);
          data.attendance.presentIds = data.attendance.presentIds.filter((id) => id !== m.id);
          persist();
          renderAll();
        },
      }, '刪除')));
  }
  $('member-note').textContent = '到場名單只記當天；隔天開啟時會自動重設為全員到場。';
}

$('member-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('member-name');
  const name = input.value.trim().slice(0, 40);
  if (!name) return;
  if (data.members.some((m) => m.name === name)) {
    $('member-note').textContent = `「${name}」已經存在，請換個名字。`;
    return;
  }
  const m = { id: newId('m'), name };
  data.members.push(m);
  data.attendance.presentIds.push(m.id);
  input.value = '';
  persist();
  renderAll();
});

// ---------- ② 誰來選 ----------

function renderChooser() {
  const members = presentMembers();
  wheels.chooser.setItems(members.map((m) => ({ label: m.name, weight: 1 })));
}

$('spin-chooser').addEventListener('click', async () => {
  const members = presentMembers();
  const idx = await runSpin(wheels.chooser, members.map(() => 1), $('msg-chooser'),
    [$('spin-chooser'), $('skip-chooser')]);
  if (idx === null) return;
  $('result-chooser').textContent = `${members[idx].name} 來選！`;
});
$('skip-chooser').addEventListener('click', () => {
  $('result-chooser').textContent = '';
  setStatus($('msg-chooser'), '已跳過，直接往下一步。', true);
});

// ---------- ③ 類別 ----------

function renderCategory() {
  wheels.category.setItems(data.categories.map((c) => ({ label: c.label, weight: 1 })));
  const list = $('category-list');
  clear(list);
  for (const c of data.categories) {
    list.append(h('li', {},
      h('span', { class: 'grow' }, c.label, c.query !== c.label ? h('span', { class: 'tag' }, `搜尋：${c.query}`) : null),
      h('button', {
        type: 'button', class: 'small secondary',
        onclick: () => {
          const q = window.prompt(`「${c.label}」的搜尋字`, c.query);
          if (q === null || !q.trim()) return;
          c.query = q.trim().slice(0, 60);
          persist();
          renderCategory();
        },
      }, '改搜尋字'),
      h('button', {
        type: 'button', class: 'small secondary',
        onclick: () => {
          data.categories = data.categories.filter((x) => x.id !== c.id);
          persist();
          renderCategory();
        },
      }, '刪除')));
  }
}

$('spin-category').addEventListener('click', async () => {
  const idx = await runSpin(wheels.category, data.categories.map(() => 1), $('msg-category'),
    [$('spin-category'), $('skip-category')]);
  if (idx === null) return;
  const c = data.categories[idx];
  $('result-category').textContent = c.label;
  $('search-query').value = c.query;
});
$('skip-category').addEventListener('click', () => {
  $('result-category').textContent = '';
  setStatus($('msg-category'), '已跳過。請在下一步的「搜尋字」自己輸入。', true);
  $('search-query').focus();
});

$('category-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const label = $('category-label').value.trim().slice(0, 40);
  if (!label) return;
  const query = $('category-query').value.trim().slice(0, 60) || label;
  data.categories.push({ id: newId('cat'), label, query });
  $('category-label').value = '';
  $('category-query').value = '';
  persist();
  renderCategory();
});
$('category-reset').addEventListener('click', () => {
  if (!window.confirm('要把類別還原成預設值嗎？目前的類別會被取代。')) return;
  data.categories = makeDefaultCategories();
  persist();
  renderCategory();
});

// ---------- ④ 找店 ----------

function initSettingsControls() {
  const radius = $('opt-radius');
  for (const r of RADIUS_OPTIONS) {
    radius.append(h('option', { value: r }, r >= 1000 ? `${r / 1000} 公里` : `${r} 公尺`));
  }
  const budget = $('opt-budget');
  for (const b of BUDGET_OPTIONS) budget.append(h('option', { value: b.id }, b.label));

  const s = data.settings;
  radius.value = String(s.radius);
  if (radius.value !== String(s.radius)) { radius.append(h('option', { value: s.radius }, `${s.radius} 公尺`)); radius.value = String(s.radius); }
  budget.value = s.budget;
  $('opt-exclude-days').value = String(s.excludeDays);
  $('opt-open-now').checked = s.openNowOnly;
  $('opt-unknown-price').checked = s.includeUnknownPrice;
  $('fair-mode').checked = s.fairMode;

  radius.addEventListener('change', () => {
    data.settings.radius = Number(radius.value);
    persist();
    refilter(true);
    if (state.searched && data.settings.radius > state.searchedRadius) {
      $('shops-stats').append(' 距離變大了，要重新按「找附近店家」才會搜到更遠的店。');
    }
  });
  budget.addEventListener('change', () => { data.settings.budget = budget.value; persist(); refilter(true); });
  $('opt-exclude-days').addEventListener('change', (e) => {
    const n = Math.max(0, Math.min(365, Math.floor(Number(e.target.value)) || 0));
    e.target.value = String(n);
    data.settings.excludeDays = n;
    persist();
    refilter(true);
  });
  $('opt-open-now').addEventListener('change', (e) => { data.settings.openNowOnly = e.target.checked; persist(); });
  $('opt-unknown-price').addEventListener('change', (e) => { data.settings.includeUnknownPrice = e.target.checked; persist(); refilter(true); });
  $('fair-mode').addEventListener('change', (e) => { data.settings.fairMode = e.target.checked; persist(); renderPayer(); });
}

function showShopsError(info, retry) {
  const box = $('shops-error');
  clear(box);
  box.append(
    h('p', {}, info.message),
    info.code || info.raw
      ? h('p', {}, h('code', {}, `錯誤碼：${info.code}${info.raw ? `｜原始訊息：${info.raw}` : ''}`))
      : null,
    retry ? h('button', { type: 'button', onclick: retry }, '重試') : null,
  );
  box.hidden = false;
}

function hideShopsError() {
  $('shops-error').hidden = true;
  clear($('shops-error'));
}

async function doSearch() {
  hideShopsError();
  if (!apiKey) {
    $('shops-need-key').hidden = false;
    $('shops-need-key').scrollIntoView({ block: 'nearest' });
    return;
  }
  const query = $('search-query').value.trim();
  if (!query) {
    showShopsError({ code: '', message: '請先在轉盤轉出類別，或在「搜尋字」輸入要找什麼。', raw: '' }, null);
    return;
  }
  const btn = $('btn-search');
  btn.disabled = true;
  try {
    btn.textContent = '定位中…';
    try {
      state.origin = await getCurrentPosition();
    } catch (e) {
      showShopsError({ code: `GEO_${e && e.code ? e.code : 'ERR'}`, message: describeGeoError(e), raw: '' }, doSearch);
      return;
    }
    btn.textContent = '搜尋中…';
    const radius = data.settings.radius;
    try {
      state.rawShops = await searchShops({
        apiKey, query, center: state.origin, radius, openNowOnly: data.settings.openNowOnly,
      });
    } catch (e) {
      const info = e && e.code ? e : classifyError(e, apiKey);
      showShopsError({ code: info.code, message: info.message, raw: info.raw ?? '' }, doSearch);
      return;
    }
    state.searched = true;
    state.searchedRadius = radius;
    refilter(true);
  } finally {
    btn.disabled = false;
    btn.textContent = '找附近店家';
  }
}
$('btn-search').addEventListener('click', doSearch);

function refilter(resetSelection) {
  if (!state.searched || !state.origin) { renderShops(); return; }
  const s = data.settings;
  state.result = applyFilters(state.rawShops, {
    origin: state.origin,
    radiusM: s.radius,
    history: data.history,
    today: todayStr(),
    excludeDays: s.excludeDays,
    budgetId: s.budget,
    includeUnknown: s.includeUnknownPrice,
    topN: DEFAULT_TOP_N,
  });
  if (resetSelection) state.selected = new Set(state.result.defaultSelectedIds);
  else {
    const ids = new Set(state.result.shops.map((x) => x.id));
    state.selected = new Set([...state.selected].filter((id) => ids.has(id)));
  }
  renderShops();
}

function ratingText(shop) {
  if (typeof shop.rating !== 'number') return null;
  const n = typeof shop.userRatingCount === 'number' ? `（${shop.userRatingCount} 則）` : '';
  return `★ ${shop.rating.toFixed(1)}${n}`;
}

function appendSegments(parent, segments) {
  for (const seg of segments) {
    parent.append(seg.bold ? h('strong', {}, seg.text) : document.createTextNode(seg.text));
  }
}

function renderHighlight(shop, hl) {
  if (hl.kind === 'summary') {
    return h('div', { class: 'highlight' },
      h('span', { class: 'ai-badge' }, 'Google AI 摘要'),
      ' ',
      hl.text,
      hl.disclosureText ? h('div', { class: 'disclosure' }, hl.disclosureText) : null,
      hl.reviewsUrl ? h('a', { href: hl.reviewsUrl, target: '_blank', rel: 'noopener noreferrer' }, '在 Google 地圖查看評論') : null,
      hl.flagUrl ? [' ', h('a', { href: hl.flagUrl, target: '_blank', rel: 'noopener noreferrer' }, '回報內容問題')] : null);
  }
  if (hl.kind === 'sentences') {
    const ul = h('ul');
    for (const sentence of hl.sentences) {
      const li = h('li');
      appendSegments(li, sentence);
      ul.append(li);
    }
    return h('div', { class: 'highlight' }, h('span', { class: 'tag' }, '評論推薦句'), ul);
  }
  return h('div', { class: 'highlight muted' },
    hl.hasReviews ? '評論中沒有找到推薦句（可展開下方評論自己看）' : '評論中沒有找到推薦句（這家店沒有評論資料）');
}

function renderReviews(shop, hl) {
  const reviews = shop.reviews;
  if (reviews.length === 0) return null;
  const body = h('div', { class: 'reviews' },
    h('p', { class: 'muted' }, '評論依 Google 的相關性排序'));
  for (const r of reviews) {
    const link = r.mapsUrl || shop.mapsUrl;
    body.append(h('div', { class: 'review' },
      h('div', { class: 'review-author' },
        r.authorPhotoUrl ? h('img', { src: r.authorPhotoUrl, alt: '', width: 24, height: 24, referrerpolicy: 'no-referrer', loading: 'lazy' }) : null,
        r.authorUrl
          ? h('a', { href: r.authorUrl, target: '_blank', rel: 'noopener noreferrer' }, r.authorName)
          : h('span', {}, r.authorName),
        typeof r.rating === 'number' ? h('span', {}, `★ ${r.rating}`) : null,
        r.relativeTime ? h('span', { class: 'muted' }, r.relativeTime) : null),
      h('div', {}, r.text || '（沒有文字內容）'),
      link ? h('a', { href: link, target: '_blank', rel: 'noopener noreferrer' }, '在 Google 地圖查看') : null));
  }
  return h('details', { open: hl.kind === 'none' && reviews.length > 0 },
    h('summary', {}, `完整評論（${reviews.length}）`), body);
}

function renderShops() {
  const block = $('gmaps-block');
  const list = $('shop-list');
  clear(list);
  const res = state.result;
  if (!state.searched || !res) {
    block.hidden = true;
    renderShopWheel();
    return;
  }
  const st = res.stats;
  $('shops-stats').classList.remove('bad');
  $('shops-stats').textContent =
    `Google 回傳 ${st.total} 家；距離排除 ${st.distance}、最近吃過排除 ${st.recent}、預算排除 ${st.budget}，剩 ${res.shops.length} 家。` +
    (data.settings.excludeDays > 0 ? ` 已排除 ${st.recent} 家最近吃過的。` : '');
  block.hidden = false;

  if (res.shops.length === 0) {
    list.append(h('li', { class: 'muted' }, '篩選後沒有店家。可以放寬距離、預算，或把「最近幾天吃過」設為 0。'));
  }
  for (const shop of res.shops) {
    const hl = buildHighlight(shop, REVIEW_KEYWORDS);
    const checked = state.selected.has(shop.id);
    const rt = ratingText(shop);
    const li = h('li', { class: `shop${checked ? '' : ' unselected'}` },
      h('div', { class: 'shop-head' },
        h('input', {
          type: 'checkbox', checked, 'aria-label': `把 ${shop.name} 放進轉盤`,
          onchange: (e) => {
            if (e.target.checked) state.selected.add(shop.id); else state.selected.delete(shop.id);
            li.classList.toggle('unselected', !e.target.checked);
            renderShopWheel();
          },
        }),
        h('div', {},
          h('div', { class: 'shop-name' }, shop.name),
          h('div', { class: 'shop-meta' },
            rt ?? h('span', { class: 'tag' }, '尚無評分'),
            ` ・ ${formatDistance(shop.distanceM)} ・ `,
            describePrice(shop.priceInfo),
            shop.priceInfo.kind === 'unknown' ? h('span', { class: 'tag' }, '價位未知') : null),
          h('div', { class: 'shop-meta' }, shop.address))),
      renderHighlight(shop, hl),
      renderReviews(shop, hl));
    list.append(li);
  }
  renderShopWheel();
}

// 手動店名
function renderManual() {
  const ul = $('manual-list');
  clear(ul);
  for (const m of data.manualShops) {
    ul.append(h('li', {},
      h('label', { class: 'check grow' },
        h('input', {
          type: 'checkbox', checked: state.manualSelected.has(m.id),
          onchange: (e) => {
            if (e.target.checked) state.manualSelected.add(m.id); else state.manualSelected.delete(m.id);
            renderShopWheel();
          },
        }),
        ` ${m.name}`),
      h('button', {
        type: 'button', class: 'small secondary',
        onclick: () => {
          data.manualShops = data.manualShops.filter((x) => x.id !== m.id);
          state.manualSelected.delete(m.id);
          persist();
          renderManual();
          renderShopWheel();
        },
      }, '刪除')));
  }
}

$('manual-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('manual-name');
  const name = input.value.trim().slice(0, 40);
  if (!name) return;
  const m = { id: newId('manual'), name };
  data.manualShops.push(m);
  state.manualSelected.add(m.id);
  input.value = '';
  persist();
  renderManual();
  renderShopWheel();
});

// ---------- ⑤ 店家轉盤 ----------

function renderShopWheel() {
  const items = [];
  if (state.result) {
    for (const s of state.result.shops) {
      if (state.selected.has(s.id)) items.push({ kind: 'google', shop: s, label: s.name });
    }
  }
  for (const m of data.manualShops) {
    if (state.manualSelected.has(m.id)) items.push({ kind: 'manual', manual: m, label: m.name });
  }
  state.wheelShops = items;
  wheels.shop.setItems(items.map((i) => ({ label: i.label, weight: 1 })));
  $('shopwheel-count').textContent = `轉盤裡有 ${items.length} 家店（到上一步勾選或加入手動店名）。`;
}

function recordEaten(shop, btn, statusEl) {
  const today = todayStr();
  if (!data.history.some((x) => x.placeId === shop.id && x.date === today)) {
    data.history.push({ placeId: shop.id, date: today });
    persist();
  }
  btn.disabled = true;
  statusEl.textContent = '已記錄，之後幾天會自動排除這家。';
}

function showShopResult(item) {
  const box = $('result-shop');
  clear(box);
  box.removeAttribute('translate');
  if (item.kind === 'manual') {
    box.append(
      h('div', { class: 'shop-name' }, item.manual.name),
      h('p', { class: 'muted' }, '這是你手動輸入的店，不會記錄「吃過」。'));
  } else {
    const s = item.shop;
    box.setAttribute('translate', 'no');
    const rt = ratingText(s);
    const note = h('p', { class: 'muted' });
    const eatBtn = h('button', { type: 'button', onclick: () => recordEaten(s, eatBtn, note) }, '就吃這家');
    box.append(
      h('p', { class: 'attribution' }, h('span', { class: 'gmaps-badge', translate: 'no' }, 'Google Maps')),
      h('div', { class: 'shop-name' }, s.name),
      h('p', { class: 'shop-meta' },
        rt ?? '尚無評分', ` ・ ${formatDistance(s.distanceM)} ・ ${describePrice(s.priceInfo)}`),
      h('p', { class: 'shop-meta' }, s.address),
      h('div', { class: 'row' },
        s.mapsUrl ? h('a', { class: 'btn-link', href: s.mapsUrl, target: '_blank', rel: 'noopener noreferrer' }, '在 Google 地圖開啟') : null,
        eatBtn),
      note);
  }
  box.hidden = false;
}

$('spin-shop').addEventListener('click', async () => {
  const items = state.wheelShops.slice();
  const idx = await runSpin(wheels.shop, items.map(() => 1), $('msg-shop'), [$('spin-shop')]);
  if (idx === null) return;
  showShopResult(items[idx]);
});

// ---------- ⑥ 誰付錢 ----------

let payerMembers = [];

function renderPayer() {
  payerMembers = presentMembers();
  const today = todayStr();
  const weights = fairWeights(payerMembers.map((m) => m.id), data.payments, today,
    { fair: data.settings.fairMode, windowDays: FAIR_WINDOW_DAYS });
  const pct = weightPercents(weights);
  wheels.payer.setItems(payerMembers.map((m, i) => ({ label: m.name, weight: weights[i] })));
  const ul = $('payer-weights');
  clear(ul);
  payerMembers.forEach((m, i) => {
    const k = countRecentPayments(m.id, data.payments, today, FAIR_WINDOW_DAYS);
    ul.append(h('li', {},
      h('span', { class: 'grow' }, m.name),
      h('span', { class: 'muted' }, `最近 ${FAIR_WINDOW_DAYS} 天付 ${k} 次`),
      h('strong', {}, `${pct[i].toFixed(1)}%`)));
  });
  state.payerId = null;
  $('confirm-payer').disabled = true;
  $('result-payer').textContent = '';
  renderPayments();
}

function renderPayments() {
  const ul = $('payment-list');
  clear(ul);
  const name = (id) => data.members.find((m) => m.id === id)?.name ?? '（已刪除的成員）';
  if (data.payments.length === 0) ul.append(h('li', { class: 'muted' }, '還沒有付款紀錄。'));
  // 新的在前面；刪除時用原陣列索引。
  for (let i = data.payments.length - 1; i >= 0; i--) {
    const p = data.payments[i];
    ul.append(h('li', {},
      h('span', { class: 'grow' }, `${p.date}　${name(p.memberId)}`),
      h('button', {
        type: 'button', class: 'small secondary',
        onclick: () => {
          data.payments.splice(i, 1);
          persist();
          renderPayer();
        },
      }, '刪除')));
  }
}

$('spin-payer').addEventListener('click', async () => {
  const today = todayStr();
  const members = payerMembers.slice();
  const weights = fairWeights(members.map((m) => m.id), data.payments, today,
    { fair: data.settings.fairMode, windowDays: FAIR_WINDOW_DAYS });
  const idx = await runSpin(wheels.payer, weights, $('msg-payer'), [$('spin-payer'), $('confirm-payer')]);
  if (idx === null) return;
  state.payerId = members[idx].id;
  $('result-payer').textContent = `${members[idx].name} 請客！`;
  $('confirm-payer').disabled = false;
});

$('confirm-payer').addEventListener('click', () => {
  if (!state.payerId) return;
  data.payments.push({ memberId: state.payerId, date: todayStr() });
  persist();
  renderPayer();
  $('result-payer').textContent = '已記錄付款。';
});

// ---------- 匯出／匯入 ----------

$('btn-export').addEventListener('click', () => {
  const text = serializeExport(data);
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `what-to-eat-${todayStr()}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  setStatus($('data-status'), '已匯出（不含金鑰）。', true);
});

$('file-import').addEventListener('change', async (e) => {
  const input = e.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  const st = $('data-status');
  let text;
  try {
    text = await file.text();
  } catch (err) {
    setStatus(st, `讀檔失敗：${err.message}`, false);
    return;
  }
  const r = parseImport(text);
  if (!r.ok) {
    setStatus(st, `匯入被拒絕，沒有寫入任何資料：${r.errors.slice(0, 5).join('；')}`, false);
    return;
  }
  if (!window.confirm('匯入會覆蓋目前的成員、類別、設定與所有紀錄，確定嗎？')) {
    setStatus(st, '已取消匯入。', true);
    return;
  }
  try {
    store.save(r.data);
  } catch (err) {
    setStatus(st, `寫入失敗：${err.message}`, false);
    return;
  }
  data = r.data;
  state.manualSelected = new Set(data.manualShops.map((m) => m.id));
  syncSettingsControls();
  renderAll();
  setStatus(st, '匯入完成。', true);
});

function syncSettingsControls() {
  const s = data.settings;
  $('opt-radius').value = String(s.radius);
  $('opt-budget').value = s.budget;
  $('opt-exclude-days').value = String(s.excludeDays);
  $('opt-open-now').checked = s.openNowOnly;
  $('opt-unknown-price').checked = s.includeUnknownPrice;
  $('fair-mode').checked = s.fairMode;
}

// ---------- 啟動 ----------

function renderAll() {
  renderMembers();
  renderChooser();
  renderCategory();
  renderManual();
  refilter(false);
  renderPayer();
}

initSettingsControls();
renderKey();
renderAll();
if (store.lastLoadError) setStatus($('data-status'), store.lastLoadError, false);
