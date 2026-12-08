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

export function readProject(projectPath, opts = {}) {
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
  const unclassified = [];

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
        if (!c.designator && !c.name && !c.footprint && !c.partNumber) {
          if (!unclassified.some((u) => u.primitiveId === c.primitiveId && u.document === rel)) {
            unclassified.push({ ...c, sources: [rel] });
          }
          continue;
        }
        const key = c.designator
          ? c.designator.toUpperCase()
          : `${c.name}|${c.footprint}|${rel}|${c.primitiveId}`;
        if (componentMap.has(key)) {
          const first = componentMap.get(key);
          first.occurrences = (first.occurrences || 1) + 1;
          if (!first.sources) first.sources = [first.document];
          if (!first.sources.includes(rel)) first.sources.push(rel);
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
          componentMap.set(key, { ...c, occurrences: 1, sources: [rel] });
        }
      }
    }
  }

  const project = {
    name: index?.name || index?.friendlyName || path.basename(root).replace(/\.eprj3$/i, ''),
    root,
    indexPath: indexPath ? path.relative(root, indexPath).replaceAll('\\', '/') : '',
    index,
    indexError,
    documents,
    components: [...componentMap.values()],
    unclassified,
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
      unclassifiedRecords: unclassified.length,
      records: documents.reduce((n, d) => n + d.records, 0),
      warnings: warnings.length
    }
  };
  return opts.pcb ? filterProjectByPcb(project, opts.pcb) : project;
}

function filterProjectByPcb(project, selector) {
  const wanted = String(selector || '').trim().replaceAll('\\', '/').replace(/\.epcb2$/i, '');
  const pcbs = project.documents.filter((d) => d.ext === '.epcb2');
  const target = pcbs.find((d) => {
    const noExt = d.path.replace(/\.epcb2$/i, '');
    return noExt === wanted || path.basename(noExt) === wanted;
  });
  if (!target) {
    throw new Error(`未找到 PCB：${selector}；可选：${pcbs.map((d) => path.basename(d.path, '.epcb2')).join(', ') || '(无)'}`);
  }
  const components = project.components.filter((c) => (c.sources || [c.document]).includes(target.path));
  const unclassified = (project.unclassified || []).filter((c) => (c.sources || [c.document]).includes(target.path));
  const duplicates = project.duplicates.filter((d) => d.firstDocument === target.path || d.duplicateDocument === target.path);
  const pcbNo = (path.basename(target.path, '.epcb2').match(/(\d+)$/) || [])[1];
  const relatedSchematics = project.documents.filter((d) => {
    if (d.ext !== '.esch2') return false;
    return Boolean(pcbNo && new RegExp(`(^|/)Schematic${pcbNo}(/|$)`, 'i').test(d.path));
  });
  const docs = [target, ...relatedSchematics];
  return {
    ...project,
    board: path.basename(target.path, '.epcb2'),
    documents: docs,
    components,
    unclassified,
    duplicates,
    stats: {
      documents: docs.length,
      schematics: relatedSchematics.length,
      pcbs: 1,
      panels: 0,
      components: components.length,
      componentRecords: components.reduce((n, c) => n + (c.occurrences || 1), 0),
      unclassifiedRecords: unclassified.length,
      records: docs.reduce((n, d) => n + d.records, 0),
      warnings: project.stats.warnings
    }
  };
}

export function projectBrief(project) {
  return [
    `工程：${project.name}${project.board ? ` / ${project.board}` : ''}`,
    `索引：${project.indexPath || '缺失'}`,
    `文档：原理图 ${project.stats.schematics} / PCB ${project.stats.pcbs} / 面板 ${project.stats.panels}`,
    `记录：${project.stats.records} 条，元件 ${project.stats.components} 个`,
    ...(project.stats.unclassifiedRecords ? [`未归类 PCB 记录：${project.stats.unclassifiedRecords} 条（无位号/封装，不计入 BOM）`] : []),
    `解析告警：${project.stats.warnings} 条`
  ].join('\n');
}
