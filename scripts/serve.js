// 零依賴靜態伺服器：node scripts/serve.js  →  http://localhost:5173
// 只提供專案根目錄底下的檔案；只綁在本機（127.0.0.1）。

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// 不該被網頁讀到的東西（測試、腳本、套件設定、隱藏檔）
const BLOCKED_TOP = new Set(['node_modules', 'test', 'scripts', '.git']);

export function createStaticServer(root = ROOT) {
  return http.createServer((req, res) => {
    const send = (status, body, type = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(body);
    };
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method Not Allowed');

    let rel;
    try {
      rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    } catch {
      return send(400, 'Bad Request');
    }
    if (rel.includes('\0')) return send(400, 'Bad Request');
    if (rel.endsWith('/')) rel += 'index.html';

    const file = path.resolve(root, `.${rel}`);
    const relToRoot = path.relative(root, file);
    if (relToRoot.startsWith('..') || path.isAbsolute(relToRoot)) return send(403, 'Forbidden');
    const top = relToRoot.split(path.sep)[0];
    if (BLOCKED_TOP.has(top) || top.startsWith('.')) return send(404, 'Not Found');

    fs.readFile(file, (err, buf) => {
      if (err) return send(404, 'Not Found');
      const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      send(200, req.method === 'HEAD' ? '' : buf, type);
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 5173;
  createStaticServer().listen(port, '127.0.0.1', () => {
    console.log(`今天吃什麼：http://localhost:${port}  （Ctrl+C 結束）`);
  });
}
