import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { unzipSync } from 'fflate';

function safeBase(name) {
  return path.basename(String(name || '').replace(/\\/g, '/'));
}

/**
 * 解压 EDA 导出的 3D ZIP（OBJ + MTL），返回实际文件路径和 OBJ 文本。
 */
export function unpack3dZip(zipPath, outDir) {
  const absZip = path.resolve(zipPath);
  const absOut = path.resolve(outDir);
  fs.mkdirSync(absOut, { recursive: true });
  const entries = unzipSync(fs.readFileSync(absZip));
  const files = [];
  let objPath = null;
  let mtlPath = null;
  for (const [name, data] of Object.entries(entries)) {
    if (!data || !data.length) continue;
    const base = safeBase(name);
    if (!base) continue;
    const target = path.join(absOut, base);
    fs.writeFileSync(target, data);
    files.push(target);
    if (/\.obj$/i.test(base)) objPath = target;
    if (/\.mtl$/i.test(base)) mtlPath = target;
  }
  if (!objPath) throw new Error('3D ZIP 内没有 .obj 文件');
  return {
    zipPath: absZip,
    outDir: absOut,
    files,
    objPath,
    mtlPath,
    objText: fs.readFileSync(objPath, 'utf8')
  };
}

export function sha256File(filePath) {
  const abs = path.resolve(filePath);
  return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
}

export function summarizeObj(text) {
  const size = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  let vertices = 0;
  let faces = 0;
  let normals = 0;
  const objects = [];
  const materials = [];
  const materialFaces = {};
  let currentMaterial = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const p = line.slice(2).trim().split(/\s+/).map(Number);
      if (p.length >= 3 && p.every(Number.isFinite)) {
        vertices++;
        for (let i = 0; i < 3; i++) {
          if (p[i] < size.min[i]) size.min[i] = p[i];
          if (p[i] > size.max[i]) size.max[i] = p[i];
        }
      }
    } else if (line.startsWith('vn ')) {
      normals++;
    } else if (line.startsWith('f ')) {
      faces++;
      if (currentMaterial) materialFaces[currentMaterial] = (materialFaces[currentMaterial] || 0) + 1;
    } else if (line.startsWith('o ') || line.startsWith('g ')) {
      const name = line.slice(2).trim();
      if (name && !objects.includes(name)) objects.push(name);
    } else if (line.startsWith('usemtl ')) {
      const m = line.slice(7).trim();
      currentMaterial = m || null;
      if (m && !materials.includes(m)) materials.push(m);
    }
  }
  const empty = !Number.isFinite(size.min[0]);
  const dims = empty ? [0, 0, 0] : [size.max[0] - size.min[0], size.max[1] - size.min[1], size.max[2] - size.min[2]];
  return {
    vertices,
    faces,
    normals,
    objects,
    materials,
    materialFaces,
    bounds: empty ? null : {
      min: size.min.map((n) => Number(n.toFixed(4))),
      max: size.max.map((n) => Number(n.toFixed(4))),
      size: dims.map((n) => Number(n.toFixed(4)))
    }
  };
}

export function writeSceneJson(scenePath, scene) {
  const abs = path.resolve(scenePath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify(scene, null, 2), 'utf8');
  return abs;
}

export function makeScene({ projectName, pcb, copperLayers, objFile, mtlFile, zipFile, summary, sessionId, evidence }) {
  return {
    version: 1,
    kind: 'wisheda-3d-board',
    generatedAt: new Date().toISOString(),
    source: {
      project: projectName || null,
      pcb: pcb || null,
      sessionId: sessionId || null,
      exporter: '嘉立创EDA pcb_ManufactureData.get3DFile(obj)'
    },
    copperLayers: copperLayers ?? null,
    files: {
      zip: zipFile ? path.basename(zipFile) : null,
      obj: objFile ? path.basename(objFile) : null,
      mtl: mtlFile ? path.basename(mtlFile) : null
    },
    evidence: evidence || null,
    models: objFile ? [{
      name: 'PCB',
      role: 'board',
      obj: path.basename(objFile),
      mtl: mtlFile ? path.basename(mtlFile) : null
    }] : [],
    stats: summary,
    note: 'OBJ 由真实 EDA 3D 导出；当前 V0 只读，修改工程请走 ECO/Agent。'
  };
}
