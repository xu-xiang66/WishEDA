/**
 * 上下文贯通的写入实跑：
 * 1) 真实 Chrome 发专业工具消息，生成交接卡
 * 2) 在卡片里选一个非默认、带元件的工程 "WishEDA Context 20261209" + PCB4
 * 3) 再发“把 C1 往右挪 1mm”，话里不提 PCB
 * 4) 断言提案沿用工程/PCB，并显示“沿用专业工具卡”
 * 5) 点击确认，等 DRC 结果，验证源工程 SHA256 未变
 *
 * 前置：viewer 8791、嘉立创EDA专业版已启动、副本工程已存在。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const ROOT = path.resolve('.');
const BASE = (process.env.WISHEDA_URL || 'http://127.0.0.1:8791').replace(/\/+$/, '');
const PORT = Number(process.env.CDP_PORT || 9229);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(ROOT, 'reports', process.env.WISHEDA_UI_OUT || 'v0.15.0-context-write');
const PROFILE = path.join(ROOT, 'dist', `chrome-profile-context-write-${process.pid}`);
const PROJECT_NAME = process.env.WISHEDA_CONTEXT_PROJECT || 'WishEDA Context 20261209';
const PCB = process.env.WISHEDA_CONTEXT_PCB || 'PCB4';
const SOURCE = path.join(ROOT, '.staging', PROJECT_NAME, 'WishEDA Smoke 20261208.eprj3');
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
  if (!fs.existsSync(SOURCE)) throw new Error(`缺少测试工程：${SOURCE}`);
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  await waitHttp(`${BASE}/health`);
  const hashBefore = sha256(SOURCE);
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
    const send = async (message) => {
      await evalJs(`(() => {
        const el = document.querySelector('#nvChatInput');
        el.value = ${JSON.stringify(message)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        document.querySelector('#nvChatSend').click();
        return true;
      })()`);
    };

    await waitFor('document.querySelector("#nvChatInput")', 20000, '对话输入框');
    await sleep(600);
    await send('不要画了，直接用嘉立创EDA专业版检查 PCB4 的真实 DRC');
    await waitFor('document.querySelector(".nv-pro-card")', 30000, '专业工具交接卡');
    await waitFor(`(() => {
      const s = document.querySelector('[data-pro-project]');
      return !!s && s.options.length > 1;
    })()`, 30000, '工程下拉');

    const picked = await evalJs(`(() => {
      const s = document.querySelector('[data-pro-project]');
      const opt = Array.from(s.options).find((o) => o.textContent.startsWith(${JSON.stringify(PROJECT_NAME)}));
      if (!opt) return null;
      s.value = opt.value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return { value: opt.value, text: opt.textContent };
    })()`);
    if (!picked) throw new Error(`没有找到上下文测试工程：${PROJECT_NAME}`);
    console.log('[picked-project]', JSON.stringify(picked));

    await waitFor(`(() => {
      const s = document.querySelector('[data-pro-pcb]');
      return !!s && !s.disabled && Array.from(s.options).some((o) => o.value === ${JSON.stringify(PCB)});
    })()`, 90000, `${PCB} 列表`);
    await evalJs(`(() => {
      const s = document.querySelector('[data-pro-pcb]');
      s.value = ${JSON.stringify(PCB)};
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return s.value;
    })()`);
    await sleep(300);
    await shot('01-context-selected');

    await send('把 C1 往右挪 1mm，看看会不会碰线');
    await waitFor('document.querySelector(".nv-write-card")', 30000, '受控试移提案卡');
    await waitFor(`(() => {
      const s = document.querySelector('[data-w-pcb]');
      const b = document.querySelector('[data-w="confirm"]');
      return !!s && !s.disabled && s.options.length > 1 && !!b && !b.disabled;
    })()`, 30000, '提案 PCB 列表与确认按钮');
    await sleep(300);
    await shot('02-context-write-proposal');
    const proposal = await evalJs(`({
      project: document.querySelector('[data-w-project]')?.selectedOptions?.[0]?.textContent,
      pcb: document.querySelector('[data-w-pcb]')?.value,
      context: document.querySelector('[data-w-context]')?.innerText,
      state: document.querySelector('.nv-write-state')?.innerText,
      result: document.querySelector('[data-w-result]')?.innerText
    })`);
    console.log('[proposal]', JSON.stringify(proposal));
    if (!String(proposal.project || '').startsWith(PROJECT_NAME)) throw new Error(`没有沿用上下文工程：${proposal.project}`);
    if (proposal.pcb !== PCB) throw new Error(`没有沿用上下文 PCB：${proposal.pcb}`);
    if (!/工程/.test(proposal.context || '') || !/PCB/.test(proposal.context || '')) throw new Error(`上下文标记不完整：${proposal.context}`);
    if (proposal.state !== '未执行') throw new Error(`提案状态不对：${proposal.state}`);

    await evalJs(`document.querySelector('[data-w="confirm"]').click()`);
    await waitFor(`(() => {
      const t = document.querySelector('[data-w-result]')?.innerText || '';
      const s = document.querySelector('.nv-write-state')?.innerText || '';
      return t.includes('DRC') && !t.includes('等待确认') && !t.includes('执行中') && s !== '执行中…';
    })()`, 240000, '受控试移结果');
    await sleep(500);
    await shot('03-context-write-result');
    const result = await evalJs(`({
      state: document.querySelector('.nv-write-state')?.innerText,
      result: document.querySelector('[data-w-result]')?.innerText
    })`);
    console.log('[result]', JSON.stringify(result));
    if (result.state !== '已完成') throw new Error(`执行状态不对：${result.state}`);
    const hashAfter = sha256(SOURCE);
    console.log('[source-unchanged]', JSON.stringify({ same: hashBefore === hashAfter, hashBefore, hashAfter }));
    if (hashBefore !== hashAfter) throw new Error('源工程被改动');
    console.log('[done]', JSON.stringify({ out: OUT }));
  } finally {
    try { chrome.kill(); } catch { /* ignore */ }
  }
}

main().catch((e) => { console.error('FAIL:', e.message); process.exitCode = 1; });
