'use strict';
/**
 * 校园跑腿 - 后端服务入口
 * 使用 Node.js 原生 http 模块，零第三方依赖。
 * 启动：node server.js   （默认端口 3000，可用环境变量 PORT 覆盖）
 * 同时托管前端页面：浏览器打开 http://localhost:3000
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { handleApiRequest } = require('../api/router');

const PORT = process.env.PORT || 3000;
const FRONTEND_DIR = path.join(__dirname, '..', 'frontend');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  rel = decodeURIComponent(rel).replace(/^\/+/, '');
  let filePath = path.join(FRONTEND_DIR, rel);
  // 防止目录穿越
  if (!filePath.startsWith(FRONTEND_DIR)) {
    res.writeHead(403); return res.end('Forbidden');
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(FRONTEND_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  // 跨域设置（方便前端用 file:// 或其他端口访问）
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(204); return res.end();
  }

  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch (_) {
    res.writeHead(400); return res.end('Bad Request');
  }

  try {
    if (url.pathname.startsWith('/api/')) {
      const handled = await handleApiRequest(req, res, url);
      if (handled === false) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ code: 1, message: '接口不存在' }));
      }
      return;
    }
    serveStatic(res, url.pathname);
  } catch (err) {
    console.error('[server error]', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ code: 1, message: '服务器内部错误' }));
    }
  }
});

server.listen(PORT, () => {
  console.log('==============================================');
  console.log('  校园跑腿服务已启动');
  console.log(`  本地访问： http://localhost:${PORT}`);
  console.log(`  API 地址： http://localhost:${PORT}/api`);
  console.log('  按 Ctrl+C 停止服务');
  console.log('==============================================');
});
