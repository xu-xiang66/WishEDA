import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { publicSetup, saveSetup, testModel, greetingModel } from './setup.mjs';
import { chatWish } from './wish-agent.mjs';
import {
  startGuideWish,
  answerGuideWish,
  planGuideWish,
  packageGuideWish,
  packageShowcase,
  resolveGuideFile,
  resolveShowcaseFile,
  sessionSnapshot,
  downloadPathForSession,
  downloadPathForShowcase,
  contentTypeFor,
  appendGuideEvent
} from './guide-api.mjs';
import { proStatus, proOpen, proDrc, proAgent, proPcbs } from './pro-tools.mjs';
import { proRender } from './pro-render.mjs';
import { probeMoveWithReflection } from './pro-write.mjs';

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

async function readJsonBody(req, limit = 512 * 1024) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error('请求体过大');
  }
  try {
    return JSON.parse(body || '{}');
  } catch {
    throw new Error('请求体不是合法 JSON');
  }
}

function sendJson(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(value));
}

function sendFile(res, filePath, { download = false } = {}) {
  const stat = fs.statSync(filePath);
  const name = path.basename(filePath);
  res.writeHead(200, {
    'content-type': contentTypeFor(filePath),
    'content-length': stat.size,
    'cache-control': 'no-store',
    ...(download ? { 'content-disposition': `attachment; filename="${encodeURIComponent(name)}"` } : {})
  });
  fs.createReadStream(filePath).pipe(res);
}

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

      if (req.method === 'GET' && url.pathname === '/api/setup/status') {
        sendJson(res, 200, publicSetup(root));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/tools/status') {
        try {
          sendJson(res, 200, await proStatus(root));
        } catch (e) {
          sendJson(res, 200, {
            ok: false,
            available: false,
            error: e?.message || String(e),
            sessions: [],
            projects: []
          });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/tools/open') {
        try {
          const input = await readJsonBody(req, 64 * 1024);
          const result = await proOpen(root, input.projectPath);
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: e?.code || 'PRO_OPEN_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/tools/drc') {
        try {
          const input = await readJsonBody(req, 64 * 1024);
          const result = await proDrc(root, input.projectPath, { pcb: input.pcb, session: input.session });
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: e?.code || 'PRO_DRC_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/tools/pcbs') {
        try {
          const input = await readJsonBody(req, 16 * 1024);
          sendJson(res, 200, await proPcbs(root, input.projectPath));
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: e?.code || 'PRO_PCBS_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/tools/render') {
        try {
          const input = await readJsonBody(req, 64 * 1024);
          const result = await proRender(root, input.projectPath, { pcb: input.pcb });
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: e?.code || 'PRO_RENDER_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/tools/write-probe') {
        try {
          const input = await readJsonBody(req, 64 * 1024);
          const result = await probeMoveWithReflection(root, input.projectPath, {
            pcb: input.pcb,
            ref: input.ref,
            dxMm: input.dxMm,
            dyMm: input.dyMm,
            confirm: input.confirm === true
          });
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: e?.code || 'PRO_WRITE_PROBE_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/tools/agent') {
        try {
          const input = await readJsonBody(req, 128 * 1024);
          const result = await proAgent(root, {
            projectPath: input.projectPath,
            wish: input.wish,
            allowWrite: Boolean(input.allowWrite),
            confirm: input.confirm === true
          });
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: e?.code || 'PRO_AGENT_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/setup/test') {
        try {
          const input = await readJsonBody(req, 64 * 1024);
          const result = await testModel(input);
          sendJson(res, 200, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'MODEL_TEST_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/setup/save') {
        try {
          const input = await readJsonBody(req, 64 * 1024);
          const result = saveSetup(root, input);
          sendJson(res, 200, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'SETUP_SAVE_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/setup/greeting') {
        try {
          const input = await readJsonBody(req, 16 * 1024);
          sendJson(res, 200, await greetingModel(root, input));
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'GREETING_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/guide/event') {
        try {
          const input = await readJsonBody(req, 16 * 1024);
          sendJson(res, 200, appendGuideEvent(root, input));
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/wish/chat') {
        try {
          const input = await readJsonBody(req, 128 * 1024);
          const result = await chatWish(root, input);
          sendJson(res, 200, result);
        } catch (e) {
          const status = e?.code === 'MODEL_NOT_CONFIGURED' ? 409 : 422;
          sendJson(res, status, {
            ok: false,
            error: { code: e?.code || 'AGENT_CHAT_FAILED', message: e?.message || String(e), raw: e?.raw }
          });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/wish/start') {
        try {
          const input = await readJsonBody(req);
          const result = startGuideWish(root, input);
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'WISH_START_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/wish/session') {
        try {
          const result = sessionSnapshot(root, { sessionId: url.searchParams.get('session') });
          sendJson(res, result.ok ? 200 : 404, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'SESSION_READ_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/wish/answer') {
        try {
          const input = await readJsonBody(req);
          const result = answerGuideWish(root, input);
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'WISH_ANSWER_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/wish/plan') {
        try {
          const input = await readJsonBody(req);
          const result = planGuideWish(root, input);
          sendJson(res, result.ok ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'WISH_PLAN_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/wish/package') {
        try {
          const input = await readJsonBody(req);
          const result = await packageGuideWish(root, input);
          sendJson(res, result.ok || result.status === 'blocked' ? 200 : 422, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'WISH_PACKAGE_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/wish/download') {
        try {
          const file = downloadPathForSession(root, { sessionId: url.searchParams.get('session') });
          if (!fs.existsSync(file)) throw new Error('还没有生成交付包 ZIP。');
          sendFile(res, file, { download: true });
        } catch (e) {
          sendJson(res, 404, { ok: false, error: { message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/wish/file') {
        try {
          const file = resolveGuideFile(root, {
            sessionId: url.searchParams.get('session'),
            filePath: url.searchParams.get('path')
          });
          sendFile(res, file);
        } catch (e) {
          sendJson(res, 404, { ok: false, error: { message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/showcase/package') {
        try {
          const input = await readJsonBody(req, 16 * 1024);
          const result = await packageShowcase(root, { confirmSubmit: Boolean(input.confirmSubmit) });
          sendJson(res, 200, result);
        } catch (e) {
          sendJson(res, 422, { ok: false, error: { code: 'SHOWCASE_FAILED', message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/showcase/download') {
        try {
          const file = downloadPathForShowcase(root);
          if (!fs.existsSync(file)) throw new Error('还没有生成完整样板交付包。');
          sendFile(res, file, { download: true });
        } catch (e) {
          sendJson(res, 404, { ok: false, error: { message: e?.message || String(e) } });
        }
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/showcase/file') {
        try {
          const file = resolveShowcaseFile(root, { filePath: url.searchParams.get('path') });
          sendFile(res, file);
        } catch (e) {
          sendJson(res, 404, { ok: false, error: { message: e?.message || String(e) } });
        }
        return;
      }

      if (url.pathname === '/health') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, root }));
        return;
      }
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      if (rel.startsWith('/.wisheda') || rel.startsWith('/work') || rel.includes('/.wisheda/')) {
        res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('forbidden');
        return;
      }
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

