import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { checkHandoff } from './check.mjs';
import {
  copyArtifact,
  countStlTriangles,
  ensureDir,
  fileRecord,
  readJson,
  scanTextForSecrets,
  sha256Text,
  writeCsv,
  writeJson,
  writeObjAsStl,
  writeText
} from './artifacts.mjs';
import {
  buildSubmitIntent,
  renderAssemblyManual,
  renderHtmlFromMarkdown,
  renderJlcOrder,
  renderPackageReadme,
  renderPrintSettings,
  renderSubmitGuide,
  renderTestChecklist,
  renderTopChecklist
} from './documents.mjs';
import { normalizeMm, pickColumn, readXlsxRows, rowsToObjects, splitDesignators } from './xlsx.mjs';

export const HANDOFF_VERSION = '0.7.0';
export const HANDOFF_SCHEMA = 'wisheda.handoff.v1';
export const SUBMIT_SCHEMA = 'wisheda.submit-intent.v1';

const REFERENCES = [
  { title: '嘉立创：PCB 制造信息与 Gerber/钻孔/网表要求', url: 'https://m.jlc.com/portal/server_guide_42918.html' },
  { title: '嘉立创：SMT 下单需要 BOM + 坐标文件', url: 'https://m.jlc.com/portal/server_guide_19327.html' },
  { title: '嘉立创：BOM/坐标常见问题（位号一致、坐标超板、拼板）', url: 'https://m.jlc.com/portal/q7i17103.html' },
  { title: '3MF Consortium：3D 打印格式规范', url: 'https://3mf.io/spec/' }
];

function findRepoRoot(start) {
  let cur = path.resolve(start);
  while (cur !== path.dirname(cur)) {
    const pkg = path.join(cur, 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(pkg, 'utf8'));
        if (parsed?.name === 'wisheda' || fs.existsSync(path.join(cur, 'bin', 'wisheda.mjs'))) return cur;
      } catch {
        // continue
      }
    }
    cur = path.dirname(cur);
  }
  throw new Error(`找不到 WishEDA 仓库根目录：${start}`);
}

function resolveRepoPath(repo, value) {
  if (!value) return null;
  return path.isAbsolute(value) ? path.resolve(value) : path.resolve(repo, value);
}

function rel(posixPath, base) {
  return path.relative(base, posixPath).replace(/\\/g, '/');
}

function recordAt(packageDir, absPath, role, { source = null, required = true, note = null } = {}) {
  const rec = fileRecord(absPath, role, { source, required, note });
  rec.path = rel(path.resolve(absPath), packageDir);
  return rec;
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.cache') continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(abs, out);
    else if (entry.isFile()) out.push(abs);
  }
  return out;
}

function copyTree(sourceDir, destDir) {
  fs.cpSync(path.resolve(sourceDir), path.resolve(destDir), { recursive: true, force: true });
}

function assertInside(parent, child, label) {
  const p = path.resolve(parent);
  const c = path.resolve(child);
  if (c === p || c.startsWith(p + path.sep)) return;
  throw new Error(`${label} 必须位于 ${p} 内：${c}`);
}

function normalizeBomRows(rows, evidenceComponents = []) {
  const { headers, objects } = rowsToObjects(rows);
  const cComment = pickColumn(headers, ['Comment', 'Value', 'Description', '名称', '规格']);
  const cDesignator = pickColumn(headers, ['Designator', 'RefDes', '位号']);
  const cFootprint = pickColumn(headers, ['Footprint', 'Package', '封装']);
  const cSupplier = pickColumn(headers, ['Supplier Part', 'JLCPCB Part #', 'LCSC', '立创编号', '料号']);
  const cQty = pickColumn(headers, ['Quantity', 'Qty', '数量']);
  if (!cDesignator) throw new Error('BOM 缺少 Designator/位号 列');
  const supplierByDesignator = new Map(
    (evidenceComponents || []).map((c) => [String(c.designator || '').toUpperCase(), String(c.supplierId || '')])
  );
  return objects.map((row) => {
    const designators = splitDesignators(row[cDesignator]);
    if (!designators.length) return null;
    const supplier = String(row[cSupplier] || '').trim() || supplierByDesignator.get(designators[0]) || '';
    return {
      Comment: String(row[cComment] || '').trim(),
      Designator: designators.join(','),
      Footprint: String(row[cFootprint] || '').trim(),
      'Supplier Part': supplier,
      Quantity: String(row[cQty] || designators.length).trim()
    };
  }).filter(Boolean);
}

function normalizeCplRows(rows) {
  const { headers, objects } = rowsToObjects(rows);
  const d = pickColumn(headers, ['Designator', 'RefDes', '位号']);
  const x = pickColumn(headers, ['Mid X', 'Center X', 'X']);
  const y = pickColumn(headers, ['Mid Y', 'Center Y', 'Y']);
  const r = pickColumn(headers, ['Rotation', 'Rot', '角度']);
  const l = pickColumn(headers, ['Layer', 'Side', '层']);
  if (!d || !x || !y) throw new Error('坐标文件缺少 Designator / Mid X / Mid Y 列');
  const out = [];
  for (const row of objects) {
    const designators = splitDesignators(row[d]);
    if (!designators.length) continue;
    for (const designator of designators) {
      out.push({
        Designator: designator,
        'Mid X': normalizeMm(row[x]),
        'Mid Y': normalizeMm(row[y]),
        Rotation: normalizeMm(row[r] || '0') || '0',
        Layer: String(row[l] || 'T').trim().toUpperCase()
      });
    }
  }
  return out;
}

function bomFromDesign(design) {
  const rows = [];
  for (const line of design?.bom || []) {
    const refs = Array.isArray(line.refs) ? line.refs : [];
    rows.push({
      Comment: line.name || line.id,
      Designator: refs.join(','),
      Footprint: line.package || '',
      'Supplier Part': '',
      Quantity: String(line.qty || refs.length || 1)
    });
  }
  return rows;
}

function uniqueDesignators(rows, key = 'Designator') {
  const set = new Set();
  for (const row of rows || []) for (const d of splitDesignators(row[key])) set.add(d);
  return [...set].sort();
}

function verifyEvidenceFile(repo, entry) {
  if (!entry?.path) return { ok: false, reason: '报告没有文件路径' };
  const abs = resolveRepoPath(repo, entry.path);
  if (!abs || !fs.existsSync(abs)) return { ok: false, reason: `文件不存在：${entry.path}` };
  const actual = fileRecord(abs, 'evidence').sha256;
  return {
    ok: !entry.sha256 || String(actual).toLowerCase() === String(entry.sha256).toLowerCase(),
    actual,
    expected: entry.sha256 || null,
    bytes: fs.statSync(abs).size,
    path: abs
  };
}

function buildChecks({ designOk, bomDesignators, jlc, mechanical, assemblyExists, secrets, hashOk, edaSourceCopied, isWish }) {
  const checks = [];
  const add = (id, title, status, detail) => checks.push({ id, title, status, detail });
  add('PKG-01', '设计输入可读', designOk ? 'pass' : 'fail', designOk ? '设计/BOM 输入已加载。' : '缺少 design.json 或 product-state.json。');
  add('PKG-02', '电气 BOM 位号完整', bomDesignators.length ? 'pass' : 'fail', `识别到 ${bomDesignators.length} 个位号。`);
  add('PKG-03', 'Gerber/钻孔齐套', jlc.gerberReady ? 'pass' : 'fail', jlc.gerberReady ? `Gerber 包含 ${jlc.gerberEntries.length} 个条目，含 GTL/GBL/GKO/DRL。` : '缺少 Gerber 或钻孔层，不能打样。');
  add('PKG-04', 'BOM 与坐标位号一致', jlc.handoffOk ? 'pass' : 'fail', jlc.handoffOk ? `${jlc.designatorCount} 个位号一致，LCSC 映射 ${jlc.lcscMapped}/${jlc.designatorCount}。` : (jlc.handoffFindings.map((f) => `${f.id}:${f.title}`).join('；') || 'BOM/坐标未齐套。'));
  add('PKG-05', 'DRC 证据', jlc.drcPassed ? 'pass' : (jlc.hasDrc ? 'fail' : 'not-run'), jlc.drcNote);
  add('PKG-06', '3D 打印网格可切片', mechanical.triangles > 0 ? 'pass' : 'fail', mechanical.triangles > 0 ? `${mechanical.triangles} 个三角面，STL 已生成。` : 'STL 没有三角面。');
  add('PKG-07', '装配说明书', assemblyExists ? 'pass' : 'fail', assemblyExists ? '已生成装配说明书、测试记录和打印设置。' : '缺少装配说明书。');
  add('PKG-08', '人工确认门', 'pass', 'autoSubmitted=false；只能人工上传嘉立创。');
  add('PKG-09', '包内无临时 API/密钥', secrets.length ? 'fail' : 'pass', secrets.length ? `命中：${secrets.map((s) => s.file).join(', ')}` : '未发现临时 API key/本地端点/私钥。');
  add('PKG-10', '实物上电/热/EMC/跌落', 'not-run', '未做；不阻断样机打样，阻断量产放行。');
  add('PKG-11', '拼板/工艺复核/SMT 首件', 'not-run', '未做；不阻断样机打样，阻断量产放行。');
  add('PKG-12', '交付文件哈希', hashOk ? 'pass' : 'fail', hashOk ? 'manifest 内必需文件哈希与磁盘一致。' : '存在缺失或哈希不一致的文件。');
  add('PKG-13', 'EDA 源工程快照', edaSourceCopied ? 'pass' : (isWish ? 'not-run' : 'warn'), edaSourceCopied ? '已复制 staging 源工程快照。' : (isWish ? '许愿计划尚未生成 EDA 工程。' : '源工程快照未复制；生产文件仍在。'));
  return checks;
}

export function verifyHandoffPackage({ packageDir }) {
  const root = path.resolve(packageDir);
  const manifestPath = path.join(root, 'manifest.json');
  const checks = [];
  const add = (id, title, status, detail) => checks.push({ id, title, status, detail });
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, packageDir: root, checks: [{ id: 'VERIFY-01', title: 'manifest 存在', status: 'fail', detail: manifestPath }], blockers: ['manifest.json 不存在'] };
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    return { ok: false, packageDir: root, checks: [{ id: 'VERIFY-01', title: 'manifest 可解析', status: 'fail', detail: e?.message || String(e) }], blockers: ['manifest.json 无法解析'] };
  }
  add('VERIFY-01', 'manifest schema', manifest.schema === HANDOFF_SCHEMA ? 'pass' : 'fail', manifest.schema || '缺失');
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  const missing = [];
  const hashBad = [];
  for (const f of files.filter((x) => x.required !== false)) {
    const abs = path.resolve(root, f.path);
    if (!abs.startsWith(root + path.sep)) {
      missing.push(`${f.path}（越界）`);
      continue;
    }
    if (!fs.existsSync(abs)) {
      missing.push(f.path);
      continue;
    }
    const actual = fileRecord(abs, f.role).sha256;
    if (String(actual).toLowerCase() !== String(f.sha256 || '').toLowerCase()) hashBad.push(f.path);
  }
  add('VERIFY-02', '必需文件存在', missing.length ? 'fail' : 'pass', missing.length ? `缺失：${missing.join(', ')}` : `${files.length} 个记录文件存在。`);
  add('VERIFY-03', '文件哈希一致', hashBad.length ? 'fail' : 'pass', hashBad.length ? `不一致：${hashBad.join(', ')}` : '全部一致。');
  const secrets = scanTextForSecrets(root);
  add('VERIFY-04', '无临时 API/密钥', secrets.length ? 'fail' : 'pass', secrets.length ? secrets.map((s) => s.file).join(', ') : '未发现。');
  add('VERIFY-05', '人工提交门', manifest.submission?.autoSubmitted === false ? 'pass' : 'fail', 'autoSubmitted 必须为 false。');
  const blockers = [];
  if (missing.length) blockers.push(`缺少文件：${missing.join(', ')}`);
  if (hashBad.length) blockers.push(`哈希不一致：${hashBad.join(', ')}`);
  if (secrets.length) blockers.push('包内命中临时 API/密钥模式');
  if (manifest.submission?.autoSubmitted !== false) blockers.push('submission.autoSubmitted 不是 false');
  const integrityOk = blockers.length === 0;
  const ok = integrityOk && manifest.status === 'ready-for-prototype-order';
  return { ok, integrityOk, packageDir: root, manifest, checks, blockers };
}

function productDesignBundle({ repo, productDir, evidence, packageDir, records, includeEdaSource }) {  const designDir = ensureDir(path.join(packageDir, 'design'));
  const statePath = path.join(productDir, 'product-state.json');
  const stateCopy = copyArtifact(statePath, designDir, 'product-state.json', 'design', { source: rel(statePath, repo) });
  records.push({ ...stateCopy, path: rel(stateCopy.absPath, packageDir) });

  const safeEvidence = JSON.parse(JSON.stringify(evidence));
  if (safeEvidence?.project?.sourceProject) safeEvidence.project.sourceProject = '[已隐去本机路径]';
  const evidencePath = path.join(designDir, 'eda-placement.json');
  writeJson(evidencePath, safeEvidence);
  records.push(recordAt(packageDir, evidencePath, 'design', { source: 'reports/eda-placement.json（已隐去本机路径）' }));

  const productionMd = path.join(productDir, 'manufacturing', '05-EDA生产资料.md');
  if (fs.existsSync(productionMd)) {
    const c = copyArtifact(productionMd, designDir, 'EDA生产资料.md', 'design', { source: rel(productionMd, repo) });
    records.push({ ...c, path: rel(c.absPath, packageDir) });
  }

  let edaSourceCopied = false;
  const stagingRel = evidence?.project?.stagingProject;
  if (includeEdaSource && stagingRel) {
    const source = resolveRepoPath(repo, stagingRel);
    if (source && fs.existsSync(source)) {
      const dest = path.join(designDir, 'eda-project');
      copyTree(source, dest);
      for (const abs of walkFiles(dest)) {
        records.push(recordAt(packageDir, abs, 'eda-source', { source: rel(abs, repo) }));
      }
      edaSourceCopied = true;
    }
  }

  writeText(path.join(designDir, 'README.md'), `# 设计源说明

- \`product-state.json\`：产品选型、BOM、网表、检查与固件引用的快照。
- \`eda-placement.json\`：真实 EDA 落位/DRC/生产资料证据；本机绝对路径已隐去。
- \`EDA生产资料.md\`：Gerber/BOM/坐标/IPC 的来源与哈希说明。
- \`eda-project/\`：staging 源工程快照；${edaSourceCopied ? '含索引、原理图、PCB 与面板文件。' : '本次未复制。'}

> 给嘉立创生产时，请上传 \`jlc/\`，不要上传本目录的源工程；源工程用于追溯和二次修改。
`);
  records.push(recordAt(packageDir, path.join(designDir, 'README.md'), 'design'));
  return { edaSourceCopied };
}

function wishDesignBundle({ sessionDir, design, packageDir, records }) {
  const designDir = ensureDir(path.join(packageDir, 'design'));
  const planDir = sessionDir ? path.join(path.resolve(sessionDir), 'plan') : null;
  const candidates = planDir ? [
    ['design.json', 'design.json'],
    ['design.md', 'design.md'],
    ['bom.csv', 'bom.csv'],
    ['checklist.md', 'checklist.md']
  ] : [];
  for (const [sourceName, destName] of candidates) {
    const source = path.join(planDir, sourceName);
    if (!fs.existsSync(source)) continue;
    const c = copyArtifact(source, designDir, destName, 'design', { source: `session/plan/${sourceName}` });
    records.push({ ...c, path: rel(c.absPath, packageDir) });
  }
  writeText(path.join(designDir, 'README.md'), `# 许愿设计说明

- \`design.json\`：目标、分类、选件、BOM、网表草案和 EDA 计划。
- \`design.md\` / \`bom.csv\` / \`checklist.md\`：人读版本。
- 本目录没有 Gerber/坐标/DRC；因此 \`jlc/\` 不能提交打样。
- 先完成原理图/PCB/DRC/导出，再重新生成制造交付包。
`);
  records.push(recordAt(packageDir, path.join(designDir, 'README.md'), 'design'));
  return { edaSourceCopied: false };
}

function productMechanicalBundle({ repo, productDir, packageDir, records }) {
  const mechDir = ensureDir(path.join(packageDir, 'mechanical'));
  const objPath = path.join(productDir, 'enclosure.obj');
  const mtlPath = path.join(productDir, 'enclosure.mtl');
  const planPath = path.join(productDir, 'model-plan.json');
  if (!fs.existsSync(objPath)) throw new Error(`缺少外壳 OBJ：${objPath}`);
  const objCopy = copyArtifact(objPath, mechDir, 'enclosure.obj', 'mechanical', { source: rel(objPath, repo) });
  records.push({ ...objCopy, path: rel(objCopy.absPath, packageDir) });
  if (fs.existsSync(mtlPath)) {
    const mtlCopy = copyArtifact(mtlPath, mechDir, 'enclosure.mtl', 'mechanical', { source: rel(mtlPath, repo) });
    records.push({ ...mtlCopy, path: rel(mtlCopy.absPath, packageDir) });
  }
  if (fs.existsSync(planPath)) {
    const planCopy = copyArtifact(planPath, mechDir, 'model-plan.json', 'mechanical', { source: rel(planPath, repo) });
    records.push({ ...planCopy, path: rel(planCopy.absPath, packageDir) });
  }
  const stl = writeObjAsStl(objPath, path.join(mechDir, 'enclosure.stl'), 'wisheda-product-v1-enclosure');
  records.push(recordAt(packageDir, stl.stlPath, 'mechanical', { source: rel(objPath, repo) + ' -> STL' }));
  const modelPlan = fs.existsSync(planPath) ? readJson(planPath) : null;
  const stats = modelPlan?.stats || { triangles: stl.triangles, bounds: stl.bounds };
  return {
    status: 'validated-3d-export',
    provisional: false,
    stl: 'enclosure.stl',
    obj: 'enclosure.obj',
    mtl: fs.existsSync(path.join(mechDir, 'enclosure.mtl')) ? 'enclosure.mtl' : null,
    plan: fs.existsSync(path.join(mechDir, 'model-plan.json')) ? 'model-plan.json' : null,
    triangles: stl.triangles,
    bounds: stats.bounds || stl.bounds,
    stats,
    board: modelPlan?.plan?.board || null,
    note: '真实 EDA 3D 导出的外壳，已转换为 STL；未做实物装配/公差验证。',
    warnings: ['未做实物装配/公差验证。', '正式打样前用最终 PCB 板框复核 USB-C/按键/传感器开窗。']
  };
}

function wishMechanicalBundle({ design, packageDir, records }) {
  const mechDir = ensureDir(path.join(packageDir, 'mechanical'));
  // 延迟 import，避免 wish 包在不需要 3D 时加载 manifold。
  return import('./artifacts.mjs').then(async ({ buildProvisionalEnclosure }) => {
    const built = await buildProvisionalEnclosure({ bom: design?.bom || [], outDir: mechDir, name: 'enclosure-provisional' });
    records.push(recordAt(packageDir, built.stlPath, 'mechanical', { source: '许愿计划选件包络（试装）' }));
    records.push(recordAt(packageDir, built.objPath, 'mechanical', { source: '许愿计划选件包络（试装）' }));
    records.push(recordAt(packageDir, built.mtlPath, 'mechanical', { source: '许愿计划选件包络（试装）' }));
    records.push(recordAt(packageDir, built.planPath, 'mechanical', { source: '试装外壳参数' }));
    return {
      status: 'provisional-plan-envelope',
      provisional: true,
      stl: path.basename(built.stlPath),
      obj: path.basename(built.objPath),
      mtl: path.basename(built.mtlPath),
      plan: path.basename(built.planPath),
      triangles: built.stats.triangles,
      bounds: built.stats.bounds,
      stats: built.stats,
      board: built.board,
      note: '由选件包络推算的试装外壳，不是最终 PCB 板框；只能用于手感/装配演练。',
      warnings: built.warnings
    };
  });
}

function writeJlcFiles({ repo, productDir, evidence, packageDir, records, design }) {
  const jlcDir = ensureDir(path.join(packageDir, 'jlc'));
  const out = {
    gerber: null, bom: null, cpl: null, ipc: null,
    bomRows: [], cplRows: [], designatorCount: 0, lcscMapped: 0,
    gerberReady: false, hasDrc: false, drcPassed: false, handoffOk: false,
    gerberEntries: [], handoffFindings: [], boardSizeMm: null, layers: null, thicknessMm: null,
    sourceNote: '尚未生成 EDA 生产资料。', drcNote: '未运行 DRC。'
  };
  if (!evidence) {
    out.bomRows = design ? bomFromDesign(design) : [];
    out.designatorCount = uniqueDesignators(out.bomRows).length;
    out.lcscMapped = 0;
    writeText(path.join(jlcDir, 'JLC-ORDER.md'), renderJlcOrder({
      version: HANDOFF_VERSION,
      jlc: out,
      product: { name: design?.spec?.goal || '许愿设计' }
    }));
    records.push(recordAt(packageDir, path.join(jlcDir, 'JLC-ORDER.md'), 'jlc'));
    return out;
  }
  const mf = evidence.manufacturing || {};
  const gerberCheck = verifyEvidenceFile(repo, mf.gerber);
  const bomCheck = verifyEvidenceFile(repo, mf.bom);
  const cplCheck = verifyEvidenceFile(repo, mf.pickAndPlace);
  const ipcCheck = verifyEvidenceFile(repo, mf.ipcD356A);
  const hashOk = gerberCheck.ok && bomCheck.ok && cplCheck.ok && ipcCheck.ok;
  out.sourceNote = hashOk
    ? '嘉立创 EDA 真实导出；Gerber/BOM/坐标/IPC 的 SHA256 与 reports/eda-placement.json 一致。'
    : '嘉立创 EDA 导出文件与 reports/eda-placement.json 的哈希/存在性不一致，先修复再打样。';

  if (mf.gerber?.path && fs.existsSync(resolveRepoPath(repo, mf.gerber.path))) {
    const c = copyArtifact(resolveRepoPath(repo, mf.gerber.path), jlcDir, 'Gerber.zip', 'gerber', { source: mf.gerber.path });
    records.push({ ...c, path: rel(c.absPath, packageDir) });
    out.gerber = 'Gerber.zip';
    out.gerberEntries = mf.gerber.entries || [];
    out.gerberReady = ['GTL', 'GBL', 'GKO', 'DRL'].every((ext) => out.gerberEntries.some((n) => String(n).toUpperCase().includes(ext)));
  }
  if (mf.bom?.path && fs.existsSync(resolveRepoPath(repo, mf.bom.path))) {
    const c = copyArtifact(resolveRepoPath(repo, mf.bom.path), jlcDir, 'BOM.xlsx', 'bom', { source: mf.bom.path });
    records.push({ ...c, path: rel(c.absPath, packageDir) });
    out.bom = 'BOM.xlsx';
    out.bomRows = normalizeBomRows(readXlsxRows(c.absPath), evidence.components || []);
  }
  if (mf.pickAndPlace?.path && fs.existsSync(resolveRepoPath(repo, mf.pickAndPlace.path))) {
    const c = copyArtifact(resolveRepoPath(repo, mf.pickAndPlace.path), jlcDir, 'CPL.xlsx', 'cpl', { source: mf.pickAndPlace.path });
    records.push({ ...c, path: rel(c.absPath, packageDir) });
    out.cpl = 'CPL.xlsx';
    out.cplRows = normalizeCplRows(readXlsxRows(c.absPath));
  }
  if (mf.ipcD356A?.path && fs.existsSync(resolveRepoPath(repo, mf.ipcD356A.path))) {
    const c = copyArtifact(resolveRepoPath(repo, mf.ipcD356A.path), jlcDir, 'IPC-D-356A.ipc', 'ipc', { source: mf.ipcD356A.path });
    records.push({ ...c, path: rel(c.absPath, packageDir) });
    out.ipc = 'IPC-D-356A.ipc';
  }

  const bomDs = uniqueDesignators(out.bomRows);
  const cplDs = uniqueDesignators(out.cplRows);
  out.designatorCount = bomDs.length;
  out.lcscMapped = out.bomRows.reduce((n, row) => n + splitDesignators(row.Designator).filter((d) => /^C\d+$/i.test(row['Supplier Part'] || '')).length, 0);
  out.boardSizeMm = evidence.boardSizeMm || null;
  out.layers = evidence.routing?.layers?.length || null;
  out.thicknessMm = 1.6;
  out.hasDrc = !!evidence.drc;
  out.drcPassed = evidence.drc?.state === 'passed' && Number(evidence.drc?.totalCount || 0) === 0;
  out.drcNote = evidence.drc
    ? `DRC ${evidence.drc.state}，违规 ${evidence.drc.totalCount}，检查时间 ${evidence.drc.checkedAt}。`
    : '未运行 DRC。';
  const handoff = checkHandoff({ root: jlcDir, components: evidence.components || [] }, { dir: jlcDir });
  out.handoffOk = handoff.ok && bomDs.length > 0 && cplDs.length > 0 && bomDs.every((d) => cplDs.includes(d)) && cplDs.every((d) => bomDs.includes(d));
  out.handoffFindings = handoff.findings;
  if (bomDs.length && cplDs.length) {
    const missing = bomDs.filter((d) => !cplDs.includes(d));
    const extra = cplDs.filter((d) => !bomDs.includes(d));
    if (missing.length || extra.length) {
      out.handoffFindings = [...out.handoffFindings, { id: 'PKG-04', severity: 'blocker', title: 'BOM/坐标位号不一致', detail: `BOM 缺坐标：${missing.join(',') || '无'}；坐标多出：${extra.join(',') || '无'}`, evidence: 'BOM-JLC.csv / CPL-JLC.csv', suggestion: '重新导出同一版 BOM 与坐标文件。' }];
      out.handoffOk = false;
    }
  }
  writeCsv(path.join(jlcDir, 'BOM-JLC.csv'), [
    ['Comment', 'Designator', 'Footprint', 'JLCPCB Part #', 'Quantity'],
    ...out.bomRows.map((r) => [r.Comment, r.Designator, r.Footprint, r['Supplier Part'], r.Quantity])
  ]);
  writeCsv(path.join(jlcDir, 'CPL-JLC.csv'), [
    ['Designator', 'Mid X', 'Mid Y', 'Rotation', 'Layer'],
    ...out.cplRows.map((r) => [r.Designator, r['Mid X'], r['Mid Y'], r.Rotation, r.Layer])
  ]);
  records.push(recordAt(packageDir, path.join(jlcDir, 'BOM-JLC.csv'), 'bom-csv', { source: '由 BOM.xlsx 生成' }));
  records.push(recordAt(packageDir, path.join(jlcDir, 'CPL-JLC.csv'), 'cpl-csv', { source: '由 CPL.xlsx 生成' }));
  writeText(path.join(jlcDir, 'JLC-ORDER.md'), renderJlcOrder({
    version: HANDOFF_VERSION,
    jlc: out,
    product: { name: evidence.project?.name || 'WishEDA Product' }
  }));
  records.push(recordAt(packageDir, path.join(jlcDir, 'JLC-ORDER.md'), 'jlc'));
  return out;
}

function writeAssemblyFiles({ repo, productDir, packageDir, records, product, bomRows, firmwareSource }) {
  const asmDir = ensureDir(path.join(packageDir, 'assembly'));
  const fwDir = path.join(asmDir, 'firmware');
  let firmwareFiles = [];
  if (firmwareSource && fs.existsSync(firmwareSource)) {
    copyTree(firmwareSource, fwDir);
    firmwareFiles = walkFiles(fwDir).map((f) => rel(f, fwDir));
    for (const abs of walkFiles(fwDir)) records.push(recordAt(packageDir, abs, 'firmware', { source: rel(abs, repo) }));
  }
  return { asmDir, firmwareFiles };
}

export async function buildHandoffPackage({
  source = 'product',
  productDir = 'viewer',
  sessionDir = '',
  outDir = 'handoff',
  design = null,
  edaEvidencePath = null,
  confirmSubmit = false,
  includeEdaSource = true
} = {}) {
  const startedAt = new Date().toISOString();
  const productRoot = path.resolve(productDir);
  const repo = findRepoRoot(productRoot);
  const absOut = path.resolve(outDir);
  if (fs.existsSync(absOut) && fs.readdirSync(absOut).length) {
    // 允许覆盖本工具自己的包；拒绝明显的源码目录。
    if (fs.existsSync(path.join(absOut, 'package.json')) || fs.existsSync(path.join(absOut, 'src'))) {
      throw new Error(`拒绝写入源码目录：${absOut}`);
    }
  }
  ensureDir(absOut);
  const records = [];
  let evidence = null;
  let productState = null;
  let productName = '许愿设计';
  let goal = '';
  let boardName = null;
  let schematic = null;
  let pcb = null;
  let bomRows = [];

  if (source === 'product') {
    productState = readJson(path.join(productRoot, 'product-state.json'));
    const evidencePath = edaEvidencePath
      ? path.resolve(edaEvidencePath)
      : path.resolve(repo, 'reports', 'eda-placement.json');
    evidence = fs.existsSync(evidencePath) ? readJson(evidencePath) : null;
    productName = productState.productName || evidence?.project?.name || 'WishEDA Product';
    goal = productState.productName || productName;
    boardName = evidence?.board || null;
    schematic = evidence?.schematic || null;
    pcb = evidence?.pcb || null;
    bomRows = evidence ? normalizeBomRows(readXlsxRows(resolveRepoPath(repo, evidence.manufacturing.bom.path)), evidence.components || []) : (productState.bom || []).map((line) => ({
      Comment: line.name,
      Designator: (line.refs || []).join(','),
      Footprint: line.package,
      'Supplier Part': '',
      Quantity: String(line.qty || 1)
    }));
  } else if (source === 'wish-plan') {
    if (!design) throw new Error('wish-plan 需要 design 对象');
    productName = design?.spec?.goal || '许愿设计';
    goal = productName;
    bomRows = bomFromDesign(design);
  } else {
    throw new Error(`未知 source：${source}`);
  }

  const designOk = !!(design || productState);
  const designBundle = source === 'product'
    ? productDesignBundle({ repo, productDir: productRoot, evidence, packageDir: absOut, records, includeEdaSource })
    : wishDesignBundle({ sessionDir, design, packageDir: absOut, records });
  const bomDesignators = uniqueDesignators(bomRows);
  const jlc = writeJlcFiles({ repo, productDir: productRoot, evidence, packageDir: absOut, records, design });
  const mechanical = source === 'product'
    ? productMechanicalBundle({ repo, productDir: productRoot, packageDir: absOut, records })
    : await wishMechanicalBundle({ design, packageDir: absOut, records });

  const { asmDir, firmwareFiles } = writeAssemblyFiles({
    repo,
    productDir: productRoot,
    packageDir: absOut,
    records,
    product: productName,
    bomRows,
    firmwareSource: source === 'product' ? path.join(productRoot, 'firmware') : null
  });

  const model = {
    schema: HANDOFF_SCHEMA,
    version: HANDOFF_VERSION,
    generatedAt: startedAt,
    packageId: null,
    packageName: `${productName} 制造交付包`,
    product: {
      name: productName,
      goal,
      mode: source,
      boardName,
      schematic,
      pcb,
      boardSizeMm: jlc.boardSizeMm,
      copperLayers: jlc.layers
    },
    status: 'blocked',
    productionReady: false,
    prototypeOrderReady: false,
    physicalNote: '未做实物上电、热、EMC、跌落测试；这是样机打样包，不是量产放行。',
    source: {
      kind: source,
      productDir: rel(productRoot, repo) || '.',
      sessionDir: sessionDir ? path.resolve(sessionDir) : null,
      edaEvidence: evidence ? 'reports/eda-placement.json' : null
    },
    design: {
      designOk,
      bomLines: bomRows.length,
      componentCount: bomDesignators.length,
      edaSourceCopied: !!designBundle?.edaSourceCopied
    },
    mechanical,
    jlc,
    assembly: {
      scope: source === 'product' ? `${productName} 样机（ESP32-C3 + SHT30 + 3D 打印外壳）` : `${productName} 许愿设计草案（尚未出 PCB）`,
      manual: 'assembly-manual.md',
      testChecklist: 'test-checklist.md',
      firmwareIncluded: firmwareFiles.length > 0,
      firmwareFiles: firmwareFiles.filter((f) => !f.startsWith('sim/')),
      stepsCount: 9
    },
    checks: [],
    blockers: [],
    productionBlockers: [],
    warnings: [],
    files: records,
    submission: {
      autoSubmitted: false,
      manualUploadRequired: true,
      confirmedByUser: false,
      confirmedAt: null,
      error: null
    },
    references: REFERENCES
  };

  if (source === 'product') {
    model.design.edaSourceCopied = fs.existsSync(path.join(absOut, 'design', 'eda-project'));
  }

  // 生成机械打印设置 + 装配说明书 + 测试表
  writeText(path.join(absOut, 'mechanical', 'print-settings.md'), renderPrintSettings(model));
  records.push(recordAt(absOut, path.join(absOut, 'mechanical', 'print-settings.md'), 'mechanical'));
  writeText(path.join(asmDir, 'assembly-manual.md'), renderAssemblyManual(model));
  writeText(path.join(asmDir, 'assembly-manual.html'), renderHtmlFromMarkdown(renderAssemblyManual(model), `${productName} 组装说明书`));
  writeText(path.join(asmDir, 'test-checklist.md'), renderTestChecklist(model));
  records.push(recordAt(absOut, path.join(asmDir, 'assembly-manual.md'), 'assembly'));
  records.push(recordAt(absOut, path.join(asmDir, 'assembly-manual.html'), 'assembly'));
  records.push(recordAt(absOut, path.join(asmDir, 'test-checklist.md'), 'assembly'));

  // 先扫描一次，后续 manifest 前再扫一次（README/提交说明也可能带入模式）
  let secrets = scanTextForSecrets(absOut);

  const required = records.filter((r) => r.required !== false);
  const hashBad = required.filter((r) => {
    const abs = path.resolve(absOut, r.path);
    return !fs.existsSync(abs) || fileRecord(abs, r.role).sha256 !== r.sha256;
  });
  const hashOk = hashBad.length === 0 && records.length > 0;
  const assemblyExists = fs.existsSync(path.join(asmDir, 'assembly-manual.md')) && fs.existsSync(path.join(asmDir, 'test-checklist.md'));

  model.checks = buildChecks({
    designOk,
    bomDesignators,
    jlc,
    mechanical,
    assemblyExists,
    secrets,
    hashOk,
    edaSourceCopied: model.design.edaSourceCopied,
    isWish: source === 'wish-plan'
  });

  const criticalIds = ['PKG-01', 'PKG-02', 'PKG-03', 'PKG-04', 'PKG-05', 'PKG-06', 'PKG-07', 'PKG-08', 'PKG-09', 'PKG-12'];
  const failed = model.checks.filter((c) => criticalIds.includes(c.id) && c.status === 'fail');
  for (const c of failed) model.blockers.push(`${c.id} ${c.title}：${c.detail}`);
  if (source === 'wish-plan') {
    model.blockers.push('未生成原理图/PCB/Gerber/坐标/DRC；当前只能做试装外壳和装配草案，不能交嘉立创生产。');
    model.blockers.push('机械模型是选件包络试装件，不是最终 PCB 板框。');
    model.warnings.push('许愿计划阶段没有真实 EDA 证据；先完成原理图/PCB/DRC/导出，再生成可打样包。');
  }
  if (mechanical.provisional) model.warnings.push('3D 模型为 provisional，仅用于试装；正式打印前必须用最终板框重算。');
  model.warnings.push('未做实物上电、热、EMC、跌落测试；不得写成量产放行。');
  model.productionBlockers.push(
    '未下单打样/未做拼板与嘉立创工艺复核',
    '未做实物上电、热、EMC、跌落测试',
    '未做 SMT 首件/AOI/ICT/老化',
    '3D 外壳未做实物装配/公差验证'
  );
  model.prototypeOrderReady = model.blockers.length === 0;
  model.status = model.prototypeOrderReady ? 'ready-for-prototype-order' : 'blocked';
  if (source === 'product' && model.prototypeOrderReady) {
    model.status = 'ready-for-prototype-order';
  }

  // 最终扫描一次并更新 PKG-09
  secrets = scanTextForSecrets(absOut);
  const pkg09 = model.checks.find((c) => c.id === 'PKG-09');
  if (pkg09) {
    pkg09.status = secrets.length ? 'fail' : 'pass';
    pkg09.detail = secrets.length ? `命中：${secrets.map((s) => s.file).join(', ')}` : '未发现临时 API key/本地端点/私钥。';
  }
  if (secrets.length) {
    model.blockers.push(`PKG-09 包内命中临时 API/密钥模式：${secrets.map((s) => s.file).join(', ')}`);
    model.prototypeOrderReady = false;
    model.status = 'blocked';
  }

  model.packageId = 'pkg-' + sha256Text(JSON.stringify({
    version: model.version,
    product: model.product,
    jlc: { gerber: jlc.gerber, bom: jlc.bom, cpl: jlc.cpl, ipc: jlc.ipc },
    generatedAt: model.generatedAt
  })).slice(0, 16);

  // README / CHECKLIST / 提交说明
  writeText(path.join(absOut, 'README.md'), renderPackageReadme(model));
  writeText(path.join(absOut, 'CHECKLIST.md'), renderTopChecklist(model));
  writeText(path.join(absOut, 'submit', 'JLC-UPLOAD.md'), renderSubmitGuide(model));
  records.push(recordAt(absOut, path.join(absOut, 'README.md'), 'readme'));
  records.push(recordAt(absOut, path.join(absOut, 'CHECKLIST.md'), 'checklist'));
  records.push(recordAt(absOut, path.join(absOut, 'submit', 'JLC-UPLOAD.md'), 'submit-guide'));

  model.files = records;
  let intent = buildSubmitIntent(model, { confirmed: false });
  writeJson(path.join(absOut, 'submit', 'SUBMIT-INTENT.json'), intent);
  records.push(recordAt(absOut, path.join(absOut, 'submit', 'SUBMIT-INTENT.json'), 'submit-intent'));

  if (confirmSubmit) {
    if (!model.prototypeOrderReady) {
      model.submission.error = {
        code: 'PACKAGE_NOT_READY',
        message: '包未达到可提交状态，先解决 blockers。',
        blockers: model.blockers
      };
    } else {
      intent = buildSubmitIntent(model, { confirmed: true });
      writeJson(path.join(absOut, 'submit', 'SUBMIT-INTENT.json'), intent);
      const rec = records.find((r) => r.path === 'submit/SUBMIT-INTENT.json');
      if (rec) {
        const abs = path.join(absOut, rec.path);
        rec.sha256 = fileRecord(abs, rec.role).sha256;
        rec.bytes = fs.statSync(abs).size;
      }
      model.submission.confirmedByUser = true;
      model.submission.confirmedAt = intent.confirmedAt;
    }
  }

  // README/CHECKLIST 已生成；最终 manifest 记录当前文件集合
  const finalRequired = records.filter((r) => r.required !== false);
  const finalHashBad = finalRequired.filter((r) => {
    const abs = path.resolve(absOut, r.path);
    return !fs.existsSync(abs) || fileRecord(abs, r.role).sha256 !== r.sha256;
  });
  const finalHashOk = finalHashBad.length === 0;
  const pkg12 = model.checks.find((c) => c.id === 'PKG-12');
  if (pkg12) {
    pkg12.status = finalHashOk ? 'pass' : 'fail';
    pkg12.detail = finalHashOk ? 'manifest 内必需文件哈希与磁盘一致。' : `缺失/不一致：${finalHashBad.map((r) => r.path).join(', ')}`;
  }
  if (!finalHashOk) {
    model.blockers.push(`PKG-12 交付文件缺失或哈希不一致：${finalHashBad.map((r) => r.path).join(', ')}`);
    model.prototypeOrderReady = false;
    model.status = 'blocked';
  }

  const manifest = {
    ...model,
    files: records,
    submission: {
      ...model.submission,
      autoSubmitted: false,
      manualUploadRequired: true
    },
    checks: model.checks,
    blockers: model.blockers,
    productionBlockers: model.productionBlockers,
    status: model.status,
    prototypeOrderReady: model.prototypeOrderReady,
    productionReady: false
  };
  writeJson(path.join(absOut, 'manifest.json'), manifest);
  const verification = {
    schema: 'wisheda.handoff-verification.v1',
    verifiedAt: new Date().toISOString(),
    packageId: manifest.packageId,
    status: manifest.status,
    ok: manifest.prototypeOrderReady && manifest.checks.every((c) => c.status !== 'fail'),
    checks: manifest.checks,
    blockers: manifest.blockers
  };
  writeJson(path.join(absOut, 'verification.json'), verification);

  return {
    ok: true,
    status: manifest.status,
    prototypeOrderReady: manifest.prototypeOrderReady,
    productionReady: false,
    packageDir: absOut,
    manifest,
    verification,
    error: model.submission.error
  };
}
