import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { LcedaCli, resolveProjectFile, findSessionForProject } from '../lceda/cli.mjs';
import { runDrc, summarizeDrc } from '../lceda/drc.mjs';
import { readProject } from '../lceda/project.mjs';
import { runAgent } from '../agent/loop.mjs';
import { ReflectionLedger, ToolPolicy } from '../agent/reflection.mjs';
import { chat } from '../agent/llm.mjs';
import { Trace } from '../agent/trace.mjs';
import { readSetup } from './setup.mjs';

const MAX_PROJECTS = 12;

function binFromEnv() {
  return process.env.LCEDA_BIN || 'lceda-pro';
}

function exists(file) {
  try { return fs.existsSync(file); } catch { return false; }
}

function isInside(parent, child) {
  const p = path.resolve(parent).toLowerCase();
  const c = path.resolve(child).toLowerCase();
  return c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep);
}

export function allowedProjectRoots(rootDir) {
  const roots = [path.resolve(rootDir)];
  const staging = path.resolve(rootDir, '..', '.staging');
  if (exists(staging)) roots.push(staging);
  const docs = path.join(os.homedir(), 'Documents', 'LCEDA-Pro', 'projects');
  if (exists(docs)) roots.push(docs);
  return roots;
}

export function assertAllowedProject(rootDir, projectPath) {
  const abs = path.resolve(String(projectPath || ''));
  const roots = allowedProjectRoots(rootDir);
  if (!roots.some((r) => isInside(r, abs))) {
    const err = new Error('只允许打开 WishEDA 工作区或 Documents/LCEDA-Pro/projects 下的工程。');
    err.code = 'PROJECT_OUTSIDE_ALLOWED_ROOTS';
    throw err;
  }
  return abs;
}

export function discoverProjects(rootDir) {
  const seen = new Set();
  const out = [];
  const agentCopy = /^WishEDA (Agent Write|Write Test)\b/i;
  for (const base of allowedProjectRoots(rootDir)) {
    let entries = [];
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      // Agent 自己生成的试移副本不是用户工程；列出来只会把真实工程挤出下拉框。
      if (agentCopy.test(entry.name)) continue;
      const dir = path.join(base, entry.name);
      const file = resolveProjectFile(dir);
      if (!file.toLowerCase().endsWith('.eprj3') || !exists(file)) continue;
      const key = path.resolve(file).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        name: path.basename(dir),
        file: path.resolve(file),
        dir: path.dirname(path.resolve(file)),
        updatedAt: (() => { try { return fs.statSync(file).mtime.toISOString(); } catch { return null; } })()
      });
      if (out.length >= MAX_PROJECTS) return out;
    }
  }
  return out;
}

function safeSession(s) {
  return {
    sessionId: s?.sessionId || null,
    status: s?.status || 'unknown',
    origin: s?.origin || null,
    headless: Boolean(s?.headless),
    title: s?.title || null,
    path: s?.path ? path.basename(String(s.path)) : null
  };
}

export async function proStatus(rootDir, opts = {}) {
  const cli = new LcedaCli(opts.bin || binFromEnv());
  const doctor = await cli.doctor();
  // Windows 上 lceda-pro 的 crashpad 偶尔会把非致命 stderr 带进 doctor，
  // 但 session list 能返回真实会话，说明桥接其实是通的。以真实会话为准，
  // 避免新手一打开就被告知“未连接”。
  const sessions = await cli.listSessions();
  const connected = Boolean(doctor.connected || (sessions.ok && (sessions.sessions || []).length > 0));
  return {
    ok: connected,
    available: connected,
    bin: doctor.bin,
    endpoint: doctor.endpoint,
    bridgeVersion: doctor.bridgeVersion,
    error: connected ? null : (doctor.stderr || doctor.json?.error?.message || '未连接到嘉立创EDA专业版'),
    sessions: (sessions.sessions || []).map(safeSession),
    projects: discoverProjects(rootDir),
    capabilities: [
      '打开/新建专业版工程',
      '执行编辑器扩展 API',
      '真实 DRC',
      '导出 Gerber / BOM / STEP / 3D',
      '读取 .eprj3 工程数据'
    ]
  };
}

export async function proOpen(rootDir, projectPath, opts = {}) {
  const abs = assertAllowedProject(rootDir, projectPath);
  const cli = new LcedaCli(opts.bin || binFromEnv());
  const opened = await cli.openProject(abs, { headless: opts.headless !== false, timeoutMs: opts.timeoutMs || 60000 });
  if (!opened.ok) {
    return {
      ok: false,
      stage: 'open',
      error: opened.json?.error || { message: opened.stderr || '打开工程失败' },
      raw: opened
    };
  }
  const sessionId = opened.json?.value?.sessionId || opened.json?.session || null;
  return { ok: true, sessionId, projectFile: resolveProjectFile(abs), raw: opened };
}

export async function proPcbs(rootDir, projectPath, opts = {}) {
  const abs = assertAllowedProject(rootDir, projectPath);
  const cli = new LcedaCli(opts.bin || binFromEnv());
  const preflight = await preflightSession(cli, abs);
  if (!preflight.sessionId) {
    return { ok: false, error: { message: '没有拿到编辑器会话，无法读取 PCB 列表。' }, sessionId: null, pcbs: [] };
  }
  return { ok: true, sessionId: preflight.sessionId, pcbs: preflight.pcbs };
}

export async function proDrc(rootDir, projectPath, opts = {}) {
  const abs = assertAllowedProject(rootDir, projectPath);
  const drc = await runDrc(abs, {
    bin: opts.bin || binFromEnv(),
    pcb: opts.pcb || undefined,
    session: opts.session || undefined,
    timeoutMs: opts.timeoutMs || 180000
  });
  return { ...drc, summary: summarizeDrc(drc) };
}

async function preflightSession(cli, projectPath) {
  let sessionId = null;
  const match = await findSessionForProject(cli, projectPath);
  if (match?.status === 'alive') sessionId = match.sessionId;
  if (!sessionId) {
    const opened = await cli.openProject(projectPath, { headless: true, timeoutMs: 60000 });
    sessionId = opened.json?.value?.sessionId || opened.json?.session || null;
  }
  let pcbs = [];
  if (sessionId) {
    const invoked = await cli.invoke(sessionId, 'return await eda.dmt_Pcb.getAllPcbsInfo();', { timeoutMs: 60000 });
    const value = invoked.json?.value;
    if (Array.isArray(value)) pcbs = value.map((p) => ({ name: p.name, uuid: p.uuid }));
  }
  return { sessionId, pcbs };
}

export async function proAgent(rootDir, { projectPath, wish, allowWrite = false, confirm = false } = {}) {
  const abs = assertAllowedProject(rootDir, projectPath);
  const goal = String(wish || '').trim();
  if (!goal) throw new Error('缺少要交给专业工具的任务描述。');
  if (allowWrite && !confirm) {
    const err = new Error('写操作需要 confirm=true 的人工确认。');
    err.code = 'WRITE_CONFIRM_REQUIRED';
    throw err;
  }
  const setup = readSetup(rootDir);
  if (!setup.configured) throw new Error('还没有接入模型。');
  const project = readProject(path.dirname(resolveProjectFile(abs)));
  const cli = new LcedaCli(process.env.LCEDA_BIN || binFromEnv());
  const preflight = await preflightSession(cli, abs);
  const context = preflight.sessionId
    ? `\n预检（已由 WishEDA 调嘉立创EDA完成，不要重复 help/discover）：sessionId=${preflight.sessionId}；PCB=${preflight.pcbs.map((p) => p.name).join(', ') || '未读到'}。直接调用 lceda-pro.call 的 invoke。`
    : '\n预检：没有拿到编辑器会话；先用 session.list 或 open 获取会话。';
  const client = cli.startMcp();
  const traceRel = path.join('reports', `${project.name || 'project'}-pro-trace.jsonl`).replace(/\\/g, '/');
  const trace = new Trace(path.resolve(rootDir, traceRel));
  const stateDir = path.resolve(rootDir, '.wisheda');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeName = String(project.name || 'project').replace(/[\\/:*?"<>|]+/g, '_');
  const ledgerRel = path.join('.wisheda', 'reflection', `${safeName}-${stamp}.jsonl`).replace(/\\/g, '/');
  const ledger = new ReflectionLedger(path.resolve(rootDir, ledgerRel));
  const policy = new ToolPolicy(path.join(stateDir, 'tool-policy.json'));
  try {
    trace.step({ type: 'preflight', sessionId: preflight.sessionId, pcbs: preflight.pcbs });
    await client.start();
    const result = await runAgent({
      wish: goal + context,
      project,
      client,
      llm: (args) => chat({ baseUrl: setup.baseUrl, apiKey: setup.apiKey, model: setup.model, ...args }),
      maxSteps: 8,
      allowWrite: Boolean(allowWrite && confirm),
      trace,
      ledger,
      policy,
      taskId: ledgerRel
    });
    return {
      ok: Boolean(result.ok),
      text: result.text,
      steps: result.steps,
      trace: traceRel,
      reflection: result.reflection || ledger.summary(),
      reflectionLedger: ledgerRel,
      allowWrite: Boolean(allowWrite && confirm)
    };
  } finally {
    client.close();
  }
}
