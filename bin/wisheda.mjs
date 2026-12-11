#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnv, config } from '../src/config.mjs';
import { readProject, projectBrief } from '../src/lceda/project.mjs';
import { runDfm, summarizeFindings } from '../src/rules/dfm.mjs';
import { renderReport } from '../src/report/render.mjs';
import { LcedaCli } from '../src/lceda/cli.mjs';
import { runDrc, summarizeDrc } from '../src/lceda/drc.mjs';
import { runEco } from '../src/lceda/eco.mjs';
import { verifyPlacement } from '../src/lceda/placement.mjs';
import { checkHandoff, renderHandoff } from '../src/handoff/check.mjs';
import { export3d } from '../src/lceda/export3d.mjs';
import { unpack3dZip, summarizeObj, makeScene, writeSceneJson, sha256File } from '../src/viewer/obj.mjs';
import { startViewer } from '../src/viewer/server.mjs';
import { probeMoveWithReflection } from '../src/viewer/pro-write.mjs';
import { applyWish } from '../src/cad/apply.mjs';
import { buildProduct } from '../src/product/build.mjs';
import { defaultSelection } from '../src/product/catalog.mjs';
import { planOpenDesign } from '../src/open/planner.mjs';
import { startWish, answerWish, planWish, loadWishSession, packageWish } from '../src/open/wish.mjs';
import { buildHandoffPackage, verifyHandoffPackage } from '../src/handoff/package.mjs';
import { runAgent } from '../src/agent/loop.mjs';
import { ReflectionLedger, ToolPolicy, readReflection, summarizeReflection } from '../src/agent/reflection.mjs';
import { chat } from '../src/agent/llm.mjs';
import { Trace } from '../src/agent/trace.mjs';
import { displayPath } from '../src/util/paths.mjs';

loadEnv();

const PKG = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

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

const VIEWER_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'viewer');

function ensureViewerAssets(outDir) {
  const absOut = path.resolve(outDir);
  const absViewer = path.resolve(VIEWER_ROOT);
  if (absOut === absViewer) return;
  const indexPath = path.join(absOut, 'index.html');
  if (!fs.existsSync(indexPath) && fs.existsSync(path.join(absViewer, 'index.html'))) {
    fs.copyFileSync(path.join(absViewer, 'index.html'), indexPath);
  }
  const vendorPath = path.join(absOut, 'vendor');
  if (!fs.existsSync(vendorPath) && fs.existsSync(path.join(absViewer, 'vendor'))) {
    fs.cpSync(path.join(absViewer, 'vendor'), vendorPath, { recursive: true });
  }
}

function printHelp() {
  console.log(`WishEDA ${PKG.version}

用法：
  wisheda doctor
  wisheda inspect <工程目录> [--pcb <名称|uuid>] [--json]
  wisheda audit <工程目录> [--pcb <名称|uuid>] [--out reports/board.md] [--drc] [--json]
  wisheda drc <工程目录> [--pcb <名称|uuid>] [--out reports/board-drc.json] [--json]
  wisheda write-probe <工程目录> --pcb PCB4 --ref C1 --dx 1 --dy 0 --confirm [--json]
  wisheda eda-verify [--stage <staging目录>] [--evidence reports/eda-placement.json] [--json]
  wisheda eco <工程目录> --ref C1 --value 2nF --allow-write [--json]
  wisheda handoff <工程目录> [--dir 交付目录] [--out reports/handoff.md]
  wisheda 3d <工程目录> [--out viewer] [--session <id>] [--from-zip viewer/board.zip] [--project <名称>] [--pcb <名称>] [--layers <n>] [--json]
  wisheda model "<许愿>" [--scene viewer/scene.json] [--out viewer] [--json]
  wisheda product [--scene viewer/scene.json] [--out viewer] [--select id1,id2|--reset] [--json]
  wisheda open "<目标>" [--out designs/xxx] [--select id1,id2] [--json]
  wisheda wish "<目标>" [--out wish-sessions/xxx] [--json]
  wisheda wish --session <会话目录> [--answer C-01=50kg]... [--defaults] [--plan] [--json]
  wisheda wish --session <会话目录> --package [--out handoff] [--confirm-submit] [--json]
  wisheda package --product viewer --out handoff [--confirm-submit] [--json]
  wisheda package --session <会话目录> --out handoff [--confirm-submit] [--json]
  wisheda package --verify <交付包> [--json]
  wisheda viewer [--dir viewer] [--port 4173]
  wisheda mcp-tools
  wisheda mcp-call <工具名> [--args '{"path":"..."}']
  wisheda ask "<愿望>" --project <工程目录> [--allow-write]
  wisheda reflection [--dir .wisheda/reflection] [--policy .wisheda/tool-policy.json] [--json]

说明：
  inspect / audit 默认只读，不会修改工程。
  open 默认只做设计计划；命中移动类目标（跟随行李架/小车）时只输出系统级缺口评估，不硬凑 BOM/PCB。
  wish 是可续跑的许愿会话：目标分类、建议默认值、决策记录、计划/评估/发现报告；不是自由聊天。
  package 把 design-plan/已验证产品打成制造交付包：3D 打印 STL、BOM、Gerber/坐标、装配说明、人工提交门。
  --confirm-submit 只记录“用户已人工确认”，不会联网下单/付款。
  ask 需要模型端点与嘉立创EDA CLI；默认只读，写操作加 --allow-write。
  reflection 读取认知账本，输出 Brier、反思率、工具先验与耗时；不是 AGI 总分。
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
    console.error('缺少工程目录。用法：wisheda inspect <工程目录> [--pcb <名称|uuid>]');
    process.exitCode = 1;
    return;
  }
  let p;
  try {
    p = readProject(projectPath, { pcb: valueOf('--pcb') || undefined });
  } catch (e) {
    console.error(e?.message || String(e));
    process.exitCode = 2;
    return;
  }
  if (has('--json')) {
    console.log(JSON.stringify({ ok: true, project: { ...p, root: displayPath(p.root) } }, null, 2));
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
    console.error('缺少工程目录。用法：wisheda audit <工程目录> [--pcb <名称|uuid>] --out reports/board.md [--drc]');
    process.exitCode = 1;
    return;
  }
  let p;
  try {
    p = readProject(projectPath, { pcb: valueOf('--pcb') || undefined });
  } catch (e) {
    console.error(e?.message || String(e));
    process.exitCode = 2;
    return;
  }
  const findings = runDfm(p);
  const counts = summarizeFindings(findings);
  const drcResult = has('--drc') ? await runDrc(projectPath, { pcb: valueOf('--pcb') || undefined }) : null;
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
    console.error(`报告已写入：${displayPath(abs)}`);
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

async function threeD() {
  const projectPath = positional()[0];
  const fromZip = valueOf('--from-zip');
  if (!projectPath && !fromZip) {
    console.error('用法：wisheda 3d <工程目录> [--out viewer] [--session <id>] [--from-zip viewer/board.zip] [--project <名称>] [--pcb <名称>] [--layers <n>] [--json]');
    process.exitCode = 1;
    return;
  }
  const format = (valueOf('--format') || 'obj').toLowerCase();
  if (format !== 'obj') {
    console.error('V0 只支持 OBJ：STEP 需要 CAD 内核，当前查看器不加载 STEP。');
    process.exitCode = 2;
    return;
  }
  const outDir = path.resolve(valueOf('--out') || 'viewer');
  const zipPath = fromZip ? path.resolve(fromZip) : path.join(outDir, 'board.zip');
  const projectLabel = valueOf('--project') || (projectPath ? path.basename(path.resolve(projectPath)) : path.basename(zipPath, path.extname(zipPath)));
  const pcbLabel = valueOf('--pcb') || null;
  const layerLabel = valueOf('--layers');
  let r;
  if (fromZip) {
    if (!fs.existsSync(zipPath)) {
      console.error(`找不到 ZIP：${zipPath}`);
      process.exitCode = 2;
      return;
    }
    r = {
      ok: true,
      stage: 'from-zip',
      zipFile: zipPath,
      pcb: pcbLabel ? { name: pcbLabel, uuid: null } : null,
      copperLayers: layerLabel != null ? Number(layerLabel) : null,
      sessionId: null
    };
  } else {
    const c = config();
    r = await export3d(projectPath, {
      bin: c.lcedaBin,
      zipFile: zipPath,
      format,
      session: valueOf('--session') || null,
      pcb: pcbLabel || undefined,
      timeoutMs: Number(valueOf('--timeout') || 300000)
    });
    if (!r.ok) {
      console.error(`3D 导出失败：${r.stage} ${r.error?.message || ''}`);
      process.exitCode = 2;
      return;
    }
  }
  let unpacked;
  let summary;
  try {
    unpacked = unpack3dZip(zipPath, outDir);
    summary = summarizeObj(unpacked.objText);
  } catch (e) {
    console.error('3D 解包失败：' + (e?.message || e));
    process.exitCode = 2;
    return;
  }
  const scene = makeScene({
    projectName: projectLabel,
    pcb: r.pcb,
    copperLayers: r.copperLayers,
    objFile: unpacked.objPath,
    mtlFile: unpacked.mtlPath,
    zipFile: zipPath,
    evidence: {
      zipSha256: sha256File(zipPath),
      objSha256: sha256File(unpacked.objPath),
      mtlSha256: unpacked.mtlPath ? sha256File(unpacked.mtlPath) : null,
      zipBytes: fs.statSync(zipPath).size,
      objBytes: fs.statSync(unpacked.objPath).size
    },
    summary,
    sessionId: r.sessionId
  });
  const scenePath = writeSceneJson(path.join(outDir, 'scene.json'), scene);
  ensureViewerAssets(outDir);
  const ok = summary.vertices > 0;
  if (has('--json')) {
    console.log(JSON.stringify({ ok, stage: 'done', zip: zipPath, obj: unpacked.objPath, mtl: unpacked.mtlPath, scene: scenePath, pcb: r.pcb, copperLayers: r.copperLayers, stats: summary }, null, 2));
  } else {
    console.log(`工程：${projectPath ? path.basename(path.resolve(projectPath)) : path.basename(zipPath)}`);
    console.log(`PCB：${r.pcb?.name || '-'}；铜层：${r.copperLayers ?? '-'}`);
    console.log(`3D：顶点 ${summary.vertices} / 面 ${summary.faces} / 材质 ${summary.materials.length}`);
    if (summary.bounds) console.log(`包围盒：${summary.bounds.size.join(' × ')}（OBJ 单位）`);
    console.log(`OBJ：${unpacked.objPath}`);
    console.log(`场景：${scenePath}`);
    if (!ok) console.log('警告：OBJ 没有顶点。先在 EDA 里画板框 / 放器件，再重跑 3d。');
  }
  process.exitCode = ok ? 0 : 6;
}

async function model() {
  const wish = positional()[0];
  if (!wish) {
    console.error('用法：wisheda model "<许愿>" [--scene viewer/scene.json] [--out viewer] [--json]');
    process.exitCode = 1;
    return;
  }
  const scenePath = path.resolve(valueOf('--scene') || 'viewer/scene.json');
  const outDir = path.resolve(valueOf('--out') || 'viewer');
  const r = await applyWish({ wish, scenePath, outDir });
  if (!r.ok) {
    console.error(r.error?.message || '建模失败');
    process.exitCode = r.error?.code === 'KERNEL_FAILED' ? 3 : 2;
    return;
  }
  if (has('--json')) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    console.log(`第 ${r.step} 步 · ${r.action || 'update'}：${r.summary}`);
    if (r.stats) {
      console.log(`几何：${r.stats.vertices} 顶点 / ${r.stats.triangles} 三角形 / 体积 ${r.stats.volumeMm3} mm³`);
      console.log(`包围盒：${r.stats.bounds.size.join(' × ')} mm`);
    }
    if (r.files?.objPath) console.log(`OBJ：${r.files.objPath}`);
    if (r.plan) console.log(`计划：${r.plan}`);
    if (r.scene) console.log(`场景：${r.scene}`);
    if (r.state) console.log(`状态：${r.state}`);
    for (const w of r.warnings || []) console.log('注意：' + w);
  }
  process.exitCode = r.stats?.triangles > 0 ? 0 : 6;
}

async function product() {
  const outDir = path.resolve(valueOf('--out') || 'viewer');
  const scenePath = path.resolve(valueOf('--scene') || path.join(outDir, 'scene.json'));
  let selected;
  const selectIndex = rest.indexOf('--select');
  if (has('--reset')) {
    selected = defaultSelection();
  } else if (selectIndex >= 0) {
    const raw = rest[selectIndex + 1];
    selected = raw && !raw.startsWith('--')
      ? raw.split(',').map((x) => x.trim()).filter(Boolean)
      : [];
  }
  try {
    const result = buildProduct({ outDir, scenePath, selected });
    const reportDir = path.resolve('reports');
    fs.mkdirSync(reportDir, { recursive: true });
    const reportPath = path.join(reportDir, 'product-evidence.json');
    fs.writeFileSync(reportPath, JSON.stringify({
      generatedAt: new Date().toISOString(),
      productName: result.productName || 'WishEDA 智能环境节点',
      selectedIds: result.selectedIds,
      bomSummary: result.bomSummary,
      checkSummary: result.checkSummary,
      checks: result.checks,
      simulation: result.simulation,
      firmware: result.firmware,
      manufacturing: result.manufacturing,
      productionReady: result.productionReady,
      productionBlockers: result.productionBlockers
    }, null, 2), 'utf8');

    if (has('--json')) {
      console.log(JSON.stringify({ ok: true, ...result, report: reportPath }, null, 2));
    } else {
      console.log(`产品：${result.productName || 'WishEDA 智能环境节点'}`);
      console.log(`选型：${result.selectedIds.length} 类 / BOM ${result.bomSummary.lines} 行 / ${result.bomSummary.qty} 个器件 / ¥${result.bomSummary.totalCost}`);
      console.log(`检查：${result.checkSummary.passed}/${result.checkSummary.total} 通过${result.allPassed ? '' : '（有失败项）'}`);
      for (const c of result.checks) console.log(`- [${c.status === 'pass' ? 'PASS' : 'FAIL'}] ${c.id} ${c.title}：${c.detail}`);
      console.log(`仿真：${result.simulation.ok ? 'PASS' : 'FAIL'} · ${result.simulation.stdout.split('\n').filter(Boolean).pop() || ''}`);
      console.log(`固件：${result.firmware.main}`);
      console.log(`产线包：${result.manufacturing.status} · ${result.manufacturing.files.join('、')}`);
      console.log(`量产门禁：${result.productionReady ? '通过' : '未通过'}${result.productionReady ? '' : '（' + result.productionBlockers.join('；') + '）'}`);
      console.log(`证据：${reportPath}`);
    }
    process.exitCode = result.allPassed ? 0 : 6;
  } catch (e) {
    console.error('产品选型/产线包构建失败：' + (e?.message || e));
    process.exitCode = 2;
  }
}

async function openDesign() {
  const goal = positional()[0] || valueOf('--goal');
  if (!goal) {
    console.error('用法：wisheda open "<目标>" [--out designs/xxx] [--select id1,id2] [--json]');
    process.exitCode = 1;
    return;
  }
  const selectIndex = rest.indexOf('--select');
  let selected;
  if (selectIndex >= 0) {
    const raw = rest[selectIndex + 1];
    selected = raw && !raw.startsWith('--') ? raw.split(',').map((x) => x.trim()).filter(Boolean) : [];
  }
  const result = planOpenDesign({
    goal,
    selected,
    outDir: valueOf('--out') || undefined
  });
  if (has('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else if (result.assessment) {
    const a = result.assessment;
    console.log(`目标评估：${a.productClass.label}`);
    console.log(`结论：现在不能产出可制造包（${a.verdict.code} / ${a.verdict.production}）`);
    console.log(`已保存：${displayPath(result.outDir)}/assessment.md、assessment.json`);
    console.log(`必须补齐：${a.missingSubsystems.map((item) => item.name).join(' / ')}`);
    console.log(`关键风险：${a.risks.filter((item) => item.level === 'blocker').slice(0, 3).map((item) => item.title).join('；')}`);
    console.log(`下一步：${a.nextStep}`);
  } else if (!result.ok) {
    console.error(`拒绝生成计划：${result.error.code}`);
    console.error(result.error.message);
    console.error(`下一步：${result.error.nextStep}`);
  } else {
    const s = result.summary;
    const passed = s.checks.filter((item) => item.status === 'pass').length;
    const deferred = s.checks.filter((item) => item.status === 'planned' || item.status === 'not-applicable').length;
    console.log(`设计计划：${s.goal}`);
    console.log(`目录：${displayPath(result.outDir)}`);
    console.log(`选件：${s.selectedIds.length} 类 / BOM ${s.bom.lines} 行 / ${s.bom.qty} 个器件 / ¥${s.bom.totalCny}`);
    console.log(`规划检查：${passed} 通过 / ${deferred} 规划态或无需适用 / 共 ${s.checks.length} 项；planningReady=${s.planningReady}`);
    console.log(`放行门：规划 ${s.gates.planning} / 原理图 ${s.gates.schematic} / PCB ${s.gates.pcb} / 生产资料 ${s.gates.manufacturing}`);
    console.log(`注意：${s.gates.reason}`);
    for (const item of s.checks.filter((c) => c.status === 'fail')) {
      console.log(`- [FAIL] ${item.id} ${item.title}`);
    }
    for (const warning of result.design?.warnings || []) console.log(`- 警告：${warning}`);
    console.log(`文件：design.json / design.md / bom.csv / checklist.md`);
  }
  process.exitCode = result.ok ? (result.summary.planningReady ? 0 : 5) : 2;
}

function parseAnswerFlags() {
  const answers = {};
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] !== '--answer') continue;
    const raw = rest[i + 1];
    if (!raw || raw.startsWith('--')) continue;
    const eq = raw.indexOf('=');
    if (eq > 0) answers[raw.slice(0, eq).trim()] = raw.slice(eq + 1).trim();
  }
  const multi = valueOf('--answers');
  if (multi) {
    for (const part of String(multi).split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0) answers[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
    }
  }
  return answers;
}

function printWishStatus(result) {
  const s = result.session;
  console.log(`许愿会话：${s.id}`);
  console.log(`阶段：${s.stage} / ${s.classification.label}（置信度 ${s.classification.confidence}）`);
  const defaults = s.questions.filter((q) => s.answers[q.id]?.source === 'default').map((q) => q.id);
  if (defaults.length) console.log(`仍是建议默认值：${defaults.join('、')}（用 --answer 覆盖）`);
  console.log(`目录：${displayPath(result.outDir)}`);
  console.log(`下一步：${s.nextAction}`);
}

function printWishPlan(result) {
  if (result.stage === 'design-plan') {
    const s = result.summary;
    console.log(`许愿会话已生成设计计划：${s.goal}`);
    console.log(`目录：${displayPath(result.outDir)}`);
    console.log(`选件：${s.selectedIds.length} 类 / BOM ${s.bom.lines} 行 / ${s.bom.qty} 个器件 / ¥${s.bom.totalCny}`);
    console.log(`规划检查：planningReady=${s.planningReady}；G3 原理图/G4 DRC 仍为 not-run`);
    console.log(`文件：plan/design.json、plan/design.md、plan/bom.csv、plan/checklist.md`);
    return;
  }
  if (result.stage === 'system-gap-assessment') {
    const a = result.summary;
    console.log(`许愿会话已生成系统评估：${a.verdict.code} / ${a.verdict.production}`);
    console.log(`必须补齐：${a.missingSubsystems.map((item) => item.name).join(' / ')}`);
    console.log(`文件：plan/assessment.json、plan/assessment.md`);
    console.log(`下一步：${result.session.nextAction}`);
    return;
  }
  if (result.stage === 'discovery') {
    console.log(`许愿会话已生成发现报告：当前不在已验证块库内，不能选件/BOM/画板。`);
    console.log(`文件：plan/discovery.json、plan/discovery.md`);
    console.log(`下一步：${result.session.nextAction}`);
    return;
  }
  if (result.stage === 'blocked') {
    console.error(`会话被门禁拒绝：${result.error.code}`);
    console.error(result.error.message);
    console.error(`下一步：${result.error.nextStep}`);
    return;
  }
  console.log(`许愿会话：${result.stage}`);
}

function printHandoffPackage(result) {
  if (!result.ok) {
    console.error(`打包失败：${result.error?.code || 'UNKNOWN'}`);
    console.error(result.error?.message || '');
    if (result.error?.nextStep) console.error(`下一步：${result.error.nextStep}`);
    return;
  }
  const m = result.manifest;
  console.log(`制造交付包：${m.product.name}`);
  console.log(`状态：${m.status} / 生产放行=${m.productionReady} / 人工打样=${m.prototypeOrderReady}`);
  console.log(`目录：${displayPath(result.packageDir)}`);
  console.log(`3D：mechanical/${m.mechanical.stl}（${m.mechanical.triangles} 三角面，${m.mechanical.provisional ? '试装件' : '真实 EDA 导出'}）`);
  console.log(`生产文件：jlc/${m.jlc.gerber || '未生成'} / ${m.jlc.bom || '未生成'} / ${m.jlc.cpl || '未生成'}`);
  console.log(`BOM：${m.jlc.designatorCount} 个位号，LCSC 匹配 ${m.jlc.lcscMapped}/${m.jlc.designatorCount}`);
  console.log(`检查：${m.checks.filter((c) => c.status === 'pass').length} pass / ${m.checks.filter((c) => c.status === 'fail').length} fail / ${m.checks.filter((c) => c.status === 'not-run').length} not-run`);
  if (m.blockers.length) {
    console.log('阻断项：');
    for (const b of m.blockers) console.log(`- ${b}`);
  }
  if (result.error?.code === 'PACKAGE_NOT_READY') {
    console.error('未记录人工确认：包未达到可提交状态。');
  } else if (m.submission?.confirmedByUser) {
    console.log('已记录用户人工确认；未联网下单。请手动上传 jlc/ 到嘉立创。');
  }
  console.log('先读：README.md、CHECKLIST.md、jlc/JLC-ORDER.md、assembly/assembly-manual.md');
}

function wish() {
  return wishAsync();
}

async function wishAsync() {
  const sessionDir = valueOf('--session');
  const answers = parseAnswerFlags();
  if (sessionDir && has('--package')) {
    const result = await packageWish({
      sessionDir,
      outDir: valueOf('--out') || undefined,
      confirmSubmit: has('--confirm-submit')
    });
    if (has('--json')) console.log(JSON.stringify(result, null, 2));
    else printHandoffPackage(result);
    process.exitCode = result.ok && result.status === 'ready-for-prototype-order' ? 0 : 2;
    return;
  }

  if (sessionDir) {
    let result;
    if (Object.keys(answers).length || has('--defaults')) {
      result = answerWish({ sessionDir, answers, acceptDefaults: has('--defaults') });
      if (!result.ok) {
        if (has('--json')) console.log(JSON.stringify(result, null, 2));
        else {
          console.error(`会话更新失败：${result.error.code}`);
          console.error(result.error.message);
          console.error(`下一步：${result.error.nextStep}`);
        }
        process.exitCode = 2;
        return;
      }
      if (!has('--plan')) {
        if (has('--json')) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(`已记录 ${result.changes?.length || 0} 项；采用默认 ${result.acceptedDefaults || 0} 项。`);
          printWishStatus(result);
        }
        return;
      }
    }

    if (has('--plan')) {
      result = planWish({ sessionDir });
    } else {
      result = loadWishSession({ sessionDir });
    }
    if (!result.ok && result.stage === 'error') {
      if (has('--json')) console.log(JSON.stringify(result, null, 2));
      else {
        console.error(`许愿会话失败：${result.error.code}`);
        console.error(result.error.message);
        console.error(`下一步：${result.error.nextStep}`);
      }
      process.exitCode = 2;
      return;
    }
    if (has('--json')) {
      console.log(JSON.stringify(result, null, 2));
    } else if (has('--plan')) {
      printWishPlan(result);
    } else {
      printWishStatus(result);
    }
    if (result.stage === 'design-plan') {
      process.exitCode = result.summary?.planningReady ? 0 : 5;
    } else if (['system-gap-assessment', 'discovery', 'blocked'].includes(result.stage)) {
      process.exitCode = 2;
    }
    return;
  }

  const goal = positional()[0] || valueOf('--goal');
  if (!goal) {
    console.error('用法：wisheda wish "<目标>" [--out wish-sessions/xxx] [--json]');
    process.exitCode = 1;
    return;
  }
  const result = startWish({ goal, outDir: valueOf('--out') || undefined });
  if (!result.ok) {
    if (has('--json')) console.log(JSON.stringify(result, null, 2));
    else {
      console.error(`许愿会话创建失败：${result.error.code}`);
      console.error(result.error.message);
      console.error(`下一步：${result.error.nextStep}`);
    }
    process.exitCode = 2;
    return;
  }
  if (has('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printWishStatus(result);
    const ids = result.session.questions.map((q) => q.id).join('、');
    console.log(`已生成建议：${ids}；下一步可 --answer 覆盖，或直接 --defaults --plan。`);
  }
}

async function packageCommand() {
  const verifyDir = valueOf('--verify');
  if (verifyDir) {
    const r = verifyHandoffPackage({ packageDir: verifyDir });
    if (has('--json')) console.log(JSON.stringify(r, null, 2));
    else {
      console.log(`交付包校验：${r.ok ? 'PASS' : (r.integrityOk ? '完整性 PASS / 订单门 BLOCKED' : 'FAIL')}`);
      console.log(`目录：${displayPath(r.packageDir)}`);
      for (const c of r.checks) console.log(`- [${c.status}] ${c.id} ${c.title}：${c.detail}`);
      for (const b of r.blockers || []) console.error(`- 阻断：${b}`);
    }
    process.exitCode = r.ok ? 0 : 2;
    return;
  }
  const productDir = valueOf('--product');
  const sessionDir = valueOf('--session');
  if (!productDir && !sessionDir) {
    console.error('用法：wisheda package --product viewer --out handoff | --session <目录> --out handoff | --verify <交付包>');
    process.exitCode = 1;
    return;
  }
  const outDir = valueOf('--out') || 'handoff';
  let result;
  if (sessionDir) {
    result = await packageWish({
      sessionDir,
      outDir,
      confirmSubmit: has('--confirm-submit')
    });
  } else {
    result = await buildHandoffPackage({
      source: 'product',
      productDir,
      outDir,
      confirmSubmit: has('--confirm-submit'),
      includeEdaSource: !has('--no-eda-source')
    });
  }
  if (has('--json')) console.log(JSON.stringify(result, null, 2));
  else printHandoffPackage(result);
  process.exitCode = result.ok && result.status === 'ready-for-prototype-order' ? 0 : 2;
}

async function viewer() {
  const root = path.resolve(valueOf('--dir') || 'viewer');
  const port = Number(valueOf('--port') || 4173);
  if (!fs.existsSync(path.join(root, 'scene.json'))) {
    console.error('没有 scene.json：先运行 wisheda 3d <工程目录>。');
    process.exitCode = 2;
    return;
  }
  const r = await startViewer({
    rootDir: root,
    port,
    onModel: (wish) => applyWish({ wish, scenePath: path.join(root, 'scene.json'), outDir: root }),
    onProduct: (selected) => buildProduct({
      outDir: root,
      scenePath: path.join(root, 'scene.json'),
      selected
    })
  });
  console.log(`WishEDA 3D 查看器：${r.url}`);
  console.log('按 Ctrl+C 停止。');
  if (has('--open')) {
    const { spawn } = await import('node:child_process');
    spawn('cmd', ['/c', 'start', '', r.url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  }
  await new Promise(() => {});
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
    console.error('用法：wisheda drc <工程目录> [--pcb <名称|uuid>] [--out reports/xxx-drc.json]');
    process.exitCode = 1;
    return;
  }
  const r = await runDrc(projectPath, {
    timeoutMs: Number(valueOf('--timeout') || 180000),
    session: valueOf('--session') || null,
    pcb: valueOf('--pcb') || null
  });
  const outPath = valueOf('--out') || path.join('reports', `${path.basename(path.resolve(projectPath))}-drc.json`);
  const abs = path.resolve(process.cwd(), outPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const printable = { ...r, projectFile: displayPath(r.projectFile) };
  fs.writeFileSync(abs, JSON.stringify(printable, null, 2), 'utf8');
  if (has('--json')) {
    console.log(JSON.stringify(printable, null, 2));
  } else {
    console.log(`工程：${path.basename(path.resolve(projectPath))}${valueOf('--pcb') ? ` / ${valueOf('--pcb')}` : ''}`);
    console.log(summarizeDrc(r));
    for (const v of (r.violations || []).slice(0, 20)) {
      console.log(`- ${v.ruleName || '未知规则'} | ${v.errorType || ''} | ${v.explanation || ''}`);
    }
    console.error(`原始结果：${displayPath(abs)}`);
  }
  process.exitCode = r.stage === 'done' ? (r.ok ? 0 : 5) : 2;
}

async function edaVerify() {
  try {
    const result = verifyPlacement({
      stageDir: valueOf('--stage') || undefined,
      evidencePath: valueOf('--evidence') || undefined
    });
    if (has('--json')) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`EDA 落位证据：${result.evidencePath}`);
      console.log(`板：${result.project.board || '-'} / ${result.project.schematic || '-'} / ${result.project.pcb || '-'}`);
      for (const c of result.checks) {
        console.log(`- [${c.status === 'pass' ? 'PASS' : 'FAIL'}] ${c.id} ${c.detail}`);
      }
      console.log(`结论：${result.ok ? '证据链一致' : '证据链不一致'}；量产门禁仍为 false，不能据此投板。`);
    }
    process.exitCode = result.ok ? 0 : 5;
  } catch (e) {
    console.error('EDA 证据核验失败：' + (e?.message || e));
    process.exitCode = 2;
  }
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
    console.error(`报告已写入：${displayPath(abs)}`);
  }
  if (has('--json')) {
    console.log(JSON.stringify({ ...result, project: { ...result.project, root: displayPath(result.project.root) } }, null, 2));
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
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeName = String(p.name || 'project').replace(/[\\/:*?"<>|]+/g, '_');
  const ledgerRel = path.join('.wisheda', 'reflection', `${safeName}-${stamp}.jsonl`).replace(/\\/g, '/');
  const ledger = new ReflectionLedger(path.resolve(process.cwd(), ledgerRel));
  const policy = new ToolPolicy(path.resolve(process.cwd(), '.wisheda', 'tool-policy.json'));
  try {
    await client.start();
    const result = await runAgent({
      wish,
      project: p,
      client,
      llm: (args) => chat({ ...c.model, ...args }),
      maxSteps: c.agentMaxSteps,
      allowWrite,
      trace,
      ledger,
      policy,
      taskId: ledgerRel
    });
    const outPath = valueOf('--out');
    if (outPath && result.text) {
      const abs = path.resolve(process.cwd(), outPath);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, result.text, 'utf8');
      console.error(`结果已写入：${abs}`);
    }
    if (has('--json')) {
      console.log(JSON.stringify({ ok: result.ok, steps: result.steps, text: result.text, trace: trace.file, reflection: result.reflection, reflectionLedger: ledgerRel }, null, 2));
    } else {
      console.log(result.text);
      const r = result.reflection;
      if (r) console.error(`步数：${result.steps}；反思样本：${r.samples}；Brier：${r.brier ?? '-'}；Brier skill：${r.brierSkill ?? '-'}；账本：${ledgerRel}`);
      else console.error(`步数：${result.steps}；轨迹：${trace.file}`);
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

async function reflection() {
  const dir = valueOf('--dir') || path.resolve(process.cwd(), '.wisheda', 'reflection');
  const policyFile = valueOf('--policy') || path.resolve(process.cwd(), '.wisheda', 'tool-policy.json');
  const summary = summarizeReflection(readReflection(dir));
  const policy = new ToolPolicy(policyFile);
  const out = { ...summary, policy: policy.snapshot() };
  if (has('--json')) {
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  console.log(`认知账本：${summary.samples} 次已执行工具调用（成功 ${summary.successes} / 失败 ${summary.failures}，拒绝 ${summary.denied}，阻塞 ${summary.blocked ?? 0}）`);
  console.log(`Brier：${summary.brier ?? '-'}；基线：${summary.baselineBrier ?? '-'}；Brier skill：${summary.brierSkill ?? '-'}`);
  console.log(`反思率：${summary.reflectionRate == null ? '-' : summary.reflectionRate}（失败后下一次同动作降预测或转成功的比例）`);
  console.log(`耗时：${summary.totalCostMs}ms；已验证调用/秒：${summary.verifiedPerSecond ?? '-'}`);
  if (summary.byAction.length) {
    console.log('按动作：');
    for (const a of summary.byAction) console.log(`- ${a.action}: ${a.successes}/${a.calls}，平均 ${a.meanCostMs}ms`);
  } else {
    console.log('还没有账本记录。先跑一次 wisheda ask，或让 Viewer 的工程 Agent 调一次专业工具。');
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

async function writeProbe() {
  const project = positional()[0];
  if (!project) {
    console.error('用法：wisheda write-probe <工程目录> --pcb PCB4 --ref C1 --dx 1 --dy 0 --confirm');
    process.exitCode = 1;
    return;
  }
  try {
    const r = await probeMoveWithReflection(VIEWER_ROOT, project, {
      pcb: valueOf('--pcb'),
      ref: valueOf('--ref') || 'C1',
      dxMm: Number(valueOf('--dx') || 1),
      dyMm: Number(valueOf('--dy') || 0),
      confirm: has('--confirm')
    });
    console.log(JSON.stringify(r, null, 2));
    if (!r.ok) process.exitCode = 2;
  } catch (e) {
    console.error('受控试移失败：' + (e?.message || e));
    process.exitCode = 2;
  }
}

async function main() {
  if (cmd === 'help' || cmd === '--help' || cmd === '-h') return printHelp();
  if (cmd === 'doctor') return doctor();
  if (cmd === 'inspect') return inspect();
  if (cmd === 'audit') return audit();
  if (cmd === 'drc') return drc();
  if (cmd === 'write-probe') return writeProbe();
  if (cmd === 'eda-verify') return edaVerify();
  if (cmd === 'eco') return eco();
  if (cmd === 'handoff') return handoff();
  if (cmd === '3d') return threeD();
  if (cmd === 'model') return model();
  if (cmd === 'product') return product();
  if (cmd === 'open') return openDesign();
  if (cmd === 'wish') return wish();
  if (cmd === 'package') return packageCommand();
  if (cmd === 'viewer') return viewer();
  if (cmd === 'mcp-tools') return mcpTools();
  if (cmd === 'mcp-call') return mcpCall();
  if (cmd === 'ask') return ask();
  if (cmd === 'reflection') return reflection();
  console.error('未知命令：' + cmd);
  printHelp();
  process.exitCode = 1;
}

main().catch((e) => {
  console.error(e?.stack || e?.message || String(e));
  process.exitCode = 3;
});
