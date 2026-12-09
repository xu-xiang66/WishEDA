import fs from 'node:fs';
import path from 'node:path';
import { LcedaCli, resolveProjectFile, findSessionForProject } from '../lceda/cli.mjs';
import { readProject } from '../lceda/project.mjs';
import { runDrc, summarizeDrc } from '../lceda/drc.mjs';
import { export3d } from '../lceda/export3d.mjs';
import { unpack3dZip, summarizeObj, makeScene, writeSceneJson, sha256File } from './obj.mjs';
import { assertAllowedProject } from './pro-tools.mjs';

const COMPONENT_CODE = `
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
const pcb = pcbs.find((p) => String(p.name) === __PCB__ || String(p.uuid) === __PCB__);
if (!pcb) throw new Error('未找到 PCB：' + __PCB__ + '；可选：' + pcbs.map((p) => p.name).join(', '));
const tab = await eda.dmt_EditorControl.openDocument(pcb.uuid);
const ready = await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000);
if (!ready) throw new Error('PCB 文档未在 60 秒内就绪');
const comps = await eda.pcb_PrimitiveComponent.getAll();
return {
  pcb: { name: pcb.name, uuid: pcb.uuid },
  components: (comps || []).map((c) => ({
    designator: c.designator || null,
    name: c.name || null,
    layer: c.layer ?? null,
    x: c.x ?? null,
    y: c.y ?? null,
    rotation: c.rotation ?? null,
    footprint: c.footprint?.name || null,
    supplierId: c.supplierId || null,
    manufacturerId: c.manufacturerId || null,
    model3D: c.model3D?.name || null,
    model3DUuid: c.model3D?.uuid || null,
    addIntoBom: c.addIntoBom !== false,
    pads: Array.isArray(c.pads) ? c.pads.length : 0,
    nets: Array.isArray(c.pads) ? [...new Set(c.pads.map((p) => p.net).filter(Boolean))] : []
  }))
};`;

function codeFor(pcb) {
  return COMPONENT_CODE.replaceAll('__PCB__', JSON.stringify(String(pcb)));
}

async function ensureSession(cli, projectPath) {
  const match = await findSessionForProject(cli, projectPath);
  if (match?.status === 'alive') return { sessionId: match.sessionId, opened: false };
  const opened = await cli.openProject(projectPath, { headless: true, timeoutMs: 60000 });
  if (!opened.ok) throw new Error(opened.json?.error?.message || opened.stderr || '打开工程失败');
  const sessionId = opened.json?.value?.sessionId || opened.json?.session || null;
  if (!sessionId) throw new Error('未找到可用编辑器会话');
  return { sessionId, opened: true };
}

function copyViewerAssets(rootDir, outDir) {
  const index = path.join(rootDir, 'index.html');
  const vendor = path.join(rootDir, 'vendor');
  if (fs.existsSync(index)) fs.copyFileSync(index, path.join(outDir, 'index.html'));
  if (fs.existsSync(vendor)) fs.cpSync(vendor, path.join(outDir, 'vendor'), { recursive: true });
}

function pct(covered, total) {
  return total > 0 ? Math.round((covered / total) * 100) : 0;
}

export function makeFidelity(components) {
  const total = components.length;
  const model3d = components.filter((c) => c.model3D).length;
  const footprint = components.filter((c) => c.footprint).length;
  const bom = components.filter((c) => c.addIntoBom !== false).length;
  const nets = components.filter((c) => c.nets?.length).length;
  return {
    total,
    model3d,
    model3dPct: pct(model3d, total),
    footprint,
    footprintPct: pct(footprint, total),
    bom,
    bomPct: pct(bom, total),
    nets,
    netsPct: pct(nets, total),
    placement: '嘉立创EDA pcb_PrimitiveComponent 实际 x/y/rotation',
    boardFrame: '嘉立创EDA pcb_ManufactureData.get3DFile 实际板框/丝印/走线',
    appearance: '嘉立创EDA MTL 基础材质；不是照片级 PBR',
    note: '百分比是真实数据覆盖率，不是逐元件外观相似度评分；几何/封装/位置/板框来自 EDA 工程。'
  };
}

function makeFindings({ components, drc, stats, offline }) {
  const missing3d = components.filter((c) => !c.model3D);
  const missingFootprint = components.filter((c) => !c.footprint);
  const notInBom = components.filter((c) => c.addIntoBom === false);
  const noDesignator = components.filter((c) => !c.designator);
  const noNets = components.filter((c) => !c.nets?.length);
  const findings = [];
  const add = (severity, code, message, refs = []) => findings.push({ severity, code, message, refs });

  if (!components.length) add('error', 'NO_COMPONENTS', 'PCB 上没有读到任何元件。', []);
  if (drc.stage !== 'done' || drc.state !== 'passed') {
    add('error', 'DRC_NOT_PASSED', summarizeDrc(drc), [drc.pcb?.name].filter(Boolean));
  } else {
    add('info', 'DRC_PASSED', `真实 DRC passed，${drc.totalCount ?? 0} 条违规。`, [drc.pcb?.name].filter(Boolean));
  }
  if (missing3d.length) add('warn', 'MODEL3D_MISSING', `${missing3d.length}/${components.length} 个元件没有 3D 模型；渲染会缺件或退化为占位。`, missing3d.map((c) => c.designator));
  else add('info', 'MODEL3D_COVERED', `${components.length}/${components.length} 个元件都有 3D 模型。`);
  if (missingFootprint.length) add('error', 'FOOTPRINT_MISSING', `${missingFootprint.length} 个元件缺封装。`, missingFootprint.map((c) => c.designator));
  if (noDesignator.length) add('error', 'DESIGNATOR_MISSING', `${noDesignator.length} 个元件缺位号。`);
  if (notInBom.length) add('warn', 'NOT_IN_BOM', `${notInBom.length} 个元件未加入 BOM。`, notInBom.map((c) => c.designator));
  if (noNets.length) add('warn', 'NO_NET', `${noNets.length} 个元件的焊盘没有网络名，可能是未连网或测试件。`, noNets.map((c) => c.designator));
  if (offline && offline.components != null && offline.components !== components.length) {
    add('warn', 'OFFLINE_COUNT_MISMATCH', `工程文件解析到 ${offline.components} 个元件，EDA 实际读到 ${components.length} 个。`, []);
  }
  if (!stats || !(stats.vertices > 0) || !(stats.faces > 0)) {
    add('error', '3D_EMPTY', '3D 导出没有顶点/面，渲染不可用。');
  } else {
    add('info', '3D_OK', `真实 3D：${stats.vertices} 顶点 / ${stats.faces} 面 / ${stats.materials?.length || 0} 材质。`);
  }
  return findings;
}

/**
 * Agent 接管：读真实元件 + 真实 DRC + 真实 3D 导出，再给出可复核的问题清单。
 * 默认只读；不修改工程。
 */
export async function proRender(rootDir, projectPath, opts = {}) {
  const abs = assertAllowedProject(rootDir, projectPath);
  const projectDir = path.dirname(resolveProjectFile(abs));
  const pcb = String(opts.pcb || '').trim();
  const cli = new LcedaCli(opts.bin || process.env.LCEDA_BIN || 'lceda-pro');
  const outDir = path.resolve(opts.outDir || path.join(rootDir, 'real-board'));
  fs.mkdirSync(outDir, { recursive: true });
  const tools = [];
  let sessionId = null;
  let components = [];
  let drc = { ok: false, stage: 'skipped', error: { message: '未运行 DRC' } };
  let exported = null;
  let stats = null;
  let offline = null;

  try {
    const project = readProject(projectDir, pcb ? { pcb } : {});
    offline = {
      name: project.name,
      board: project.board || null,
      components: project.stats?.components ?? null,
      documents: project.stats?.documents ?? null
    };
  } catch (e) {
    offline = { error: e?.message || String(e) };
  }

  try {
    const session = await ensureSession(cli, projectDir);
    sessionId = session.sessionId;
    tools.push('session.list/openProject');
    let target = pcb;
    if (!target) {
      const pcbs = await cli.invoke(sessionId, 'return await eda.dmt_Pcb.getAllPcbsInfo();', { timeoutMs: 60000 });
      const list = pcbs.json?.value || [];
      const names = list.map((p) => p.name).filter(Boolean);
      if (names.length > 1) throw new Error(`工程内有多块 PCB，请指定 pcb：${names.join(', ')}`);
      if (!names.length) throw new Error('工程内没有 PCB 文档。');
      // 单板工程不能写死 'PCB'，否则 PCB1/PCB4 这类真实板名会找不到。
      target = names[0];
    }
    const comp = await cli.invoke(sessionId, codeFor(target), { timeoutMs: 120000 });
    if (!comp.ok || !comp.json?.value) throw new Error(comp.json?.error?.message || comp.stderr || '读取元件失败');
    components = comp.json.value.components || [];
    tools.push('pcb_PrimitiveComponent.getAll');

    drc = await runDrc(abs, { session: sessionId, pcb: pcb || undefined, timeoutMs: 180000 });
    tools.push('pcb_Drc.checkDetailed');

    const zipFile = path.join(outDir, 'board.zip');
    exported = await export3d(abs, {
      session: sessionId,
      pcb: pcb || undefined,
      zipFile,
      format: 'obj',
      timeoutMs: 300000
    });
    if (!exported.ok) throw new Error(exported.error?.message || '3D 导出失败');
    tools.push('pcb_ManufactureData.get3DFile(obj)');

    const unpacked = unpack3dZip(zipFile, outDir);
    stats = summarizeObj(unpacked.objText);
    const scene = makeScene({
      projectName: offline?.name || path.basename(abs),
      pcb: exported.pcb,
      copperLayers: exported.copperLayers,
      objFile: unpacked.objPath,
      mtlFile: unpacked.mtlPath,
      zipFile,
      evidence: {
        zipSha256: sha256File(zipFile),
        objSha256: sha256File(unpacked.objPath),
        mtlSha256: unpacked.mtlPath ? sha256File(unpacked.mtlPath) : null,
        zipBytes: fs.statSync(zipFile).size,
        objBytes: fs.statSync(unpacked.objPath).size
      },
      summary: stats,
      sessionId
    });
    writeSceneJson(path.join(outDir, 'scene.json'), scene);
    copyViewerAssets(rootDir, outDir);
  } catch (e) {
    const findings = makeFindings({ components, drc, stats, offline });
    findings.unshift({ severity: 'error', code: 'AGENT_OPERATION_FAILED', message: e?.message || String(e), refs: [] });
    return {
      ok: false,
      stage: 'error',
      projectFile: resolveProjectFile(abs),
      pcb: pcb || null,
      sessionId,
      components,
      componentCount: components.length,
      fidelity: makeFidelity(components),
      drc,
      stats,
      offline,
      tools,
      findings,
      error: { message: e?.message || String(e) }
    };
  }

  const findings = makeFindings({ components, drc, stats, offline });
  const critical = findings.some((f) => f.severity === 'error');
  return {
    ok: !critical,
    stage: 'done',
    projectFile: resolveProjectFile(abs),
    pcb: exported?.pcb || (pcb ? { name: pcb } : null),
    sessionId,
    components,
    componentCount: components.length,
    fidelity: makeFidelity(components),
    drc,
    stats,
    offline,
    tools,
    findings,
    renderUrl: '/real-board/index.html?demo=1',
    renderFile: path.join(outDir, 'index.html'),
    sceneFile: path.join(outDir, 'scene.json'),
    zipFile: path.join(outDir, 'board.zip'),
    summary: `Agent 检查：${components.length} 个元件，3D 模型 ${components.filter((c) => c.model3D).length}/${components.length}，DRC ${drc.state || drc.stage}，3D ${stats?.vertices || 0} 顶点 / ${stats?.faces || 0} 面。`
  };
}
