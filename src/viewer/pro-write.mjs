import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { LcedaCli, resolveProjectFile, findSessionForProject } from '../lceda/cli.mjs';
import { runDrc, summarizeDrc } from '../lceda/drc.mjs';
import { readProject } from '../lceda/project.mjs';
import { recordWriteProbeReflection } from '../agent/write-reflection.mjs';
import { assertAllowedProject } from './pro-tools.mjs';

export const MIL_PER_MM = 39.37007874015748;
export const MAX_MOVE_MM = 5;

export function normalizeMove({ ref, dxMm, dyMm } = {}) {
  const designator = String(ref || '').trim().toUpperCase();
  if (!designator) throw new Error('缺少位号（例如 C1）。');
  const dx = Number(dxMm ?? 1);
  const dy = Number(dyMm ?? 0);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new Error('dx/dy 必须是数字（单位 mm）。');
  if (Math.abs(dx) > MAX_MOVE_MM || Math.abs(dy) > MAX_MOVE_MM) {
    throw new Error(`受控试移单轴最多 ${MAX_MOVE_MM} mm；当前 dx=${dx}, dy=${dy}。`);
  }
  if (Math.abs(dx) < 0.0001 && Math.abs(dy) < 0.0001) throw new Error('dx/dy 不能同时为 0。');
  return { designator, dxMm: dx, dyMm: dy, dxMil: dx * MIL_PER_MM, dyMil: dy * MIL_PER_MM };
}

function readCode(pcb, ref) {
  return `
try { await eda.dmt_Project.waitForReady(); } catch (_e) {}
let pcbs = [];
for (let i = 0; i < 40; i++) {
  pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
  if (pcbs && pcbs.length) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!pcbs || !pcbs.length) throw new Error('工程内没有 PCB 文档');
const target = ${JSON.stringify(String(pcb || ''))};
const board = target
  ? pcbs.find((p) => String(p.name) === target || String(p.uuid) === target)
  : pcbs[0];
if (!board) throw new Error('未找到 PCB：' + target + '；可选：' + pcbs.map((p) => p.name).join(', '));
const tab = await eda.dmt_EditorControl.openDocument(board.uuid);
const ready = await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000);
if (!ready) throw new Error('PCB 文档未在 60 秒内就绪');
const comps = await eda.pcb_PrimitiveComponent.getAll();
const c = comps.find((x) => String(x.designator).toUpperCase() === ${JSON.stringify(ref)});
if (!c) throw new Error('未找到位号：' + ${JSON.stringify(ref)} + '；可选：' + comps.map((x) => x.designator).join(', '));
const drc = await eda.pcb_Drc.checkDetailed({});
return {
  pcb: { name: board.name, uuid: board.uuid },
  component: { designator: c.designator, x: c.x, y: c.y, rotation: c.rotation, footprint: c.footprint?.name || null, model3D: c.model3D?.name || null },
  drc: { state: drc.state, totalCount: drc.totalCount, violations: (drc.violations || []).slice(0, 10) }
};`;
}

function moveCode(pcb, ref, x, y) {
  return `
try { await eda.dmt_Project.waitForReady(); } catch (_e) {}
let pcbs = [];
for (let i = 0; i < 40; i++) {
  pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
  if (pcbs && pcbs.length) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!pcbs || !pcbs.length) throw new Error('工程内没有 PCB 文档');
const target = ${JSON.stringify(String(pcb || ''))};
const board = pcbs.find((p) => String(p.name) === target || String(p.uuid) === target);
if (!board) throw new Error('未找到 PCB：' + target);
const tab = await eda.dmt_EditorControl.openDocument(board.uuid);
await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000);
const comps = await eda.pcb_PrimitiveComponent.getAll();
const c = comps.find((x) => String(x.designator).toUpperCase() === ${JSON.stringify(ref)});
if (!c) throw new Error('未找到位号：' + ${JSON.stringify(ref)});
const before = { x: c.x, y: c.y, rotation: c.rotation };
c.setState_X(${Number(x)});
c.setState_Y(${Number(y)});
await c.done();
const saved = await eda.pcb_Document.save();
const afterComps = await eda.pcb_PrimitiveComponent.getAll();
const after = afterComps.find((x) => String(x.designator).toUpperCase() === ${JSON.stringify(ref)});
const drc = await eda.pcb_Drc.checkDetailed({});
return {
  before,
  after: { x: after.x, y: after.y, rotation: after.rotation },
  saved,
  drc: { state: drc.state, totalCount: drc.totalCount, violations: (drc.violations || []).slice(0, 10) }
};`;
}

function makeSandbox(rootDir, sourceFile) {
  const base = path.resolve(rootDir, '..', '.staging');
  fs.mkdirSync(base, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  let dir = path.join(base, `WishEDA Agent Write ${stamp}`);
  let i = 1;
  while (fs.existsSync(dir)) dir = path.join(base, `WishEDA Agent Write ${stamp}-${i++}`);
  fs.cpSync(path.dirname(sourceFile), dir, { recursive: true });
  return { dir, file: path.join(dir, path.basename(sourceFile)) };
}

async function invoke(cli, sessionId, code, timeoutMs) {
  const r = await cli.invoke(sessionId, code, { timeoutMs });
  if (!r.ok || !r.json?.value) {
    throw new Error(r.json?.error?.message || r.stderr || '嘉立创EDA 执行失败');
  }
  return r.json.value;
}

/**
 * 受控试移：只写副本，移动一个元件并保存，跑 DRC，再回滚并复跑 DRC。
 * 原工程不动；副本保留在 .staging，便于复核。
 */
export async function probeMove(rootDir, projectPath, opts = {}) {
  const abs = assertAllowedProject(rootDir, projectPath);
  const move = normalizeMove(opts);
  if (opts.confirm !== true) {
    const err = new Error('受控试移必须先显式 confirm=true。');
    err.code = 'WRITE_CONFIRM_REQUIRED';
    throw err;
  }
  const pcb = String(opts.pcb || '').trim();
  if (!pcb) throw new Error('受控试移必须指定 PCB，避免多板工程写错板。');

  const sourceFile = resolveProjectFile(abs);
  const sandbox = makeSandbox(rootDir, sourceFile);
  const cli = new LcedaCli(opts.bin || process.env.LCEDA_BIN || 'lceda-pro');
  const opened = await cli.openProject(sandbox.file, { headless: true, timeoutMs: 60000 });
  if (!opened.ok) throw new Error(opened.json?.error?.message || opened.stderr || '打开副本失败');
  const sessionId = opened.json?.value?.sessionId || opened.json?.session || null;
  if (!sessionId) throw new Error('副本没有拿到编辑器会话');

  const tools = ['copyProject', 'openProject', 'pcb_PrimitiveComponent.getAll', 'pcb_Drc.checkDetailed', 'pcb_Document.save'];
  const base = await invoke(cli, sessionId, readCode(pcb, move.designator), 120000);
  if (base.drc?.state !== 'passed') {
    return {
      ok: false,
      stage: 'blocked',
      verdict: 'baseline-drc-not-passed',
      sourceProject: sourceFile,
      sandboxProject: sandbox.file,
      sandboxDir: sandbox.dir,
      sessionId,
      pcb: base.pcb,
      move: {
        designator: move.designator,
        dxMm: move.dxMm,
        dyMm: move.dyMm,
        dxMil: Math.round(move.dxMil * 1000) / 1000,
        dyMil: Math.round(move.dyMil * 1000) / 1000
      },
      before: base.component,
      moved: null,
      restored: null,
      drcBefore: base.drc,
      drcMoved: null,
      drcRestored: null,
      saved: { moved: false, restored: false },
      tools,
      findings: [{
        severity: 'error',
        code: 'BASELINE_DRC_NOT_PASSED',
        message: `试移前 DRC ${base.drc.state}（${base.drc.totalCount} 条），无法区分新问题；未执行移动。`,
        refs: [move.designator]
      }],
      summary: `受控试移未执行：试移前 DRC 已是 ${base.drc.state}（${base.drc.totalCount} 条）。先修基线，再做试移。`
    };
  }
  const x2 = Number(base.component.x) + move.dxMil;
  const y2 = Number(base.component.y) + move.dyMil;
  let moved = null;
  let restored = null;
  let movedError = null;
  let restoreError = null;

  try {
    moved = await invoke(cli, sessionId, moveCode(base.pcb.name, move.designator, x2, y2), 180000);
  } catch (e) {
    movedError = e;
  }

  // 无论移动/DRC 是否失败，都尝试回到原坐标；失败副本仍保留。
  try {
    restored = await invoke(cli, sessionId, moveCode(base.pcb.name, move.designator, base.component.x, base.component.y), 180000);
  } catch (e) {
    restoreError = e;
  }

  const findings = [];
  const add = (severity, code, message, refs = []) => findings.push({ severity, code, message, refs });
  if (movedError) add('error', 'MOVE_FAILED', `移动失败：${movedError.message}`, [move.designator]);
  if (moved?.drc && moved.drc.state !== 'passed') {
    add('warn', 'MOVE_EXPOSED_DRC', `试移后 DRC ${moved.drc.state}，${moved.drc.totalCount} 条违规；这正是受控试移要暴露的问题。`, [move.designator]);
  } else if (moved) {
    add('info', 'MOVE_DRC_PASSED', `试移后 DRC passed，${moved.drc?.totalCount || 0} 条违规。`, [move.designator]);
  }
  if (restoreError) add('error', 'RESTORE_FAILED', `回滚失败：${restoreError.message}`, [move.designator]);
  else if (restored?.drc?.state === 'passed') {
    add('info', 'ROLLBACK_RESTORED', `已回滚到原坐标，DRC passed，${restored.drc.totalCount || 0} 条违规。`, [move.designator]);
  } else {
    add('error', 'RESTORE_DRC_NOT_PASSED', `回滚后 DRC 仍未通过：${summarizeDrc(restored?.drc || {})}`, [move.designator]);
  }

  const ok = !movedError && !restoreError && moved?.saved === true && restored?.saved === true && restored?.drc?.state === 'passed';
  return {
    ok,
    stage: ok ? 'done' : 'error',
    verdict: moved?.drc && moved.drc.state !== 'passed' ? 'found-layout-risk' : 'no-new-drc-violation',
    sourceProject: sourceFile,
    sandboxProject: sandbox.file,
    sandboxDir: sandbox.dir,
    sessionId,
    pcb: base.pcb,
    move: {
      designator: move.designator,
      dxMm: move.dxMm,
      dyMm: move.dyMm,
      dxMil: Math.round(move.dxMil * 1000) / 1000,
      dyMil: Math.round(move.dyMil * 1000) / 1000
    },
    before: base.component,
    moved: moved?.after || null,
    restored: restored?.after || null,
    drcBefore: base.drc,
    drcMoved: moved?.drc || null,
    drcRestored: restored?.drc || null,
    saved: { moved: Boolean(moved?.saved), restored: Boolean(restored?.saved) },
    tools,
    findings,
    summary: ok
      ? `受控试移 ${move.designator} ${move.dxMm}mm/${move.dyMm}mm：移动后 DRC ${moved?.drc?.state || 'unknown'}（${moved?.drc?.totalCount ?? '?'} 条），已回滚，回滚后 DRC ${restored?.drc?.state}（${restored?.drc?.totalCount ?? 0} 条）。原工程未动。`
      : `受控试移未完成：${(movedError || restoreError)?.message || '回滚后 DRC 未通过'}`
  };
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/**
 * 高层受控试移入口：执行 probeMove，并把“能否安全执行并回滚”写入反思账本。
 * 注意：布局风险（moved DRC 失败）不是试移动作失败，单独记 designRisk。
 */
export async function probeMoveWithReflection(rootDir, projectPath, opts = {}) {
  const abs = assertAllowedProject(rootDir, projectPath);
  const sourceFile = resolveProjectFile(abs);
  const project = readProject(path.dirname(sourceFile));
  const beforeHash = sha256File(sourceFile);
  const started = Date.now();
  let result = null;
  let thrown = null;
  try {
    result = await probeMove(rootDir, projectPath, opts);
  } catch (e) {
    thrown = e;
  }
  const afterHash = sha256File(sourceFile);
  const sourceUnchanged = beforeHash === afterHash;
  const costMs = Date.now() - started;

  if (!result) {
    const message = thrown?.message || String(thrown);
    const refl = recordWriteProbeReflection({
      rootDir,
      projectName: project.name,
      pcb: opts.pcb,
      result: { ok: false, stage: 'blocked', verdict: 'exception-before-run', summary: message },
      executed: false,
      costMs,
      sourceUnchanged,
      error: message
    });
    if (thrown) {
      thrown.reflection = refl.summary;
      thrown.reflectionLedger = refl.ledger;
    }
    throw thrown || new Error(message);
  }

  const reflected = recordWriteProbeReflection({
    rootDir,
    projectName: project.name,
    pcb: result.pcb?.name || opts.pcb,
    result,
    executed: result.stage !== 'blocked',
    costMs,
    sourceUnchanged,
    error: result.ok ? null : (sourceUnchanged ? null : '源工程 SHA256 在试移前后不一致')
  });
  return {
    ...result,
    ok: Boolean(result.ok && sourceUnchanged),
    sourceUnchanged,
    sourceSha256Before: beforeHash,
    sourceSha256After: afterHash,
    reflection: reflected.summary,
    reflectionLedger: reflected.ledger,
    reflectionAction: reflected.action,
    predictedP: reflected.predictedP
  };
}
