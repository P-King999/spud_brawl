/**
 * SPUD BRAWL 本地开发服务器（零依赖，Node 18+）
 *
 *   node server.js
 *   然后打开 http://127.0.0.1:7788/
 *
 * 作用有两个：
 *   1. 用 http 打开页面，避免 file:// 下的一些限制
 *   2. 接收游戏里「波次评分」的 POST /feedback，直接追加到 logs/feedback.jsonl
 *      —— 你玩完直接跟我说"看日志"，我就能读到这份文件做调整
 *
 * 环境变量：PORT（默认 7788）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 7788);
const LOG_DIR = path.join(ROOT, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'feedback.jsonl');
fs.mkdirSync(LOG_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  // 收评分日志
  if (req.method === 'POST' && url.pathname === '/feedback') {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 64 * 1024) req.destroy();
    });
    req.on('end', () => {
      const line = body.replace(/\r?\n/g, ' ').trim();
      if (line) {
        fs.appendFile(LOG_FILE, line + '\n', (err) => {
          if (err) console.error('[log] 写入失败', err.message);
        });
      }
      res.writeHead(204, CORS);
      res.end();
    });
    return;
  }

  // 静态文件
  let p = decodeURIComponent(url.pathname);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) {
    res.writeHead(403, CORS);
    res.end('forbidden');
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, CORS);
      res.end('not found');
      return;
    }
    res.writeHead(200, Object.assign({
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    }, CORS));
    res.end(buf);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('SPUD BRAWL dev server  →  http://127.0.0.1:' + PORT + '/');
  console.log('评分日志                →  ' + LOG_FILE);
});
