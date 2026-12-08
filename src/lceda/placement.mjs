import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from '../viewer/obj.mjs';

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
    return { ok: false, detail: `文件不存在：${filePath || '(空)'}` };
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
  checks.push(check('EDA-V05', stageOk, `stage=${stage}${declaredStage && !stageOk ? `；证据声明=${declaredStage}` : ''}`));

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

  for (const c of checks) {
    if (c.status !== 'pass') blockers.push(`${c.id} ${c.detail}`);
  }
  const ok = blockers.length === 0;

  if (evidence.productionReady === true) {
    blockers.push('证据自称 productionReady=true，但本工具不据此放行；量产门禁必须由 Gerber/坐标/实物测试单独证明');
  }

  return {
    ok,
    stage: 'eda-placement-verify',
    evidencePath: evPath,
    project: {
      stage,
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
    files: {
      pcb: pcbPath,
      schematic: schPath,
      zip: zipPath,
      obj: objPath
    },
    checks,
    blockers,
    productionReady: false,
    note: '只证明落位证据链一致；原理图未连线/PCB 无铜箔/Gerber/实物测试仍需单独完成'
  };
}
