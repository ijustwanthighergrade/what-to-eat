import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticServer } from '../scripts/serve.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js'));

test('伺服器：index.html 與其引用的每個 js/css 都回 200，且路徑穿越被擋', async () => {
  const server = createStaticServer(ROOT);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  try {
    const html = await (await fetch(`${base}/index.html`)).text();
    assert.ok(html.includes('今天吃什麼'));
    const refs = [...html.matchAll(/(?:src|href)="((?:js|css)\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 2);
    const all = new Set([...refs, ...jsFiles.map((f) => `js/${f}`), 'css/style.css']);
    for (const ref of all) {
      const res = await fetch(`${base}/${ref}`);
      assert.equal(res.status, 200, ref);
      await res.arrayBuffer();
    }
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.equal((await fetch(`${base}/nope.js`)).status, 404);
    assert.equal((await fetch(`${base}/package.json`)).status, 200);
    assert.equal((await fetch(`${base}/test/pick.test.js`)).status, 404);
    const raw = await new Promise((resolve) => {
      import('node:http').then(({ default: http }) => {
        http.get({ host: '127.0.0.1', port, path: '/..%2fpackage.json' }, (res) => { res.resume(); resolve(res.statusCode); });
      });
    });
    assert.notEqual(raw, 200);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('純函式模組不引用 DOM 或 google 全域物件', () => {
  for (const f of ['pick.js', 'shops.js', 'fairness.js', 'storage.js', 'config.js', 'dates.js']) {
    const src = read(`js/${f}`).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/\b(document|window|localStorage|navigator)\b/.test(src), `${f} 不該碰 DOM`);
    assert.ok(!/\bgoogle\b/.test(src), `${f} 不該引用 google`);
  }
});

test('安全：程式碼不使用 innerHTML / outerHTML / document.write / eval', () => {
  for (const f of jsFiles) {
    const src = read(`js/${f}`);
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/.test(src), `${f} 含不安全的 API`);
  }
});

test('不含 API 金鑰樣式字串、不 log 金鑰、沒有 dependencies', () => {
  const files = [...jsFiles.map((f) => `js/${f}`), 'index.html', 'README.md', 'docs/金鑰申請教學.md', 'package.json'];
  for (const f of files) {
    assert.ok(!/AIza[0-9A-Za-z_-]{20,}/.test(read(f)), `${f} 疑似含金鑰`);
  }
  for (const f of jsFiles) {
    const src = read(`js/${f}`);
    for (const line of src.split('\n')) {
      if (/console\.(log|info|debug|error)/.test(line)) assert.ok(!/key/i.test(line), `${f}：log 行含 key：${line}`);
    }
  }
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.type, 'module');
  assert.ok(!pkg.dependencies && !pkg.devDependencies);
  assert.equal(pkg.scripts.test, 'node --test');
});

test('不引用其他 CDN／外部資源（只有 Google 官方載入的 maps.googleapis.com）', () => {
  const html = read('index.html');
  const css = read('css/style.css');
  assert.ok(!/<script[^>]+src="https?:/.test(html));
  assert.ok(!/<link[^>]+href="https?:\/\/[^"]*\.(css|woff2?)/.test(html));
  assert.ok(!/@import|url\(\s*['"]?https?:/.test(css));
  for (const f of jsFiles) {
    const code = read(`js/${f}`).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const hosts = [...code.matchAll(/https?:\/\/([a-z0-9.${}-]+)/gi)].map((m) => m[1]);
    for (const hname of hosts) {
      assert.ok(/googleapis|^localhost|^www\.w3\.org|^\$\{c\}apis/.test(hname) || hname.startsWith('maps.'),
        `${f} 引用了意外的主機 ${hname}`);
    }
  }
});

test('產品程式沒有示範資料或假店家模式', () => {
  for (const f of jsFiles) {
    assert.ok(!/demo|mock|fake|示範資料|假店家/i.test(read(`js/${f}`)), `${f} 疑似含示範資料`);
  }
});
