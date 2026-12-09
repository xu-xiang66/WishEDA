/**
 * 专业工具交接 UI 实跑：真实 Chrome + CDP。
 * 前置：viewer 服务 8791、嘉立创EDA专业版已启动。
 * 运行：node scripts/pro-tools-ui-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve('.');
const BASE = (process.env.WISHEDA_URL || 'http://127.0.0.1:8791').replace(/\/+$/, '');
const PORT = Number(process.env.CDP_PORT || 9226);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(ROOT, 'reports', process.env.WISHEDA_UI_OUT || 'v0.12.0-pro-ui');
const PROFILE = path.join(ROOT, 'dist', `chrome-profile-pro-${process.pid}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(url); if (r.ok) return true; } catch { /* retry */ }
    await sleep(250);
  }
  throw new Error(`等待 ${url} 超时`);
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result);
      }
    });
  }
  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP 连接失败')), { once: true });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  await waitHttp(`${BASE}/health`);
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1440,1000', 'about:blank'
  ], { stdio: 'ignore' });
  try {
    await waitHttp(`http://127.0.0.1:${PORT}/json/version`);
    const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`${BASE}/`)}`, { method: 'PUT' })).json();
    const cdp = new CDP(created.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || '页面脚本异常');
      return r.result?.value;
    };
    const waitFor = async (expression, timeoutMs, label) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (await evalJs(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return true;
        await sleep(200);
      }
      throw new Error(`等待超时：${label}`);
    };
    const shot = async (name) => {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(r.data, 'base64'));
      console.log(`[screenshot] ${path.join(OUT, `${name}.png`)}`);
    };
    await waitFor('document.querySelector("#nvChatInput")', 20000, '对话输入框');
    await sleep(1200);
    await shot('01-pro-status');
    console.log('[status]', JSON.stringify(await evalJs(`({
      badge: document.querySelector('#nvProBadge')?.innerText,
      model: document.querySelector('.nv-model')?.innerText
    })`)));

    await evalJs(`(() => {
      const el = document.querySelector('#nvChatInput');
      el.value = '不要画了，直接用嘉立创EDA专业版检查 PCB4 的真实 DRC';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#nvChatSend').click();
      return true;
    })()`);
    await waitFor('document.querySelector(".nv-pro-card")', 30000, '专业工具交接卡');
    await waitFor(`(() => {
      const s = document.querySelector('[data-pro-pcb]');
      return !!s && !s.disabled && s.options.length > 1;
    })()`, 30000, 'PCB 列表');
    await sleep(300);
    await shot('02-pro-handoff');
    console.log('[handoff]', JSON.stringify(await evalJs(`({
      badge: document.querySelector('#nvProBadge')?.innerText,
      card: document.querySelector('.nv-pro-card')?.innerText,
      messages: document.querySelectorAll('#nvChatLog .nv-msg.ok').length
    })`)));
    const errs = [];
    cdp.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.method === 'Runtime.exceptionThrown') errs.push(m.params?.exceptionDetails?.text || 'exception');
    });
    const action = process.env.PRO_ACTION;
    if (action) {
      await evalJs(`document.querySelector('[data-pro="${action}"]').click()`);
      await waitFor(`(() => {
        const t = document.querySelector('[data-pro-result]')?.innerText || '';
        return t.length > 8 && !t.includes('正在') && !t.includes('…');
      })()`, 180000, `专业工具动作 ${action}`);
      await sleep(500);
      await shot(`03-pro-${action}`);
      console.log(`[${action}]`, JSON.stringify(await evalJs(`({
        result: document.querySelector('[data-pro-result]')?.innerText,
        badge: document.querySelector('#nvProBadge')?.innerText
      })`)));
    }
    if (errs.length) throw new Error('页面异常：' + errs.join('; '));
    console.log('[done]', JSON.stringify({ out: OUT }));
  } finally {
    try { chrome.kill(); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('FAIL:', e.message); process.exitCode = 1; });
