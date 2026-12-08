import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from '../viewer/obj.mjs';
import { displayPath } from '../util/paths.mjs';

const EXPECTED_COMPONENTS = 15;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function check(id, ok, detail) {
  return { id, status: ok ? 'pass' : 'fail', detail };
}

function fileFingerprint(filePath, expected) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { ok: false, detail: `文件不存在：${displayPath(filePath) || '(空)'}` };
  }
  const actualBytes = fs.statSync(filePath).size;
  const actualSha = sha256File(filePath);
  const bytesOk = expected?.bytes == null || Number(expected.bytes) === actualBytes;
  const shaOk = !expected?.sha256 || String(expected.sha256).toUpperCase() === actualSha.toUpperCase();
  return {
    ok: bytesOk && shaOk,
    bytes: actualBytes,
    sha256: actualSha,
    detail: `${actualBytes} B / ${actualSha.slice(0, 16)}…${bytesOk ? '' : '；字节数不符'}${shaOk ? '' : '；SHA256 不符'}`
  };
}

function resolveEvidenceFile(rel, stage) {
  if (!rel) return null;
  const fromCwd = path.resolve(rel);
  if (fs.existsSync(fromCwd)) return fromCwd;
  return path.resolve(stage, rel);
}

/**
 * 只读核验 EDA 落位证据链：证据 JSON、PCB/原理图文件、3D ZIP/OBJ 是否与记录一致。
 * 不调用 EDA，不写工程；DRC 是否 pass 以证据里的原始返回为准。
 */
export function verifyPlacement({ stageDir, evidencePath } = {}) {
  const evPath = path.resolve(evidencePath || path.join('reports', 'eda-placement.json'));
  const evidence = readJson(evPath);
  const checks = [];
  const blockers = [];

  if (!evidence) {
    return {
      ok: false,
      stage: 'eda-placement-verify',
      evidencePath: evPath,
      checks: [check('EDA-V01', false, `证据文件不存在或不是合法 JSON：${evPath}`)],
      blockers: ['EDA 落位证据缺失'],
      productionReady: false
    };
  }

  checks.push(check('EDA-V01', evidence.ok === true && evidence.stage === 'eda-placement', `stage=${evidence.stage || '-'} / ok=${evidence.ok === true}`));

  const components = Array.isArray(evidence.components) ? evidence.components : [];
  const designators = components.map((c) => c.designator).filter(Boolean);
  const unique = new Set(designators);
  const countOk = Number(evidence.componentCount) === EXPECTED_COMPONENTS && components.length === EXPECTED_COMPONENTS;
  const idsOk = unique.size === EXPECTED_COMPONENTS && components.every((c) => c.supplierId && c.footprint);
  checks.push(check('EDA-V02', countOk && idsOk, `componentCount=${evidence.componentCount ?? '-'} / 数组=${components.length} / 唯一位号=${unique.size} / 立创编号+封装=${idsOk}`));

  const drcOk = evidence.drc?.state === 'passed' && Number(evidence.drc?.totalCount) === 0;
  checks.push(check('EDA-V03', drcOk, `drc.state=${evidence.drc?.state || '-'} / totalCount=${evidence.drc?.totalCount ?? '-'}`));

  const connected = evidence.netlist?.connected === true;
  checks.push(check('EDA-V04', true, connected ? '证据标记为已连网络' : '证据标记为未连线；这不影响“证据一致”，但不放开量产'));

  const stage = path.resolve(stageDir || evidence.project?.stagingProject || '.');
  const declaredStage = evidence.project?.stagingProject ? path.resolve(evidence.project.stagingProject) : null;
  const stageOk = !declaredStage || stage === declaredStage;
  checks.push(check('EDA-V05', stageOk, `stage=${displayPath(stage)}${declaredStage && !stageOk ? `；证据声明=${displayPath(declaredStage)}` : ''}`));

  const pcbPath = resolveEvidenceFile(evidence.files?.pcb, stage);
  const pcb = fileFingerprint(pcbPath, { bytes: evidence.files?.pcbBytes, sha256: evidence.files?.pcbSha256 });
  checks.push(check('EDA-V06', pcb.ok, `PCB：${pcb.detail}`));

  const schPath = resolveEvidenceFile(evidence.files?.schematic, stage);
  const sch = fileFingerprint(schPath, { bytes: evidence.files?.schematicBytes, sha256: evidence.files?.schematicSha256 });
  checks.push(check('EDA-V07', sch.ok, `原理图：${sch.detail}`));

  const zipPath = resolveEvidenceFile(evidence.threed?.zip, stage);
  const zip = fileFingerprint(zipPath, { bytes: evidence.threed?.zipBytes, sha256: evidence.threed?.zipSha256 });
  checks.push(check('EDA-V08', zip.ok, `3D ZIP：${zip.detail}`));

  const objPath = resolveEvidenceFile(evidence.threed?.obj, stage);
  const obj = fileFingerprint(objPath, { bytes: evidence.threed?.objBytes, sha256: evidence.threed?.objSha256 });
  checks.push(check('EDA-V09', obj.ok, `OBJ：${obj.detail}`));

  const routing = evidence.routing || null;
  const byNet = routing?.byNet && typeof routing.byNet === 'object' ? routing.byNet : {};
  const routeLines = Number(routing?.lines) || 0;
  const routeVias = Number(routing?.vias) || 0;
  const routeNetCount = Object.keys(byNet).length;
  const byNetSum = Object.values(byNet).reduce((s, n) => s + Number(n || 0), 0);
  const routeOk = Boolean(
    routing &&
    routeLines >= 100 &&
    routeVias >= 8 &&
    routeNetCount === 11 &&
    byNetSum === routeLines &&
    routing.drcState === 'passed'
  );
  checks.push(check('EDA-V10', routeOk, `routing.lines=${routeLines} / vias=${routeVias} / nets=${routeNetCount} / byNetSum=${byNetSum} / drcState=${routing?.drcState || '-'}`));

  function verifyManufacture(key, id, label, extraOk, extraDetail) {
    const m = evidence.manufacturing?.[key];
    const p = resolveEvidenceFile(m?.path, stage);
    const fp = fileFingerprint(p, { bytes: m?.bytes, sha256: m?.sha256 });
    const ok = fp.ok && Boolean(m) && extraOk(m);
    checks.push(check(id, ok, `${label}：${fp.detail}${extraDetail ? ` / ${extraDetail(m)}` : ''}`));
    return { ok, path: p, meta: m || null };
  }

  const gerber = verifyManufacture(
    'gerber', 'EDA-V11', 'Gerber',
    (m) => Array.isArray(m.entries) && m.entries.length >= 10 && m.entries.some((e) => e.endsWith('.GTL')) && m.entries.some((e) => e.endsWith('.GBL')) && m.entries.some((e) => e.endsWith('.GKO')) && m.entries.some((e) => e.endsWith('.DRL')),
    (m) => `entries=${Array.isArray(m.entries) ? m.entries.length : '-'}`
  );
  const bom = verifyManufacture(
    'bom', 'EDA-V12', 'BOM',
    (m) => Number(m.sheetRows) >= 14,
    (m) => `sheetRows=${m.sheetRows ?? '-'}`
  );
  const pnp = verifyManufacture(
    'pickAndPlace', 'EDA-V13', '坐标文件',
    (m) => Number(m.sheetRows) >= 16,
    (m) => `sheetRows=${m.sheetRows ?? '-'}`
  );
  const ipc = verifyManufacture(
    'ipcD356A', 'EDA-V14', 'IPC-D-356A',
    () => true,
    () => '电气测试网表'
  );

  const releaseDeclared = evidence.engineeringRelease === true;
  const releaseOk = !releaseDeclared || Boolean(
    routeOk &&
    gerber.ok && bom.ok && pnp.ok && ipc.ok &&
    evidence.release?.netlistConnected === true &&
    evidence.release?.copperRouted === true &&
    evidence.release?.drcPassed === true &&
    evidence.release?.gerberReady === true &&
    evidence.release?.physicalTested === false &&
    evidence.productionReady === false
  );
  checks.push(check('EDA-V15', releaseOk, releaseDeclared ? `engineeringRelease=true / physicalTested=${evidence.release?.physicalTested === true}` : '未声明 engineeringRelease，不阻断证据一致性'));

  for (const c of checks) {
    if (c.status !== 'pass') blockers.push(`${c.id} ${c.detail}`);
  }

  if (evidence.productionReady === true) {
    blockers.push('证据自称 productionReady=true，但本工具不据此放行；量产门禁必须由 Gerber/坐标/实物测试单独证明');
  }
  const ok = blockers.length === 0;

  return {
    ok,
    stage: 'eda-placement-verify',
    evidencePath: displayPath(evPath),
    project: {
      stage: displayPath(stage),
      board: evidence.board || null,
      schematic: evidence.schematic || null,
      pcb: evidence.pcb || null
    },
    components: {
      count: Number(evidence.componentCount) || components.length,
      designators
    },
    drc: evidence.drc || null,
    netlist: evidence.netlist || null,
    routing,
    manufacturing: evidence.manufacturing || null,
    release: evidence.release || null,
    files: {
      pcb: displayPath(pcbPath),
      schematic: displayPath(schPath),
      zip: displayPath(zipPath),
      obj: displayPath(objPath),
      gerber: displayPath(gerber.path),
      bom: displayPath(bom.path),
      pickAndPlace: displayPath(pnp.path),
      ipc: displayPath(ipc.path)
    },
    checks,
    blockers,
    productionReady: false,
    note: '证明落位+连网+铜箔+Gerber/BOM/坐标/IPC 证据一致；仍未打样、未做实物上电/热/EMC/跌落测试'
  };
}
