/**
 * 对话建模实跑：真实 Chrome + CDP，逐句调用本机模型，检查场景/PCB 是否更新。
 * 前置：node bin/wisheda.mjs viewer --port 8791；viewer/.wisheda/config.json 已接入模型。
 * 运行：node scripts/agent-chat-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve('.');
const BASE = (process.env.WISHEDA_URL || 'http://127.0.0.1:8791').replace(/\/+$/, '');
const PORT = Number(process.env.CDP_PORT || 9224);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT_NAME = process.env.WISHEDA_UI_OUT || 'v0.10.0-agent-chat';
const OUT = path.isAbsolute(OUT_NAME) ? OUT_NAME : path.join(ROOT, 'reports', OUT_NAME);
const LOG_PREFIX = process.env.WISHEDA_LOG_PREFIX || 'v0.10.0-agent-chat';
const PROFILE = path.join(ROOT, 'dist', `chrome-profile-agent-${process.pid}`);
const LOG = [];

function log(step, data = {}) {
  const row = { at: new Date().toISOString(), step, ...data };
  LOG.push(row);
  console.log(`[${step}]`, JSON.stringify(data));
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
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
    this.events = [];
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
        else p.resolve(msg.result);
      } else if (msg.method) this.events.push(msg);
    });
  }
  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')), { once: true });
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  await waitHttp(`${BASE}/health`);
  const setup = await (await fetch(`${BASE}/api/setup/status`)).json();
  if (!setup.configured) throw new Error('没有接入模型：先 POST /api/setup/save 写入本机配置');
  log('setup', { provider: setup.provider, baseUrl: setup.baseUrl, model: setup.model, masked: setup.apiKeyMasked });

  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1440,1000', 'about:blank'
  ], { stdio: 'ignore' });

  let cdp;
  try {
    await waitHttp(`http://127.0.0.1:${PORT}/json/version`);
    const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`${BASE}/`)}`, { method: 'PUT' })).json();
    cdp = new CDP(created.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });

    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || '页面脚本异常');
      return r.result?.value;
    };
    const waitFor = async (expression, timeoutMs = 15000, label = expression) => {
      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        if (await evalJs(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return true;
        await sleep(180);
      }
      throw new Error(`等待超时：${label}`);
    };
    const click = async (selector) => {
      const ok = await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
      if (!ok) throw new Error(`找不到可点击元素：${selector}`);
      await sleep(300);
    };
    const fill = async (selector, value) => {
      const ok = await evalJs(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      })()`);
      if (!ok) throw new Error(`找不到输入框：${selector}`);
    };
    const shot = async (name, full = false) => {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: full });
      const file = path.join(OUT, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
      log('screenshot', { file });
    };
    const okCount = () => evalJs('document.querySelectorAll("#nvChatLog .nv-msg.ok").length');
    const sendMessage = async (text, expectIndex, label) => {
      await fill('#nvChatInput', text);
      await click('#nvChatSend');
      await waitFor(`document.querySelectorAll("#nvChatLog .nv-msg.ok").length >= ${expectIndex}`, 150000, label);
      await sleep(700);
      return evalJs(`(() => {
        const list = Array.from(document.querySelectorAll('#nvChatLog .nv-msg.ok'));
        const el = list[list.length - 1];
        const debug = window.WishEDAView?.debugConcept?.();
        return {
          reply: el?.querySelector('p')?.innerText,
          changes: el?.querySelectorAll('li')?.length ? Array.from(el.querySelectorAll('li')).map(x => x.innerText) : [],
          meta: document.querySelector('#nvChatLog .nv-agent-meta:last-child')?.innerText,
          stage: document.querySelector('#nvStage')?.innerText,
          brief: document.querySelector('#wishBrief')?.innerText,
          status: document.querySelector('#wishStatus')?.innerText,
          pcbVisible: !!document.querySelector('#wishPcb') && !document.querySelector('#wishPcb').hidden,
          pcbMeta: document.querySelector('#wishPcbMeta')?.innerText,
          pcbPixels: (() => { const c = document.querySelector('#wishPcbCanvas'); return c ? [c.width, c.height] : null; })(),
          parts: debug?.children ?? null,
          box: debug?.box ?? null,
          ghostMaterials: (debug?.materials || []).filter((m) => m.opacity < 0.5).slice(0, 8)
        };
      })()`);
    };

    await waitFor('document.readyState === "complete"', 15000, '页面加载完成');
    await sleep(1200);
    await waitFor('document.querySelector("#nvPanel")', 10000, '新手面板');
    await waitFor('document.querySelector("#nvChatInput")', 8000, '对话输入框');
    log('blank', await evalJs(`({
      empty: !!document.querySelector('#wishEmpty') && !document.querySelector('#wishEmpty').hidden,
      hasChat: !!document.querySelector('#nvChatInput'),
      hasPcb: !!document.querySelector('#wishPcb') && !document.querySelector('#wishPcb').hidden,
      modelBadge: document.querySelector('.nv-model')?.innerText
    })`));
    await shot('01-blank-chat', true);

    const SCENARIO = process.env.WISHEDA_SCENARIO || 'sensor';
    const TURNS = SCENARIO === 'fan' ? [
      '从空白开始。我想做一个桌面小风扇：USB-C 供电，ESP32-C3 控制，一个按键，三档转速，白色圆角外壳。先给我一版能看清扇叶、电机和 PCB 排版的仿真场景。',
      '下一步：把扇叶直径改到 80mm，电机放外壳中心，按键放正面；外壳保持白色圆角。',
      '把 PCB 改成 45×35 mm，两层板，用铜色走线连接 USB-C、ESP32-C3、按键和电机驱动。'
    ] : [
      '从空白开始。我想做一个阳台温湿度计：ESP32-C3 主控，SHT30 传感器，USB-C 供电，带一块小屏，透明磨砂外壳。先给我一版能看清元件和 PCB 排版的仿真场景。',
      '下一步：把屏幕放到外壳正面，外壳保持透明磨砂；SHT30 挪到板子右上角，USB-C 留在左下角。不要删掉主控和屏幕。',
      '再把 PCB 改成 58×42 mm，两层板；用铜色走线把 USB-C、主控、SHT30 和屏幕连起来。给我看板级排版。'
    ];
    const first = await sendMessage(TURNS[0], 1, '第一条对话场景');
    log('scene_1', first);
    if (!first.reply || !first.parts) throw new Error('第一条对话没有生成场景');
    if (!first.pcbVisible) throw new Error('第一条对话没有显示 PCB 排版');
    await shot('02-scene-1', true);

    const second = await sendMessage(TURNS[1], 2, '第二条对话改布局');
    log('scene_2', second);
    if (!second.parts) throw new Error('第二条对话没有更新场景');
    await shot('03-scene-2', true);

    const third = await sendMessage(TURNS[2], 3, '第三条对话改 PCB');
    log('scene_3', third);
    if (!third.pcbVisible) throw new Error('第三条对话没有 PCB 排版');
    await shot('04-scene-3', true);

    const body = await evalJs('document.body.innerText');
    if (/sk-[A-Za-z0-9_-]{8,}/.test(body)) throw new Error('页面正文泄露了疑似 API Key');
    if (/127\.0\.0\.1:\d{2,5}/.test(body)) throw new Error('页面正文泄露了本地临时端点');
    const hardErrors = cdp.events
      .filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => e.params?.exceptionDetails?.text || e.method);
    const resourceErrors = cdp.events
      .filter((e) => e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error')
      .map((e) => e.params?.entry?.text || e.method);
    log('final', { hardErrors, resourceErrors, bodyHead: body.slice(0, 1200) });
    if (hardErrors.length) throw new Error(`浏览器脚本异常：${hardErrors.join(' | ')}`);

    const textFile = path.join(path.dirname(OUT), `${LOG_PREFIX}-text.txt`);
    fs.writeFileSync(textFile, body.slice(0, 8000), 'utf8');
    fs.writeFileSync(path.join(path.dirname(OUT), `${LOG_PREFIX}-log.json`), JSON.stringify({
      base: BASE, finishedAt: new Date().toISOString(), setup: { provider: setup.provider, model: setup.model }, log: LOG
    }, null, 2), 'utf8');
    console.log(`\nPASS: ${SCENARIO} ${TURNS.length} 条对话，场景/PCB 均更新；截图 ${OUT}`);
  } finally {
    try { cdp?.close(); } catch { /* ignore */ }
    try { chrome.kill(); } catch { /* ignore */ }
    fs.rmSync(PROFILE, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error('FAIL:', e?.stack || e?.message || e);
  process.exitCode = 1;
});
