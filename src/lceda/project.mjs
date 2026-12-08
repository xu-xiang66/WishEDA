import fs from 'node:fs';
import path from 'node:path';

const DOC_EXT = new Set(['.esch2', '.epcb2', '.epan2']);

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

export function parseRecord(line) {
  const raw = String(line || '').trim();
  if (!raw) return null;
  const parts = [];
  for (let s of raw.split('||')) {
    s = String(s || '').trim().replace(/\|+$/, '').trim();
    if (!s.startsWith('{')) continue;
    try { parts.push(JSON.parse(s)); } catch (_e) { /* try next segment */ }
  }
  if (!parts.length) return null;
  // 真实 .eprj3 一行通常是「记录头 || 载荷」：头里有 type/id，载荷里有坐标/属性。
  const typed = parts.find((p) => p && typeof p.type === 'string');
  const merged = Object.assign({}, ...parts.filter(Boolean));
  if (typed) merged.type = typed.type;
  return merged;
}

function readRecords(file) {
  const text = fs.readFileSync(file, 'utf8');
  const records = [];
  const warnings = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const record = parseRecord(line);
    if (record) records.push(record);
    else warnings.push({ file, line: index + 1, raw: line.slice(0, 160) });
  }
  return { records, warnings };
}

function countByType(records) {
  const counts = {};
  for (const r of records) {
    const type = String(r?.type || 'UNKNOWN');
    counts[type] = (counts[type] || 0) + 1;
  }
  return counts;
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value;
  const s = value.trim();
  if (!s.startsWith('{') && !s.startsWith('[')) return value;
  try { return JSON.parse(s); } catch (_e) { return value; }
}

function componentFromRecord(r, attrs = {}) {
  const a = { ...(r.attrs || {}), ...(attrs || {}) };
  const device = parseMaybeJson(a.DeviceName);
  const name = String(
    a.Name || a.Value || device?.name || r.name || r.value || r.partName || ''
  ).trim();
  const designator = String(a.Designator || r.designator || r.designatorName || r.ref || '').trim();
  const footprint = String(
    a.Footprint || a.FootprintName || a['Supplier Footprint'] || r.footprint || r.package || ''
  ).trim();
  const manufacturer = String(a.Manufacturer || a['Manufacturer'] || r.manufacturer || r.mfr || '').trim();
  const partNumber = String(
    a['Supplier Part'] || a['Manufacturer Part'] || a.partNumber || r.partNumber || r.mpn || ''
  ).trim();
  const titleBlock = /Drawing-Symbol|Title.?Block/i.test(`${r.partId || ''} ${name} ${a['@Project Name'] || ''}`);
  return {
    designator,
    name,
    footprint,
    manufacturer,
    partNumber,
    layer: String(r.layer || a.Layer || '').trim(),
    x: r.x ?? null,
    y: r.y ?? null,
    primitiveId: String(r.id || ''),
    partId: String(r.partId || ''),
    titleBlock,
    rawType: String(r.type || '')
  };
}

export function readProject(projectPath) {
  const root = path.resolve(projectPath);
  if (!fs.existsSync(root)) throw new Error('工程目录不存在：' + root);
  if (!fs.statSync(root).isDirectory()) throw new Error('需要传入 .eprj3 文件夹工程目录：' + root);

  const indexCandidates = fs.readdirSync(root).filter((f) => f.endsWith('.eprj3'));
  const indexPath = indexCandidates.length ? path.join(root, indexCandidates[0]) : '';
  let index = null;
  let indexError = '';
  if (indexPath) {
    try { index = JSON.parse(fs.readFileSync(indexPath, 'utf8')); }
    catch (e) { indexError = e.message; }
  } else {
    indexError = '缺少工程索引文件 *.eprj3';
  }

  const docs = walk(root).filter((f) => DOC_EXT.has(path.extname(f).toLowerCase()));
  const extOrder = { '.esch2': 0, '.epcb2': 1, '.epan2': 2 };
  docs.sort((a, b) => (extOrder[path.extname(a).toLowerCase()] ?? 9) - (extOrder[path.extname(b).toLowerCase()] ?? 9) || a.localeCompare(b));
  const documents = [];
  const componentMap = new Map();
  const duplicates = [];
  const warnings = [];
  const typeCounts = {};

  for (const file of docs) {
    const { records, warnings: bad } = readRecords(file);
    warnings.push(...bad);
    const rel = path.relative(root, file).replaceAll('\\', '/');
    documents.push({
      path: rel,
      ext: path.extname(file).toLowerCase(),
      records: records.length,
      types: countByType(records)
    });
    for (const [type, count] of Object.entries(countByType(records))) {
      typeCounts[type] = (typeCounts[type] || 0) + count;
    }
    const attrsByParent = new Map();
    for (const r of records) {
      if (String(r?.type || '').toUpperCase() === 'ATTR' && r.parentId) {
        const key = String(r.parentId);
        const map = attrsByParent.get(key) || {};
        if (r.key) map[String(r.key)] = r.value;
        attrsByParent.set(key, map);
      }
    }
    for (const r of records) {
      if (String(r?.type || '').toUpperCase() === 'COMPONENT') {
        const c = { ...componentFromRecord(r, attrsByParent.get(String(r.id))), document: rel };
        if (c.titleBlock) continue;
        const key = c.designator
          ? c.designator.toUpperCase()
          : `${c.name}|${c.footprint}|${rel}|${c.primitiveId}`;
        if (componentMap.has(key)) {
          const first = componentMap.get(key);
          first.occurrences = (first.occurrences || 1) + 1;
          // 原理图与 PCB 各有一条同名元件是正常现象：合并缺失字段，不报重复。
          for (const field of ['name', 'footprint', 'manufacturer', 'partNumber', 'layer']) {
            if (!first[field] && c[field]) first[field] = c[field];
          }
          if (path.extname(first.document) === path.extname(rel)) {
            duplicates.push({
              designator: c.designator,
              key,
              firstDocument: first.document,
              duplicateDocument: rel
            });
          }
        } else {
          componentMap.set(key, { ...c, occurrences: 1 });
        }
      }
    }
  }

  return {
    name: index?.name || index?.friendlyName || path.basename(root).replace(/\.eprj3$/i, ''),
    root,
    indexPath: indexPath ? path.relative(root, indexPath).replaceAll('\\', '/') : '',
    index,
    indexError,
    documents,
    components: [...componentMap.values()],
    duplicates,
    typeCounts,
    warnings,
    stats: {
      documents: documents.length,
      schematics: documents.filter((d) => d.ext === '.esch2').length,
      pcbs: documents.filter((d) => d.ext === '.epcb2').length,
      panels: documents.filter((d) => d.ext === '.epan2').length,
      components: componentMap.size,
      componentRecords: [...componentMap.values()].reduce((n, c) => n + (c.occurrences || 1), 0),
      records: documents.reduce((n, d) => n + d.records, 0),
      warnings: warnings.length
    }
  };
}

export function projectBrief(project) {
  return [
    `工程：${project.name}`,
    `索引：${project.indexPath || '缺失'}`,
    `文档：原理图 ${project.stats.schematics} / PCB ${project.stats.pcbs} / 面板 ${project.stats.panels}`,
    `记录：${project.stats.records} 条，元件 ${project.stats.components} 个`,
    `解析告警：${project.stats.warnings} 条`
  ].join('\n');
}
