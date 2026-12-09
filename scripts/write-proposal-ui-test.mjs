/**
 * 许愿对话里的受控试移提案 UI 实跑：
 * 1) 真实 Chrome 在聊天框输入“把 C1 往右挪 1mm…PCB4”
 * 2) 等待提案卡出现，确认它不是直接执行
 * 3) 点击“确认试移（只写副本）”
 * 4) 等待 DRC 结果并截图
 *
 * 前置：viewer 8791、嘉立创EDA专业版已启动、WishEDA Product 工程存在。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const ROOT = path.resolve('.');
const BASE = (process.env.WISHEDA_URL || 'http://127.0.0.1:8791').replace(/\/+$/, '');
const PORT = Number(process.env.CDP_PORT || 9227);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(ROOT, 'reports', process.env.WISHEDA_UI_OUT || 'v0.14.0-write-proposal');
const PROFILE = path.join(ROOT, 'dist', `chrome-profile-write-${process.pid}`);
const SOURCE = path.join(ROOT, '.staging', 'WishEDA Product 20261208', 'WishEDA Smoke 20261208.eprj3');
const MESSAGE = process.env.WISH_MESSAGE || '把 C1 往右挪 1mm，看看会不会碰线，PCB4';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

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
  const hashBefore = fs.existsSync(SOURCE) ? sha256(SOURCE) : null;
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
    await sleep(800);
    await evalJs(`(() => {
      const el = document.querySelector('#nvChatInput');
      el.value = ${JSON.stringify(MESSAGE)};
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('#nvChatSend').click();
      return true;
    })()`);
    await waitFor('document.querySelector(".nv-write-card")', 30000, '受控试移提案卡');
    await waitFor(`(() => {
      const s = document.querySelector('[data-w-pcb]');
      const b = document.querySelector('[data-w="confirm"]');
      return !!s && !s.disabled && s.options.length > 1 && !!b && !b.disabled;
    })()`, 30000, 'PCB 列表与确认按钮');
    await sleep(400);
    await shot('01-write-proposal');
    const proposal = await evalJs(`({
      card: document.querySelector('.nv-write-card')?.innerText,
      state: document.querySelector('.nv-write-state')?.innerText,
      confirmDisabled: document.querySelector('[data-w="confirm"]')?.disabled,
      project: document.querySelector('[data-w-project]')?.selectedOptions?.[0]?.textContent,
      pcb: document.querySelector('[data-w-pcb]')?.value,
      result: document.querySelector('[data-w-result]')?.innerText
    })`);
    console.log('[proposal]', JSON.stringify(proposal));
    if (proposal.state !== '未执行') throw new Error(`提案状态不对：${proposal.state}`);
    if (proposal.confirmDisabled) throw new Error('确认按钮不应被禁用');

    await evalJs(`document.querySelector('[data-w="confirm"]').click()`);
    await waitFor(`(() => {
      const t = document.querySelector('[data-w-result]')?.innerText || '';
      const s = document.querySelector('.nv-write-state')?.innerText || '';
      return t.includes('DRC') && !t.includes('等待确认') && !t.includes('执行中') && s !== '执行中…';
    })()`, 240000, '受控试移结果');
    await sleep(500);
    await shot('02-write-result');
    const result = await evalJs(`({
      state: document.querySelector('.nv-write-state')?.innerText,
      result: document.querySelector('[data-w-result]')?.innerText
    })`);
    console.log('[result]', JSON.stringify(result));
    const hashAfter = fs.existsSync(SOURCE) ? sha256(SOURCE) : null;
    console.log('[source-unchanged]', JSON.stringify({ same: hashBefore === hashAfter, hashBefore, hashAfter }));
    console.log('[done]', JSON.stringify({ out: OUT }));
  } finally {
    try { chrome.kill(); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('FAIL:', e.message); process.exitCode = 1; });
