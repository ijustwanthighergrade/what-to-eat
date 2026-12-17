import test from 'node:test';
import assert from 'node:assert/strict';
import {
  API_KEY_KEY, DATA_KEY, EXPORT_FIELDS, buildExport, createStore, defaultData,
  maskKey, parseImport, serializeExport, validateData,
} from '../js/storage.js';

class FakeStorage {
  constructor() { this.m = new Map(); this.writes = 0; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.writes++; this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

const NOW = new Date('2026-12-16T10:00:00');
const sampleData = () => {
  const d = defaultData(NOW);
  d.members = [{ id: 'm1', name: '小明' }, { id: 'm2', name: '小華' }];
  d.attendance = { date: '2026-12-16', presentIds: ['m1'] };
  d.history = [{ placeId: 'ChIJabc', date: '2026-12-15' }];
  d.payments = [{ memberId: 'm1', date: '2026-12-14' }];
  d.manualShops = [{ id: 'x1', name: '巷口麵店' }];
  return d;
};

test('匯出不含金鑰（即使金鑰在儲存層、甚至混進 data 物件）', () => {
  const st = new FakeStorage();
  const store = createStore(st);
  store.setApiKey('TEST_KEY_1234');
  const data = sampleData();
  data.apiKey = 'TEST_KEY_1234';            // 故意混進去
  data.settings.apiKey = 'TEST_KEY_1234';   // 巢狀也試一次（settings 會被逐欄複製）
  const text = serializeExport(data, NOW);
  assert.ok(!text.includes('TEST_KEY'), '匯出文字不該含金鑰');
  const obj = JSON.parse(text);
  assert.equal(obj.schemaVersion, 1);
  assert.equal(obj.exportedAt, NOW.toISOString());
  assert.deepEqual(Object.keys(obj).sort(), ['schemaVersion', 'exportedAt', ...EXPORT_FIELDS].sort());
  assert.ok(!('apiKey' in obj));
});

test('金鑰與資料分開存放，且存資料時不會帶金鑰', () => {
  const st = new FakeStorage();
  const store = createStore(st);
  store.setApiKey('TEST_KEY_1234');
  store.save({ ...sampleData(), apiKey: 'TEST_KEY_1234' });
  assert.equal(st.getItem(API_KEY_KEY), 'TEST_KEY_1234');
  assert.ok(!st.getItem(DATA_KEY).includes('TEST_KEY'));
  store.clearApiKey();
  assert.equal(store.getApiKey(), '');
});

test('匯出再匯入可以還原（round trip）', () => {
  const data = sampleData();
  const r = parseImport(serializeExport(data, NOW));
  assert.equal(r.ok, true, r.errors.join());
  assert.deepEqual(r.data, data);
});

test('匯入拒絕壞 schema，且不寫入任何東西', () => {
  const good = buildExport(sampleData(), NOW);
  const cases = {
    'JSON 壞掉': '{not json',
    '不是物件': '[1,2]',
    'schemaVersion 錯': JSON.stringify({ ...good, schemaVersion: 2 }),
    '缺 schemaVersion': JSON.stringify({ ...good, schemaVersion: undefined }),
    '缺欄位 members': JSON.stringify({ ...good, members: undefined }),
    'members 型別錯': JSON.stringify({ ...good, members: 'abc' }),
    'member 沒有 name': JSON.stringify({ ...good, members: [{ id: 'm1' }] }),
    'history 日期壞': JSON.stringify({ ...good, history: [{ placeId: 'a', date: '2026-13-40' }] }),
    'payments 缺 memberId': JSON.stringify({ ...good, payments: [{ date: '2026-12-01' }] }),
    'settings.budget 非法': JSON.stringify({ ...good, settings: { ...good.settings, budget: 'free-lunch' } }),
    'settings.radius 非數字': JSON.stringify({ ...good, settings: { ...good.settings, radius: '1000' } }),
    'attendance.presentIds 非陣列': JSON.stringify({ ...good, attendance: { date: '2026-12-16', presentIds: 'm1' } }),
  };
  for (const [name, text] of Object.entries(cases)) {
    const st = new FakeStorage();
    const store = createStore(st);
    store.save(sampleData()); // 先有舊資料
    const before = st.getItem(DATA_KEY);
    const writesBefore = st.writes;
    const r = store.importText(text);
    assert.equal(r.ok, false, `${name} 應該被拒絕`);
    assert.ok(r.errors.length > 0 && r.errors.every((e) => typeof e === 'string' && e !== ''), name);
    assert.equal(st.writes, writesBefore, `${name}：不該寫入`);
    assert.equal(st.getItem(DATA_KEY), before, `${name}：舊資料不該被動到`);
  }
});

test('匯入合格資料才會寫入，而且多餘欄位（含 apiKey）被丟掉', () => {
  const st = new FakeStorage();
  const store = createStore(st);
  const obj = { ...buildExport(sampleData(), NOW), apiKey: 'TEST_KEY_X', extra: 1 };
  const r = store.importText(JSON.stringify(obj));
  assert.equal(r.ok, true);
  const saved = st.getItem(DATA_KEY);
  assert.ok(!saved.includes('TEST_KEY_X') && !saved.includes('extra'));
  assert.deepEqual(store.load(NOW).members, sampleData().members);
});

test('load：空儲存回預設值；壞資料回預設值並記錄原因，不覆蓋原內容', () => {
  const st = new FakeStorage();
  const store = createStore(st);
  assert.deepEqual(store.load(NOW), defaultData(NOW));
  assert.equal(store.lastLoadError, null);
  st.m.set(DATA_KEY, '{oops');
  assert.deepEqual(store.load(NOW), defaultData(NOW));
  assert.match(store.lastLoadError, /JSON/);
  assert.equal(st.getItem(DATA_KEY), '{oops');
  st.m.set(DATA_KEY, JSON.stringify({ members: 1 }));
  assert.ok(store.load(NOW).categories.length === 12);
  assert.ok(store.lastLoadError);
});

test('預設類別有 12 個，query 等於 label', () => {
  const d = defaultData(NOW);
  assert.equal(d.categories.length, 12);
  assert.ok(d.categories.every((c) => c.query === c.label && c.id));
  assert.equal(validateData(d).ok, true);
});

test('maskKey 只露後 4 碼；空金鑰不能儲存', () => {
  assert.equal(maskKey('TEST_KEY_1234'), '••••••••1234');
  assert.ok(!maskKey('TEST_KEY_1234').includes('TEST'));
  assert.equal(maskKey(''), '');
  const store = createStore(new FakeStorage());
  assert.throws(() => store.setApiKey('   '));
});
