// localStorage 讀寫、匯出、匯入與驗證。
// 讀寫的 storage 物件由外部注入（瀏覽器傳 window.localStorage，測試傳假的），
// 所以這個檔不引用 DOM。
//
// 隱私規則：
//  - 金鑰另存在獨立的 key，永遠不放進一般資料，也不會被匯出。
//  - 只存 place ID（吃過紀錄）與使用者自己輸入的資料（成員、類別、手動店名）。
//    Google 回傳的店名、地址、評論一律不存。

import {
  BUDGET_OPTIONS,
  DEFAULT_BUDGET_ID,
  DEFAULT_EXCLUDE_DAYS,
  DEFAULT_RADIUS,
  SCHEMA_VERSION,
  makeDefaultCategories,
} from './config.js';
import { isDateStr, todayStr } from './dates.js';

export const DATA_KEY = 'what-to-eat:data';
export const API_KEY_KEY = 'what-to-eat:apiKey';

export const EXPORT_FIELDS = [
  'members', 'attendance', 'categories', 'settings', 'history', 'payments', 'manualShops',
];

const MAX_ITEMS = 5000;
const MAX_TEXT = 200;

export function defaultSettings() {
  return {
    radius: DEFAULT_RADIUS,
    excludeDays: DEFAULT_EXCLUDE_DAYS,
    budget: DEFAULT_BUDGET_ID,
    includeUnknownPrice: true,
    openNowOnly: false,
    fairMode: true,
  };
}

export function defaultData(now = new Date()) {
  return {
    members: [],
    attendance: { date: todayStr(now), presentIds: [] },
    categories: makeDefaultCategories(),
    settings: defaultSettings(),
    history: [],
    payments: [],
    manualShops: [],
  };
}

// ---------- 驗證 ----------

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v, { allowEmpty = false } = {}) =>
  typeof v === 'string' && v.length <= MAX_TEXT && (allowEmpty || v.trim() !== '');

function checkArray(name, v, errors, itemCheck) {
  if (!Array.isArray(v)) { errors.push(`${name} 必須是陣列`); return false; }
  if (v.length > MAX_ITEMS) { errors.push(`${name} 筆數過多（上限 ${MAX_ITEMS}）`); return false; }
  v.forEach((item, i) => {
    const msg = itemCheck(item);
    if (msg) errors.push(`${name}[${i}]：${msg}`);
  });
  return true;
}

/**
 * 驗證「資料本體」（不含 schemaVersion、exportedAt）。
 * 回傳 { ok, errors, data }；ok 時 data 是只含已知欄位的乾淨副本。
 */
export function validateData(obj) {
  const errors = [];
  if (!isObj(obj)) return { ok: false, errors: ['資料必須是物件'], data: null };

  for (const f of EXPORT_FIELDS) {
    if (!(f in obj)) errors.push(`缺少欄位 ${f}`);
  }
  if (errors.length) return { ok: false, errors, data: null };

  checkArray('members', obj.members, errors, (m) =>
    !isObj(m) ? '必須是物件'
      : !isText(m.id) ? 'id 必須是非空字串'
        : !isText(m.name) ? 'name 必須是非空字串' : null);

  if (!isObj(obj.attendance)) errors.push('attendance 必須是物件');
  else {
    if (!isDateStr(obj.attendance.date)) errors.push('attendance.date 必須是 YYYY-MM-DD');
    if (!Array.isArray(obj.attendance.presentIds) || !obj.attendance.presentIds.every((x) => isText(x))) {
      errors.push('attendance.presentIds 必須是字串陣列');
    }
  }

  checkArray('categories', obj.categories, errors, (c) =>
    !isObj(c) ? '必須是物件'
      : !isText(c.id) ? 'id 必須是非空字串'
        : !isText(c.label) ? 'label 必須是非空字串'
          : !isText(c.query) ? 'query 必須是非空字串' : null);

  const s = obj.settings;
  if (!isObj(s)) errors.push('settings 必須是物件');
  else {
    if (typeof s.radius !== 'number' || !Number.isFinite(s.radius) || s.radius <= 0 || s.radius > 50000) {
      errors.push('settings.radius 必須是 1～50000 的數字（公尺）');
    }
    if (!Number.isInteger(s.excludeDays) || s.excludeDays < 0 || s.excludeDays > 365) {
      errors.push('settings.excludeDays 必須是 0～365 的整數');
    }
    if (typeof s.budget !== 'string' || !BUDGET_OPTIONS.some((b) => b.id === s.budget)) {
      errors.push('settings.budget 不是有效的預算選項');
    }
    for (const k of ['includeUnknownPrice', 'openNowOnly', 'fairMode']) {
      if (typeof s[k] !== 'boolean') errors.push(`settings.${k} 必須是布林值`);
    }
  }

  checkArray('history', obj.history, errors, (h) =>
    !isObj(h) ? '必須是物件'
      : !isText(h.placeId) ? 'placeId 必須是非空字串'
        : !isDateStr(h.date) ? 'date 必須是 YYYY-MM-DD' : null);

  checkArray('payments', obj.payments, errors, (p) =>
    !isObj(p) ? '必須是物件'
      : !isText(p.memberId) ? 'memberId 必須是非空字串'
        : !isDateStr(p.date) ? 'date 必須是 YYYY-MM-DD' : null);

  checkArray('manualShops', obj.manualShops, errors, (m) =>
    !isObj(m) ? '必須是物件'
      : !isText(m.id) ? 'id 必須是非空字串'
        : !isText(m.name) ? 'name 必須是非空字串' : null);

  if (errors.length) return { ok: false, errors, data: null };

  // 只複製已知欄位，其他（包含不該出現的 apiKey 之類）一律丟掉。
  const data = {
    members: obj.members.map((m) => ({ id: m.id, name: m.name })),
    attendance: { date: obj.attendance.date, presentIds: obj.attendance.presentIds.slice() },
    categories: obj.categories.map((c) => ({ id: c.id, label: c.label, query: c.query })),
    settings: {
      radius: s.radius,
      excludeDays: s.excludeDays,
      budget: s.budget,
      includeUnknownPrice: s.includeUnknownPrice,
      openNowOnly: s.openNowOnly,
      fairMode: s.fairMode,
    },
    history: obj.history.map((h) => ({ placeId: h.placeId, date: h.date })),
    payments: obj.payments.map((p) => ({ memberId: p.memberId, date: p.date })),
    manualShops: obj.manualShops.map((m) => ({ id: m.id, name: m.name })),
  };
  return { ok: true, errors: [], data };
}

// ---------- 匯出 ----------

/** 組出匯出物件。先驗證並逐欄複製，所以即使 data 裡混進金鑰（含巢狀）也不會被匯出。 */
export function buildExport(data, now = new Date()) {
  const v = validateData(data);
  if (!v.ok) throw new Error(`資料格式不符，無法匯出：${v.errors[0]}`);
  const out = { schemaVersion: SCHEMA_VERSION, exportedAt: now.toISOString() };
  for (const f of EXPORT_FIELDS) out[f] = v.data[f];
  return out;
}

export function serializeExport(data, now = new Date()) {
  return JSON.stringify(buildExport(data, now), null, 2);
}

// ---------- 匯入 ----------

/** 解析並驗證匯入的 JSON 文字。不寫入任何東西。 */
export function parseImport(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return { ok: false, errors: ['檔案不是有效的 JSON'], data: null };
  }
  if (!isObj(obj)) return { ok: false, errors: ['檔案內容必須是物件'], data: null };
  if (obj.schemaVersion !== SCHEMA_VERSION) {
    return {
      ok: false,
      errors: [`不支援的 schemaVersion：${JSON.stringify(obj.schemaVersion)}（需要 ${SCHEMA_VERSION}）`],
      data: null,
    };
  }
  return validateData(obj);
}

// ---------- 儲存層 ----------

export function maskKey(key) {
  if (typeof key !== 'string' || key === '') return '';
  const tail = key.slice(-4);
  return `${'•'.repeat(8)}${tail}`;
}

/** storage 需實作 getItem / setItem / removeItem（同 Web Storage）。 */
export function createStore(storage) {
  return {
    /** 讀資料。內容壞掉時回預設值，並在 lastLoadError 留下原因（不會自動覆蓋原本內容）。 */
    load(now = new Date()) {
      this.lastLoadError = null;
      let raw = null;
      try {
        raw = storage.getItem(DATA_KEY);
      } catch (e) {
        this.lastLoadError = `讀取失敗：${e.message}`;
        return defaultData(now);
      }
      if (raw === null || raw === undefined) return defaultData(now);
      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        this.lastLoadError = '儲存的資料不是有效的 JSON，已改用預設值';
        return defaultData(now);
      }
      const v = validateData(parsed);
      if (!v.ok) {
        this.lastLoadError = `儲存的資料格式不符，已改用預設值：${v.errors[0]}`;
        return defaultData(now);
      }
      return v.data;
    },

    save(data) {
      const clean = {};
      for (const f of EXPORT_FIELDS) clean[f] = data[f];
      storage.setItem(DATA_KEY, JSON.stringify(clean));
    },

    /** 匯入：驗證通過才寫入；失敗時完全不寫。 */
    importText(text) {
      const r = parseImport(text);
      if (!r.ok) return r;
      this.save(r.data);
      return r;
    },

    getApiKey() {
      try {
        return storage.getItem(API_KEY_KEY) || '';
      } catch {
        return '';
      }
    },
    setApiKey(key) {
      const k = String(key).trim();
      if (k === '') throw new Error('金鑰不可為空');
      storage.setItem(API_KEY_KEY, k);
    },
    clearApiKey() {
      storage.removeItem(API_KEY_KEY);
    },
    lastLoadError: null,
  };
}
