import fs from 'node:fs';
import path from 'node:path';
import { chat } from '../agent/llm.mjs';

export const SETUP_SCHEMA = 'wisheda.setup.v1';

const PROVIDERS = [
  {
    id: 'volcengine',
    name: '火山方舟（豆包）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: '填入方舟推理接入点 ID（ep-...）',
    getKeyUrl: 'https://console.volcengine.com/ark',
    note: '字节跳动豆包模型；模型名通常填方舟里的推理接入点 ID。'
  },
  {
    id: 'dashscope',
    name: '阿里云百炼（通义千问）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    getKeyUrl: 'https://bailian.console.aliyun.com/',
    note: 'OpenAI 兼容模式；新用户通常有免费额度。'
  },
  {
    id: 'zhipu',
    name: '智谱 BigModel（GLM）',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-flash',
    getKeyUrl: 'https://open.bigmodel.cn/',
    note: 'GLM-4-Flash 适合先跑通；以控制台账单为准。'
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    getKeyUrl: 'https://platform.deepseek.com/api_keys',
    note: '按量计费；不要把 key 写进截图或仓库。'
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    getKeyUrl: 'https://platform.openai.com/api-keys',
    note: '需要能访问 api.openai.com；国内网络可能不可达。'
  },
  {
    id: 'local',
    name: '本地 OpenAI 兼容服务',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    getKeyUrl: 'https://ollama.com/',
    note: 'Ollama / vLLM / LM Studio 等；key 可留空。'
  }
];

function configPath(rootDir) {
  return process.env.WISHEDA_CONFIG || path.join(path.resolve(rootDir), '.wisheda', 'config.json');
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function getProviders() {
  return PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    baseUrl: p.baseUrl,
    model: p.model,
    getKeyUrl: p.getKeyUrl,
    note: p.note
  }));
}

export function readSetup(rootDir) {
  const file = configPath(rootDir);
  const data = readJson(file);
  if (!data || data.schema !== SETUP_SCHEMA) {
    return { schema: SETUP_SCHEMA, configured: false, onboardingDone: false, skipped: false, file };
  }
  return {
    schema: SETUP_SCHEMA,
    configured: Boolean(data.apiKey),
    onboardingDone: Boolean(data.onboardingDone),
    skipped: Boolean(data.skipped),
    provider: data.provider || 'custom',
    baseUrl: data.baseUrl || '',
    model: data.model || '',
    apiKey: data.apiKey || '',
    apiKeyMasked: data.apiKey ? `••••${String(data.apiKey).slice(-4)}` : '',
    savedAt: data.savedAt || null,
    file
  };
}

export function publicSetup(rootDir) {
  const s = readSetup(rootDir);
  return {
    schema: s.schema,
    configured: s.configured,
    onboardingDone: s.onboardingDone,
    skipped: s.skipped,
    provider: s.provider,
    baseUrl: s.baseUrl,
    model: s.model,
    apiKeyMasked: s.apiKeyMasked,
    savedAt: s.savedAt,
    providers: getProviders()
  };
}

function normalizeBaseUrl(value) {
  const raw = String(value || '').trim().replace(/\/+$/, '');
  if (!raw) throw new Error('Base URL 不能为空。');
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('Base URL 不是合法 URL。');
  }
  if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Base URL 只支持 http/https。');
  if (u.username || u.password) throw new Error('Base URL 不能带用户名/密码。');
  return raw;
}

export function saveSetup(rootDir, input = {}) {
  const file = configPath(rootDir);
  const baseUrl = String(input.baseUrl || '').trim();
  const apiKey = String(input.apiKey || '').trim();
  const model = String(input.model || '').trim();
  const skipped = Boolean(input.skipped);
  const provider = String(input.provider || (skipped ? 'skip' : 'custom'));

  if (skipped) {
    const next = {
      schema: SETUP_SCHEMA,
      skipped: true,
      configured: false,
      onboardingDone: true,
      provider: 'skip',
      baseUrl: '',
      model: '',
      apiKey: '',
      savedAt: new Date().toISOString()
    };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
    return { ok: true, ...publicSetup(rootDir) };
  }

  if (!baseUrl) throw new Error('请先填写 Base URL。');
  if (!model) throw new Error('请先填写模型名。');
  if (!apiKey && provider !== 'local') throw new Error('请填写 API Key；本地服务可留空。');
  const normalized = normalizeBaseUrl(baseUrl);
  const next = {
    schema: SETUP_SCHEMA,
    skipped: false,
    configured: Boolean(apiKey) || provider === 'local',
    onboardingDone: true,
    provider,
    baseUrl: normalized,
    model,
    apiKey,
    savedAt: new Date().toISOString()
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2), { encoding: 'utf8', mode: 0o600 });
  return { ok: true, ...publicSetup(rootDir) };
}

export function markOnboardingDone(rootDir) {
  const s = readSetup(rootDir);
  if (!s.file || !fs.existsSync(s.file)) return publicSetup(rootDir);
  const data = readJson(s.file) || {};
  data.onboardingDone = true;
  fs.writeFileSync(s.file, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  return publicSetup(rootDir);
}

function explainModelError(error) {
  const raw = String(error?.message || error || '');
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|network|socket/i.test(raw)) {
    return '模型服务不可达：请确认服务已启动、Base URL 可访问，并检查本机网络/代理。';
  }
  if (/401|403|invalid.*api.*key|unauthorized|authentication/i.test(raw)) {
    return '认证失败：请检查 API Key 是否填写正确、是否已过期。';
  }
  if (/404|model.*not.*found|does not exist/i.test(raw)) {
    return '模型或地址不存在：请确认模型名和 Base URL 是否匹配。';
  }
  if (/timeout|timed out|abort/i.test(raw)) {
    return '请求超时：模型可能未加载，或网络较慢。';
  }
  return raw || '模型测试失败';
}

export async function testModel({ baseUrl, apiKey, model, timeoutMs = 30000 } = {}) {
  const normalized = normalizeBaseUrl(baseUrl);
  if (!model) throw new Error('模型名不能为空。');
  try {
    const r = await chat({
      baseUrl: normalized,
      apiKey: String(apiKey || '').trim(),
      model,
      timeoutMs,
      messages: [
        { role: 'system', content: '你是连接测试助手。只回复 OK，不要解释。' },
        { role: 'user', content: 'ping' }
      ]
    });
    return {
      ok: true,
      reply: String(r?.message?.content || '').slice(0, 120),
      usage: r?.usage || null
    };
  } catch (e) {
    throw new Error(explainModelError(e));
  }
}

export async function greetingModel(rootDir, { goal = '' } = {}) {
  const s = readSetup(rootDir);
  if (!s.configured) {
    return {
      ok: true,
      llmUsed: false,
      text: '你好，我是 WishEDA。中间现在是空白工作台；你说出想做的物件后，我会先给一版概念包络，再逐个问关键选择。每选一次，中间先热更新，你确认后才写进设计计划。'
    };
  }
  try {
    const r = await chat({
      baseUrl: s.baseUrl,
      apiKey: s.apiKey,
      model: s.model,
      timeoutMs: 45000,
      messages: [
        {
          role: 'system',
          content: '你是 WishEDA 的新手向导。用简体中文，最多 3 句话。先打招呼，再说明：主界面一开始是空白工作台，用户说出目标后才出现概念包络；之后一次只问一个关键问题，选择先预览、确认后才写进计划。不要承诺“任何产品都能自动出 PCB”，不要夸大，不要提 API key。'
        },
        { role: 'user', content: goal ? `用户想做：${goal}` : '用户刚打开 WishEDA，请打招呼并邀请他说出想做的物件。' }
      ]
    });
    return { ok: true, llmUsed: true, text: String(r?.message?.content || '').trim().slice(0, 900) };
  } catch (e) {
    return {
      ok: true,
      llmUsed: false,
      warning: `模型问候失败，已用内置问候：${e?.message || e}`,
      text: '你好，我是 WishEDA。模型暂时没有连上，但选件、BOM、3D 外壳和交付包检查仍然可以在本地继续。先告诉我：你想做什么物件？'
    };
  }
}
