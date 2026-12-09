import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildEnclosure, writeEnclosure, writeStl } from '../cad/kernel.mjs';
import { defaultParams } from '../cad/plan.mjs';
import { getCatalogItem } from '../product/catalog.mjs';
import { sha256File, summarizeObj } from '../viewer/obj.mjs';

export function readJson(file) {
  return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
}

export function writeJson(file, value) {
  const abs = path.resolve(file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(value, null, 2) + '\n', 'utf8');
  return abs;
}

export function writeText(file, value) {
  const abs = path.resolve(file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, String(value ?? ''), 'utf8');
  return abs;
}

export function ensureDir(dir) {
  const abs = path.resolve(dir);
  fs.mkdirSync(abs, { recursive: true });
  return abs;
}

export function fileRecord(filePath, role, { source = null, required = true, note = null } = {}) {
  const abs = path.resolve(filePath);
  const stat = fs.statSync(abs);
  return {
    path: path.basename(abs),
    role,
    required,
    bytes: stat.size,
    sha256: sha256File(abs),
    source,
    note
  };
}

export function copyArtifact(source, destDir, destName, role, options = {}) {
  const absSource = path.resolve(source);
  const absDest = path.resolve(destDir, destName || path.basename(absSource));
  fs.mkdirSync(path.dirname(absDest), { recursive: true });
  fs.copyFileSync(absSource, absDest);
  const record = fileRecord(absDest, role, { source: options.source || path.basename(absSource), required: options.required !== false, note: options.note || null });
  Object.defineProperty(record, 'absPath', { value: absDest, enumerable: false });
  return record;
}

export function csvEscape(value) {
  const text = String(value ?? '');
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function writeCsv(filePath, rows) {
  const body = rows.map((row) => row.map(csvEscape).join(',')).join('\r\n') + '\r\n';
  return writeText(filePath, body);
}

function parseObjFaceToken(token) {
  const raw = String(token || '').split('/')[0];
  const n = Number(raw);
  if (!Number.isFinite(n) || n === 0) return null;
  return n;
}

/**
 * OBJ -> ASCII STL，支持 n-gon 扇形三角化与负索引。
 * 只做格式转换；法线按三角形重算，避免沿用 OBJ 里错误的平滑法线。
 */
export function objToStl(objText, solidName = 'wisheda-enclosure') {
  const vertices = [];
  const faces = [];
  for (const raw of String(objText || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const p = line.slice(2).trim().split(/\s+/).map(Number);
      if (p.length >= 3 && p.slice(0, 3).every(Number.isFinite)) vertices.push(p.slice(0, 3));
    } else if (line.startsWith('f ')) {
      const tokens = line.slice(2).trim().split(/\s+/).map(parseObjFaceToken).filter((n) => n != null);
      if (tokens.length >= 3) faces.push(tokens);
    }
  }
  if (!vertices.length || !faces.length) throw new Error('OBJ 没有可转换的顶点/面');
  const resolve = (n) => (n < 0 ? vertices.length + n : n - 1);
  const triangles = [];
  for (const face of faces) {
    const idx = face.map(resolve);
    if (idx.some((i) => i < 0 || i >= vertices.length)) throw new Error('OBJ 面索引越界');
    for (let i = 1; i + 1 < idx.length; i++) triangles.push([vertices[idx[0]], vertices[idx[i]], vertices[idx[i + 1]]]);
  }
  const fmt = (n) => Number(n).toFixed(6);
  const lines = [`solid ${solidName}`];
  for (const [a, b, c] of triangles) {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [
      ab[1] * ac[2] - ab[2] * ac[1],
      ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0]
    ];
    const len = Math.hypot(...n) || 1;
    lines.push(`  facet normal ${fmt(n[0] / len)} ${fmt(n[1] / len)} ${fmt(n[2] / len)}`);
    lines.push('    outer loop');
    for (const p of [a, b, c]) lines.push(`      vertex ${fmt(p[0])} ${fmt(p[1])} ${fmt(p[2])}`);
    lines.push('    endloop');
    lines.push('  endfacet');
  }
  lines.push(`endsolid ${solidName}`);
  return { stl: lines.join('\n') + '\n', triangles: triangles.length, bounds: summarizeObj(objText).bounds };
}

export function writeObjAsStl(objPath, outPath, solidName = 'wisheda-enclosure') {
  const { stl, triangles, bounds } = objToStl(fs.readFileSync(path.resolve(objPath), 'utf8'), solidName);
  writeText(outPath, stl);
  return { stlPath: path.resolve(outPath), triangles, bounds, bytes: fs.statSync(path.resolve(outPath)).size };
}

export function countStlTriangles(stlPath) {
  const text = fs.readFileSync(path.resolve(stlPath), 'utf8');
  return (text.match(/^\s*facet\s+normal\s+/gm) || []).length;
}

export function computeBoardFromBom(bom) {
  const min = [Infinity, Infinity];
  const max = [-Infinity, -Infinity];
  let count = 0;
  for (const line of bom || []) {
    const item = getCatalogItem(line.id);
    if (!item?.position || !item?.size) continue;
    const [x, y] = item.position;
    const [w, h] = item.size;
    min[0] = Math.min(min[0], x - w / 2);
    min[1] = Math.min(min[1], y - h / 2);
    max[0] = Math.max(max[0], x + w / 2);
    max[1] = Math.max(max[1], y + h / 2);
    count++;
  }
  if (!count) {
    min[0] = -30; min[1] = -20; max[0] = 30; max[1] = 20;
  }
  const margin = 4;
  min[0] -= margin; min[1] -= margin;
  max[0] += margin; max[1] += margin;
  const width = Math.max(50, max[0] - min[0]);
  const depth = Math.max(35, max[1] - min[1]);
  return {
    min: [min[0], min[1], 0],
    max: [min[0] + width, min[1] + depth, 1.6],
    size: [width, depth, 1.6],
    provisional: true,
    note: '由选件包络推算的试装板框，不是最终 PCB 板框；PCB 落位后必须重算。'
  };
}

/**
 * 许愿阶段没有真实 PCB 板框，只能生成“试装外壳”。
 * 明确标记 provisional，绝不当成最终结构件。
 */
export async function buildProvisionalEnclosure({ bom, outDir, name = 'enclosure-provisional' }) {
  const board = computeBoardFromBom(bom);
  const params = defaultParams(board);
  params.wall = 2.4;
  params.height = Math.max(20, board.size[2] + 18);
  params.vents = { face: 'front', count: 5, diameter: 3, z: 6 };
  params.port = { face: 'front', width: 9, height: 3.5, z: 4 };
  const plan = {
    version: 1,
    kind: 'board-enclosure',
    units: 'mm',
    name,
    createdAt: new Date().toISOString(),
    wish: '许愿阶段试装外壳（非最终板框）',
    board,
    params,
    features: [
      { type: 'shell', wall: params.wall, floor: params.floor, clearance: params.clearance, height: params.height },
      { type: 'standoff', count: params.standoff.count, holeD: params.standoff.holeD, outerD: params.standoff.outerD, height: null },
      { type: 'vent', face: params.vents.face, count: params.vents.count, diameter: params.vents.diameter, z: params.vents.z },
      { type: 'port', face: params.port.face, width: params.port.width, height: params.port.height, z: params.port.z }
    ],
    warnings: [
      'provisional：由选件包络推算，不是最终 PCB 板框。',
      '正式打印前必须用 EDA 最终板框重新生成并复核 USB/传感器/按键开窗。'
    ]
  };
  const built = await buildEnclosure(plan);
  if (!built?.stats || built.stats.triangles <= 0 || built.stats.volumeMm3 <= 0) {
    throw new Error('试装外壳几何为空');
  }
  const files = writeEnclosure(plan, built, outDir, name);
  const stl = writeStl(built.mesh, path.join(outDir, `${name}.stl`), `wisheda-${name}`);
  writeJson(path.join(outDir, `${name}-plan.json`), {
    plan,
    stats: built.stats,
    geometry: built.params,
    files: { obj: path.basename(files.objPath), mtl: path.basename(files.mtlPath), stl: path.basename(stl.stlPath) }
  });
  return {
    objPath: files.objPath,
    mtlPath: files.mtlPath,
    stlPath: stl.stlPath,
    planPath: path.join(outDir, `${name}-plan.json`),
    stats: built.stats,
    board,
    provisional: true,
    warnings: plan.warnings
  };
}

export function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex');
}

const SECRET_PATTERNS = [
  /\bsk-[a-z0-9][a-z0-9_-]{7,}\b/i,
  /https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/v1/i,
  /(?:api[_-]?key|openai_api_key)\s*[:=]\s*["']?[A-Za-z0-9_-]{8,}/i,
  /authorization\s*:\s*bearer\s+[A-Za-z0-9._-]{12,}/i,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/
];

export function scanTextForSecrets(rootDir) {
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const stat = fs.statSync(abs);
      if (stat.size > 2 * 1024 * 1024) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!['.md', '.txt', '.json', '.csv', '.mjs', '.js', '.py', '.html', '.xml', '.eprj3', '.esch2', '.epcb2', '.ipc', '.gbr'].includes(ext)) continue;
      let text = '';
      try {
        text = fs.readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      for (const re of SECRET_PATTERNS) {
        if (re.test(text)) {
          hits.push({ file: path.relative(rootDir, abs).replace(/\\/g, '/'), pattern: re.source });
          break;
        }
      }
    }
  };
  walk(path.resolve(rootDir));
  return hits;
}
