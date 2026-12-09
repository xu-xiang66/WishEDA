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
const BASE = (process.env.WISHEDA_URL || 'http://127.0.0.1:8791').replace(/\/+$/, '');
const PORT = Number(process.env.CDP_PORT || 9223);
const CHROME = process.env.CHROME || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT_NAME = process.env.WISHEDA_UI_OUT || 'v0.9.0-novice-ui';
const OUT = path.isAbsolute(OUT_NAME) ? OUT_NAME : path.join(ROOT, 'reports', OUT_NAME);
const OUT_PARENT = path.dirname(OUT);
const LOG_PREFIX = process.env.WISHEDA_LOG_PREFIX || 'v0.9.0-novice-ui';
const PROFILE = path.join(ROOT, 'dist', `chrome-profile-v09-${process.pid}`);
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
    const blank = await evalJs(`({
      empty: !!document.querySelector('#wishEmpty') && !document.querySelector('#wishEmpty').hidden,
      briefHidden: !!document.querySelector('#wishBrief')?.hidden,
      bomHidden: !!document.querySelector('#bomCard')?.hidden,
      hasConcept: !!document.querySelector('#scenegraph')?.innerText.includes('wisheda-wish-concept'),
      bodyHasPcb: document.body.innerText.includes('PCB 3D')
    })`);
    log('blank_canvas', blank);
    if (!blank.empty || !blank.briefHidden || !blank.bomHidden) throw new Error('进入主界面时中央不是空白画布');
    await shot('08-goal-blank', true);
    const chatMode = await evalJs(`({
      hasChat: !!document.querySelector('#nvChatInput'),
      hasSend: !!document.querySelector('#nvChatSend'),
      hasStructured: !!document.querySelector('#nvStructured'),
      hasGoal: !!document.querySelector('#nvGoal')
    })`);
    log('chat_mode_default', chatMode);
    if (!chatMode.hasChat || !chatMode.hasSend || !chatMode.hasStructured) throw new Error('新手入口没有默认进入对话建模');
    if (chatMode.hasGoal) throw new Error('对话建模默认不应直接显示问答表单');
    await shot('08b-chat-default', true);

    await click('#nvStructured');
    await waitFor('document.querySelector("#nvGoal")', 3000, '问答模式目标框');
    const goal = '阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳，预算50元以内';
    await fill('#nvGoal', goal);
    await click('#nvStart');
    await waitFor('document.querySelector("#nvConfirmQ")', 12000, '第一题');
    const first = await evalJs(`({
      qCount: document.querySelectorAll('.nv-q').length,
      briefVisible: !!document.querySelector('#wishBrief') && !document.querySelector('#wishBrief').hidden,
      heard: document.querySelector('#wishBriefHeard')?.innerText,
      type: document.querySelector('#wishBriefType')?.innerText,
      changes: document.querySelector('#wishChangeList')?.innerText,
      confirm: document.querySelector('#nvConfirmQ')?.innerText
    })`);
    log('first_question', first);
    if (first.qCount !== 1) throw new Error(`应一次只问一题，实际 ${first.qCount} 题`);
    if (!first.briefVisible || !String(first.heard || '').includes('温湿度')) throw new Error('解析卡没有显示听到的目标');
    if (!String(first.changes || '').trim()) throw new Error('变化卡没有内容');
    await shot('09-first-question', true);

    const originalChange = first.changes;
    const picked = await evalJs(`(() => {
      const opts = Array.from(document.querySelectorAll('.nv-q .nv-opt'));
      const el = opts.find((o) => /外部 5V|ext-5v/.test(o.innerText)) || opts[0];
      if (!el) return '';
      el.click();
      return el.innerText;
    })()`);
    await sleep(500);
    const preview = await evalJs(`({
      qCount: document.querySelectorAll('.nv-q').length,
      picked: ${JSON.stringify(picked)},
      changes: document.querySelector('#wishChangeList')?.innerText,
      revision: document.querySelector('#wishChangeRev')?.innerText,
      stage: document.querySelector('#nvStage')?.innerText
    })`);
    log('option_preview', preview);
    if (preview.qCount !== 1) throw new Error('点选项时不该跳到下一题；应只预览');
    if (!String(preview.changes || '').trim()) throw new Error('点选项后没有变化说明');
    if (/\+\s*\S|~\s*\S|-\s*\S/.test(String(preview.changes)) === false) {
      throw new Error('选择已验证电源后中间没有几何变化');
    }
    await shot('10-option-preview', true);

    await click('#nvConfirmQ');
    await sleep(500);
    const afterConfirm = await evalJs(`({
      qCount: document.querySelectorAll('.nv-q').length,
      change: document.querySelector('#wishChangeList')?.innerText,
      stage: document.querySelector('#nvStage')?.innerText
    })`);
    log('confirm_advance', afterConfirm);
    await shot('11-question-2', true);

    let advanced = 1;
    while (advanced < 8) {
      const nextLabel = await evalJs('document.querySelector("#nvConfirmQ")?.innerText || ""');
      if (!nextLabel.includes('下一个')) break;
      await click('.nv-q .nv-opt');
      await sleep(250);
      await click('#nvConfirmQ');
      await sleep(350);
      advanced += 1;
    }
    if (advanced > 1) await shot('12-questions-confirmed', true);
    await waitFor('document.querySelector("#nvConfirmQ")?.innerText.includes("生成设计计划")', 5000, '最后一题');
    await click('.nv-q .nv-opt');
    await sleep(250);
    await click('#nvConfirmQ');
    await waitFor('document.querySelector("#nvPackage")', 15000, '设计计划');
    log('plan', {
      summary: await evalJs('document.querySelector(".nv-summary")?.innerText'),
      questionsConfirmed: advanced,
      change: await evalJs('document.querySelector("#wishChangeList")?.innerText')
    });
    await shot('13-plan', true);

    await click('#nvPackage');
    await waitFor('document.querySelector("#nvBody")?.innerText.includes("状态：")', 20000, '交付包结果');
    log('package', {
      text: await evalJs('document.querySelector("#nvBody")?.innerText.slice(0, 900)'),
      stage: await evalJs('document.querySelector("#nvStage")?.innerText'),
      hasDownload: await evalJs('!!document.querySelector("a[href*=\\"/api/wish/download\\"]")'),
      hasConfirm: await evalJs('!!document.querySelector("#nvConfirm")'),
      hasBlockedShowcase: await evalJs('!!document.querySelector("#nvShowcaseBlocked")')
    });
    if (!(await evalJs('!!document.querySelector("#nvShowcaseBlocked")'))) {
      throw new Error('阻断包缺少“看能打样的完整样板”入口');
    }
    const pkgStage = await evalJs('document.querySelector("#nvStage")?.innerText || ""');
    if (pkgStage.includes('人工确认')) throw new Error('生成交付包时误触发了人工确认门');
    await shot('14-package-blocked', true);

    await click('#nvBackPlan');
    await waitFor('document.querySelector("#nvShowcase2")', 5000, '回到计划');
    await click('#nvShowcase2');
    await waitFor('document.querySelector("#nvAfterShowcase")', 30000, '完整样板包');
    log('showcase', {
      text: await evalJs('document.querySelector("#nvBody")?.innerText.slice(0, 900)'),
      hasDownload: await evalJs('!!document.querySelector("a[href*=\\"/api/showcase/download\\"]")'),
      hasManual: await evalJs('!!document.querySelector("a[href*=\\"/api/showcase/file\\"]")')
    });
    await shot('15-showcase', true);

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
        autoSubmitted: intent.autoSubmitted,
        restartVisible: await evalJs(`(() => {
          const b = document.querySelector('#nvRestartTop');
          if (!b) return false;
          const r = b.getBoundingClientRect();
          return r.width > 2 && r.height > 2 && r.top >= 0 && r.bottom <= innerHeight;
        })()`)
      });
      if (!(await evalJs(`(() => {
        const b = document.querySelector('#nvRestartTop');
        if (!b) return false;
        const r = b.getBoundingClientRect();
        return r.width > 2 && r.height > 2 && r.top >= 0 && r.bottom <= innerHeight;
      })()`))) throw new Error('样板确认后缺少可见的“从头开始”入口');
      await shot('16-showcase-confirmed', true);
    } else {
      log('showcase_not_ready', { stage: showcaseStage });
    }

    if (await evalJs('!!document.querySelector("#nvRestartTop")')) {
      await click('#nvRestartTop');
      await sleep(600);
      const backBlank = await evalJs(`({
        empty: !!document.querySelector('#wishEmpty') && !document.querySelector('#wishEmpty').hidden,
        briefHidden: !!document.querySelector('#wishBrief')?.hidden,
        bomHidden: !!document.querySelector('#bomCard')?.hidden
      })`);
      log('back_to_blank', backBlank);
      if (!backBlank.empty || !backBlank.briefHidden) throw new Error('“从头开始”没有回到空白画布');
      await shot('17-back-to-blank', true);

      await click('#nvStructured');
      await waitFor('document.querySelector("#nvGoal")', 3000, '机器人问答目标框');
      await fill('#nvGoal', '自动跟随行李架，替换原轮子，加电池和控制模块，跟随遥控器，带避障');
      await click('#nvStart');
      await waitFor('document.querySelector("#nvConfirmQ")', 12000, '机器人第一题');
      const robot = await evalJs(`({
        qCount: document.querySelectorAll('.nv-q').length,
        type: document.querySelector('#wishBriefType')?.innerText,
        changes: document.querySelector('#wishChangeList')?.innerText,
        stats: document.querySelector('#metaStats')?.innerText,
        heard: document.querySelector('#wishBriefHeard')?.innerText,
        debug: window.WishEDAView?.debugConcept?.()
      })`);
      log('robot_concept', robot);
      if (!/运动|机器人|平台/.test(String(robot.type))) throw new Error('机器人目标没有解析成运动平台');
      if (!/轮组|底盘|电池/.test(String(robot.changes))) throw new Error('机器人概念没有轮组/底盘/电池');
      await shot('18-robot-concept', true);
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

    fs.writeFileSync(path.join(OUT_PARENT, `${LOG_PREFIX}-log.json`), JSON.stringify({
      base: BASE,
      finishedAt: new Date().toISOString(),
      steps: LOG,
      hardErrors,
      resourceErrors,
      canvas
    }, null, 2));
    fs.writeFileSync(path.join(OUT_PARENT, `${LOG_PREFIX}-text.txt`), bodyText);
    if (hardErrors.length) throw new Error(`页面脚本异常：${hardErrors.join(' | ')}`);
    if (!canvas) throw new Error('3D canvas 未创建');
  } finally {
    try { chrome.kill(); } catch { /* ignore */ }
  }
}

main().catch((e) => {
  console.error('UI 测试失败：', e?.stack || e);
  fs.writeFileSync(path.join(OUT_PARENT, `${LOG_PREFIX}-log.json`), JSON.stringify({
    failedAt: new Date().toISOString(), steps: LOG, error: e?.message || String(e)
  }, null, 2));
  process.exitCode = 1;
});


