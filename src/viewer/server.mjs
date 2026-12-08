import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.obj': 'text/plain; charset=utf-8',
  '.mtl': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm'
};

export function createViewerServer(rootDir, opts = {}) {
  const root = path.resolve(rootDir);
  const onModel = typeof opts.onModel === 'function' ? opts.onModel : null;
  const onProduct = typeof opts.onProduct === 'function' ? opts.onProduct : null;
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (req.method === 'POST' && url.pathname === '/api/product') {
        if (!onProduct) {
          res.writeHead(501, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: { message: '当前 viewer 未启用 /api/product' } }));
          return;
        }
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 256 * 1024) throw new Error('请求体超过 256KB');
        }
        let input;
        try {
          input = JSON.parse(body || '{}');
        } catch {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: { message: '请求体不是合法 JSON' } }));
          return;
        }
        const selected = Array.isArray(input.selected) ? input.selected.map(String) : undefined;
        const result = await onProduct(selected);
        res.writeHead(result.ok ? 200 : 422, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/model') {
        if (!onModel) {
          res.writeHead(501, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: { message: '当前 viewer 未启用 /api/model' } }));
          return;
        }
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 64 * 1024) throw new Error('请求体超过 64KB');
        }
        let input;
        try {
          input = JSON.parse(body || '{}');
        } catch {
          res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: { message: '请求体不是合法 JSON' } }));
          return;
        }
        const result = await onModel(String(input.wish || ''));
        res.writeHead(result.ok ? 200 : 422, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(result));
        return;
      }
      if (url.pathname === '/health') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, root }));
        return;
      }
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const target = path.resolve(root, '.' + rel);
      if (target !== root && !target.startsWith(root + path.sep)) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('forbidden');
        return;
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('not found: ' + rel);
        return;
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, {
        'content-type': MIME[ext] || 'application/octet-stream',
        'cache-control': 'no-store'
      });
      fs.createReadStream(target).pipe(res);
    } catch (e) {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('server error: ' + (e?.message || e));
    }
  });
}

export function startViewer({ rootDir, port = 4173, host = '127.0.0.1', onModel, onProduct } = {}) {
  const server = createViewerServer(rootDir, { onModel, onProduct });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      resolve({ server, port: addr.port, host, url: `http://${host}:${addr.port}/` });
    });
  });
}
