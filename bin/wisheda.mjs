#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, config } from '../src/config.mjs';
import { readProject, projectBrief } from '../src/lceda/project.mjs';
import { runDfm, summarizeFindings } from '../src/rules/dfm.mjs';
import { renderReport } from '../src/report/render.mjs';
import { LcedaCli } from '../src/lceda/cli.mjs';
import { runDrc, summarizeDrc } from '../src/lceda/drc.mjs';
import { runEco } from '../src/lceda/eco.mjs';
import { checkHandoff, renderHandoff } from '../src/handoff/check.mjs';
import { runAgent } from '../src/agent/loop.mjs';
import { chat } from '../src/agent/llm.mjs';
import { Trace } from '../src/agent/trace.mjs';

loadEnv();

const argv = process.argv.slice(2);
const cmd = argv[0] || 'help';
const rest = argv.slice(1);

function has(flag) { return rest.includes(flag); }
function valueOf(flag) {
  const i = rest.indexOf(flag);
  return i >= 0 ? rest[i + 1] : '';
}
function positional() {
  return rest.filter((x, i) => !x.startsWith('--') && !(i > 0 && rest[i - 1].startsWith('--')));
}
const ALLOW_WRITE = has('--allow-write') || process.env.AGENT_ALLOW_WRITE === '1';

function printHelp() {
  console.log(`WishEDA 0.1.0

用法：
  wisheda doctor
  wisheda inspect <工程目录> [--json]
  wisheda audit <工程目录> [--out reports/board.md] [--drc] [--json]
  wisheda drc <工程目录> [--out reports/board-drc.json] [--json]
  wisheda eco <工程目录> --ref C1 --value 2nF --allow-write [--json]
  wisheda handoff <工程目录> [--dir 交付目录] [--out reports/handoff.md]
  wisheda mcp-tools
  wisheda mcp-call <工具名> [--args '{"path":"..."}']
  wisheda ask "<愿望>" --project <工程目录> [--allow-write]

说明：
  inspect / audit 默认只读，不会修改工程。
  ask 需要模型端点与嘉立创EDA CLI；默认只读，写操作加 --allow-write。
`);
}

async function doctor() {
  const c = config();
  const cli = new LcedaCli(c.lcedaBin);
  const r = await cli.doctor();
  const out = {
    ok: r.ok,
    bin: c.lcedaBin,
    code: r.code,
    endpoint: r.endpoint || null,
    connected: r.connected === true,
    bridgeVersion: r.bridgeVersion || null,
    stdout: r.stdout.slice(0, 500),
    stderr: r.stderr.slice(0, 500),
    model: { baseUrl: c.model.baseUrl, model: c.model.model, apiKey: c.model.apiKey ? 'set' : 'missing' }
  };
  console.log(JSON.stringify(out, null, 2));
  if (!r.ok) {
    console.error('\n提示：安装嘉立创EDA专业版，或把 LCEDA_BIN 指向 lceda-pro 可执行文件。');
    process.exitCode = 2;
  }
}

function inspect() {
  const projectPath = positional()[0];
  if (!projectPath) {
    console.error('缺少工程目录。用法：wisheda inspect <工程目录>');
    process.exitCode = 1;
    return;
  }
  const p = readProject(projectPath);
  if (has('--json')) {
    console.log(JSON.stringify({ ok: true, project: p }, null, 2));
    return;
  }
  console.log(projectBrief(p));
  console.log(`索引错误：${p.indexError || '无'}`);
  if (p.duplicates.length) console.log(`重复位号：${p.duplicates.map((d) => d.designator || d.key).join(', ')}`);
  if (p.components.length) {
    console.log('\n元件：');
    for (const c of p.components.slice(0, 30)) {
      console.log(`- ${c.designator || '(无位号)'} | ${c.name || '-'} | ${c.footprint || '(无封装)'} | ${c.manufacturer || '-'} ${c.partNumber || ''}`);
    }
    if (p.components.length > 30) console.log(`- ... 还有 ${p.components.length - 30} 个`);
  }
}

async function audit() {
  const projectPath = positional()[0];
  if (!projectPath) {
    console.error('缺少工程目录。用法：wisheda audit <工程目录> --out reports/board.md [--drc]');
    process.exitCode = 1;
    return;
  }
  const p = readProject(projectPath);
  const findings = runDfm(p);
  const counts = summarizeFindings(findings);
  const drcResult = has('--drc') ? await runDrc(projectPath) : null;
  const outPath = valueOf('--out') || '';
  const run = {
    cliCommand: has('--drc')
      ? 'lceda-pro open + invoke（真实 DRC）'
      : 'lceda-pro doctor（未执行，本报告为离线规则体检）',
    realAccess: has('--drc') ? '真实接入：.eprj3 解析 + 专业版 DRC' : '离线解析：.eprj3 文件夹工程',
    mcpTools: 0,
    model: '未接入（离线规则模式）',
    writes: 0
  };
  const report = renderReport({ project: p, findings, run, drc: drcResult });
  if (outPath) {
    const abs = path.resolve(process.cwd(), outPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, report, 'utf8');
    console.error(`报告已写入：${abs}`);
  }
  if (has('--json')) {
    console.log(JSON.stringify({ ok: true, project: p.name, counts, findings }, null, 2));
  } else {
    console.log(`工程：${p.name}`);
    console.log(`问题：blocker ${counts.blocker} / high ${counts.high} / medium ${counts.medium} / low ${counts.low}`);
    for (const f of findings.slice(0, 20)) console.log(`- [${f.severity}] ${f.id} ${f.title}`);
    if (findings.length > 20) console.log(`- ... 还有 ${findings.length - 20} 条，见报告`);
  }
}

async function mcpTools() {
  const c = config();
  const cli = new LcedaCli(c.lcedaBin);
  const client = cli.startMcp();
  try {
    await client.start();
    const tools = await client.listTools();
    console.log(JSON.stringify({ ok: true, count: tools.length, tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) }, null, 2));
  } catch (e) {
    console.error('MCP 连接失败：' + (e?.message || e));
    console.error('提示：先启动嘉立创EDA专业版，再执行 lceda-pro --mcp stdio 检查。');
    process.exitCode = 2;
  } finally {
    client.close();
  }
}

async function drc() {
  const projectPath = positional()[0];
  if (!projectPath) {
    console.error('用法：wisheda drc <工程目录> [--out reports/xxx-drc.json]');
    process.exitCode = 1;
    return;
  }
  const r = await runDrc(projectPath, {
    timeoutMs: Number(valueOf('--timeout') || 180000),
    session: valueOf('--session') || null
  });
  const outPath = valueOf('--out') || path.join('reports', `${path.basename(path.resolve(projectPath))}-drc.json`);
  const abs = path.resolve(process.cwd(), outPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(r, null, 2), 'utf8');
  if (has('--json')) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    console.log(`工程：${path.basename(path.resolve(projectPath))}`);
    console.log(summarizeDrc(r));
    for (const v of (r.violations || []).slice(0, 20)) {
      console.log(`- ${v.ruleName || '未知规则'} | ${v.errorType || ''} | ${v.explanation || ''}`);
    }
    console.error(`原始结果：${abs}`);
  }
  process.exitCode = r.stage === 'done' ? (r.ok ? 0 : 5) : 2;
}

async function eco() {
  const projectPath = positional()[0];
  if (!projectPath) {
    console.error('用法：wisheda eco <工程目录> --ref C1 --value 2nF --allow-write');
    process.exitCode = 1;
    return;
  }
  if (!ALLOW_WRITE) {
    console.error('拒绝：ECO 是写操作，必须显式加 --allow-write。');
    process.exitCode = 3;
    return;
  }
  const designator = valueOf('--ref');
  const to = valueOf('--value');
  if (!designator || !to) {
    console.error('缺少 --ref 或 --value。');
    process.exitCode = 1;
    return;
  }
  const r = await runEco(projectPath, {
    designator,
    field: valueOf('--field') || 'Value',
    to,
    session: valueOf('--session') || null,
    timeoutMs: Number(valueOf('--timeout') || 120000)
  });
  const outPath = valueOf('--out') || path.join('reports', `${path.basename(path.resolve(projectPath))}-eco.json`);
  const abs = path.resolve(process.cwd(), outPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(r, null, 2), 'utf8');
  if (has('--json')) {
    console.log(JSON.stringify(r, null, 2));
  } else if (r.stage === 'done') {
    console.log(`工程：${path.basename(path.resolve(projectPath))}`);
    console.log(`ECO：${r.designator}.${r.field} ${r.before} → ${r.after}（changed=${r.changed}）`);
    for (const w of r.warnings || []) console.log(`- 警告：${w}`);
    console.error(`原始结果：${abs}`);
  } else {
    console.error(`ECO 失败：${r.stage} ${r.error?.message || ''}`);
    console.error(`原始结果：${abs}`);
  }
  process.exitCode = r.stage === 'done' ? 0 : 2;
}

function handoff() {
  const projectPath = positional()[0];
  if (!projectPath) {
    console.error('用法：wisheda handoff <工程目录> [--dir 交付目录] [--out reports/handoff.md]');
    process.exitCode = 1;
    return;
  }
  const project = readProject(projectPath);
  const result = checkHandoff(project, { dir: valueOf('--dir') || projectPath });
  const outPath = valueOf('--out') || '';
  if (outPath) {
    const abs = path.resolve(process.cwd(), outPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, renderHandoff(result), 'utf8');
    console.error(`报告已写入：${abs}`);
  }
  if (has('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`工程：${result.project.name}`);
    console.log(`交付：Gerber ${result.artifacts.gerbers.length} / BOM ${result.artifacts.boms.length} / 坐标 ${result.artifacts.positions.length}`);
    console.log(`结论：${result.ok ? '齐套' : `${result.findings.length} 个缺项`}`);
    for (const f of result.findings.slice(0, 20)) console.log(`- [${f.severity}] ${f.id} ${f.title}`);
  }
  process.exitCode = result.ok ? 0 : 5;
}

async function ask() {
  const wish = positional()[0] || '';
  const projectPath = valueOf('--project');
  if (!wish || !projectPath) {
    console.error('用法：wisheda ask "<愿望>" --project <工程目录> [--allow-write] [--out reports/xxx.md]');
    process.exitCode = 1;
    return;
  }
  const p = readProject(projectPath);
  const c = config();
  const allowWrite = has('--allow-write') || c.allowWrite;
  const cli = new LcedaCli(c.lcedaBin);
  const client = cli.startMcp();
  const trace = new Trace(path.resolve(process.cwd(), 'reports', `${p.name}-trace.jsonl`));
  try {
    await client.start();
    const result = await runAgent({
      wish,
      project: p,
      client,
      llm: (args) => chat({ ...c.model, ...args }),
      maxSteps: c.agentMaxSteps,
      allowWrite,
      trace
    });
    const outPath = valueOf('--out');
    if (outPath && result.text) {
      const abs = path.resolve(process.cwd(), outPath);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, result.text, 'utf8');
      console.error(`结果已写入：${abs}`);
    }
    if (has('--json')) {
      console.log(JSON.stringify({ ok: result.ok, steps: result.steps, text: result.text, trace: trace.file }, null, 2));
    } else {
      console.log(result.text);
      console.error(`步数：${result.steps}；轨迹：${trace.file}`);
    }
    process.exitCode = result.ok ? 0 : 4;
  } catch (e) {
    console.error('Agent 运行失败：' + (e?.message || e));
    console.error('检查项：嘉立创EDA专业版是否启动、LCEDA_BIN 是否正确、模型端点是否可用。');
    trace.finish({ ok: false, error: String(e?.message || e) });
    process.exitCode = 2;
  } finally {
    client.close();
  }
}

async function mcpCall() {
  const tool = positional()[0];
  if (!tool) {
    console.error('用法：wisheda mcp-call <工具名> [--args \'{"path":"..."}\']');
    process.exitCode = 1;
    return;
  }
  const raw = valueOf('--args');
  let args = {};
  if (raw) {
    try { args = JSON.parse(raw); } catch (e) {
      console.error('--args 不是合法 JSON：' + (e?.message || e));
      process.exitCode = 1;
      return;
    }
  }
  const c = config();
  const cli = new LcedaCli(c.lcedaBin);
  const client = cli.startMcp();
  try {
    await client.start();
    const result = await client.callTool(tool, args);
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    console.error('MCP 调用失败：' + (e?.message || e));
    process.exitCode = 2;
  } finally {
    client.close();
  }
}

async function main() {
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') return printHelp();
  if (cmd === 'doctor') return doctor();
  if (cmd === 'inspect') return inspect();
  if (cmd === 'audit') return audit();
  if (cmd === 'drc') return drc();
  if (cmd === 'eco') return eco();
  if (cmd === 'handoff') return handoff();
  if (cmd === 'mcp-tools') return mcpTools();
  if (cmd === 'mcp-call') return mcpCall();
  if (cmd === 'ask') return ask();
  console.error('未知命令：' + cmd);
  printHelp();
  process.exitCode = 1;
}

main().catch((e) => {
  console.error(e?.stack || e?.message || String(e));
  process.exitCode = 3;
});
