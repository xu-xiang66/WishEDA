/**
 * 新手 UI 实跑：用真实 Chrome + CDP 走一遍
 * 欢迎 → API（选填，测试失败也可跳过）→ 打招呼 → 导览 → 许愿 → 设计计划 → 阻断包 → 完整样板
 *
 * 前置：node bin/wisheda.mjs viewer --port 8791
 * 运行：node scripts/novice-ui-test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = path.resolve('.');
const CLEAN_ROOT = process.env.WISHEDA_CLEAN_ROOT || path.join(ROOT, 'viewer');
const BASE = process.env.WISHEDA_URL || 'http://127.0.0.1:8791';
const PORT = Number(process.env.CDP_PORT || 9223);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT = path.join(ROOT, 'reports', process.env.WISHEDA_UI_OUT || 'v0.8.0-novice-ui');
const PROFILE = path.join(ROOT, 'dist', `chrome-profile-v08-${process.pid}`);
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
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch { /* retry */ }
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
      } else if (msg.method) {
        this.events.push(msg);
      }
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
  fs.rmSync(path.join(CLEAN_ROOT, '.wisheda', 'config.json'), { force: true });
  fs.rmSync(path.join(CLEAN_ROOT, 'work'), { recursive: true, force: true });
  fs.rmSync(PROFILE, { recursive: true, force: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  await waitHttp(`${BASE}/health`);

  const chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${PROFILE}`,
    '--window-size=1440,1000',
    'about:blank'
  ], { stdio: 'ignore' });

  let pageWs = null;
  try {
    await waitHttp(`http://127.0.0.1:${PORT}/json/version`);
    const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`${BASE}/`)}`, { method: 'PUT' })).json();
    pageWs = created.webSocketDebuggerUrl;
    const cdp = new CDP(pageWs);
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
        await sleep(150);
      }
      throw new Error(`等待超时：${label}`);
    };
    const click = async (selector) => {
      const ok = await evalJs(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`);
      if (!ok) throw new Error(`找不到可点击元素：${selector}`);
      await sleep(350);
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

    await waitFor('document.readyState === "complete"', 15000, '页面加载完成');
    await sleep(1200);
    await waitFor('document.querySelector("#weOnboard")', 8000, '欢迎引导页');
    log('welcome', { title: await evalJs('document.querySelector(".we-title")?.innerText') });
    await shot('01-welcome', true);

    await click('#weStart');
    await waitFor('document.querySelector("[data-pane=api]:not(.we-hidden)")', 5000, 'API 页');
    log('api_panel', {
      providers: await evalJs('Array.from(document.querySelectorAll(".we-provider b")).map(x=>x.innerText)'),
      baseUrl: await evalJs('document.querySelector("#weBase")?.value'),
      model: await evalJs('document.querySelector("#weModel")?.value')
    });
    await shot('02-api', true);

    await click('#weTest');
    await waitFor('document.querySelector("#weApiStatus")?.innerText.trim().length > 0', 12000, 'API 测试有结果');
    log('api_test', { status: await evalJs('document.querySelector("#weApiStatus")?.innerText') });
    await shot('03-api-test-result', true);

    await click('#weSkip');
    await waitFor('document.querySelector("#weHello")', 5000, '打招呼弹窗');
    log('hello', { text: await evalJs('document.querySelector("#weHelloText")?.innerText') });
    await shot('04-hello', true);

    await click('#weTourStart');
    await waitFor('document.querySelector("#weTour")', 5000, '导览');
    await shot('05-tour-1', true);
    await click('#weTourNext');
    await shot('06-tour-2', true);
    await click('#weTourNext');
    await shot('07-tour-3', true);
    await click('#weTourNext');
    await waitFor('!document.querySelector("#weTour")', 5000, '导览结束');
    log('tour_done', { goalFocused: await evalJs('document.activeElement?.id') });
    await shot('08-goal', true);

    const goal = '阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳，预算50元以内';
    await fill('#nvGoal', goal);
    await click('#nvStart');
    await waitFor('document.querySelector("#nvDefaults")', 12000, '问题卡');
    log('questions', { count: await evalJs('document.querySelectorAll(".nv-q").length') });
    await shot('09-questions', true);

    await click('#nvDefaults');
    await waitFor('document.querySelector("#nvPackage")', 12000, '设计计划');
    log('plan', { summary: await evalJs('document.querySelector(".nv-summary")?.innerText') });
    await shot('10-plan', true);

    await click('#nvPackage');
    await waitFor('document.querySelector("#nvBody")?.innerText.includes("状态：")', 20000, '交付包结果');
    log('package', {
      text: await evalJs('document.querySelector("#nvBody")?.innerText.slice(0, 900)'),
      stage: await evalJs('document.querySelector("#nvStage")?.innerText'),
      hasDownload: await evalJs('!!document.querySelector("a[href*=\\"/api/wish/download\\"]")'),
      hasConfirm: await evalJs('!!document.querySelector("#nvConfirm")')
    });
    const pkgStage = await evalJs('document.querySelector("#nvStage")?.innerText || ""');
    if (pkgStage.includes('人工确认')) throw new Error('生成交付包时误触发了人工确认门');
    await shot('11-package-blocked', true);

    await click('#nvBackPlan');
    await waitFor('document.querySelector("#nvShowcase2")', 5000, '回到计划');
    await click('#nvShowcase2');
    await waitFor('document.querySelector("#nvAfterShowcase")', 30000, '完整样板包');
    log('showcase', {
      text: await evalJs('document.querySelector("#nvBody")?.innerText.slice(0, 900)'),
      hasDownload: await evalJs('!!document.querySelector("a[href*=\\"/api/showcase/download\\"]")'),
      hasManual: await evalJs('!!document.querySelector("a[href*=\\"/api/showcase/file\\"]")')
    });
    await shot('12-showcase', true);

    const showcaseStage = await evalJs('document.querySelector("#nvStage")?.innerText || ""');
    const showcaseReady = showcaseStage.includes('样板可人工打样');
    if (showcaseReady) {
      await waitFor('document.querySelector("#nvConfirmShowcase")', 5000, '样板人工确认按钮');
      await click('#nvConfirmShowcase');
      await waitFor('document.querySelector("#nvAfterShowcase")', 20000, '样板确认结果');
      await waitFor('document.querySelector("#nvStage")?.innerText.includes("人工确认")', 5000, '人工确认状态');
      const intentPath = path.join(CLEAN_ROOT, 'work', 'showcase', 'handoff', 'submit', 'SUBMIT-INTENT.json');
      const intent = JSON.parse(fs.readFileSync(intentPath, 'utf8'));
      if (intent.confirmedByUser !== true || intent.autoSubmitted !== false) {
        throw new Error('人工确认记录不符合预期');
      }
      log('showcase_confirm', {
        stage: await evalJs('document.querySelector("#nvStage")?.innerText'),
        confirmedByUser: intent.confirmedByUser,
        autoSubmitted: intent.autoSubmitted
      });
      await shot('13-showcase-confirmed', true);
    } else {
      log('showcase_not_ready', { stage: showcaseStage });
    }

    const hardErrors = cdp.events
      .filter((e) => e.method === 'Runtime.exceptionThrown')
      .map((e) => e.params?.exceptionDetails?.text || e.method);
    const resourceErrors = cdp.events
      .filter((e) => e.method === 'Log.entryAdded' && e.params?.entry?.level === 'error')
      .map((e) => e.params?.entry?.text || e.method);
    const canvas = await evalJs('!!document.querySelector("canvas")');
    const bodyText = await evalJs('document.body.innerText.slice(0, 2000)');
    log('final', { canvas, hardErrors, resourceErrors, bodyText });

    fs.writeFileSync(path.join(ROOT, 'reports', 'v0.8.0-novice-ui-log.json'), JSON.stringify({
      base: BASE,
      finishedAt: new Date().toISOString(),
      steps: LOG,
      hardErrors,
      resourceErrors,
      canvas
    }, null, 2));
    fs.writeFileSync(path.join(ROOT, 'reports', 'v0.8.0-novice-ui-text.txt'), bodyText);
    if (hardErrors.length) throw new Error(`页面脚本异常：${hardErrors.join(' | ')}`);
    if (!canvas) throw new Error('3D canvas 未创建');
  } finally {
    try { chrome.kill(); } catch { /* ignore */ }
  }
}

main().catch((e) => {
  console.error('UI 测试失败：', e?.stack || e);
  fs.writeFileSync(path.join(ROOT, 'reports', 'v0.8.0-novice-ui-log.json'), JSON.stringify({
    failedAt: new Date().toISOString(), steps: LOG, error: e?.message || String(e)
  }, null, 2));
  process.exitCode = 1;
});

