/**
 * 确定性几何内核（Manifold WASM）
 *
 * 输入只接受 FeaturePlan；输出 OBJ 网格 + 可读回的体积/包围盒/三角形统计。
 * 这一层不做自然语言，也不让 LLM 直接吐 mesh。
 */
import fs from 'node:fs';
import path from 'node:path';
import Module from 'manifold-3d';

let wasmPromise = null;

async function getWasm() {
  if (!wasmPromise) {
    wasmPromise = Module().then((wasm) => {
      wasm.setup();
      return wasm;
    });
  }
  return wasmPromise;
}

function fmt(n, d = 4) {
  return Number(n.toFixed(d));
}

function boxAt(Manifold, size, center) {
  return Manifold.cube(size, true).translate(center);
}

function cylAt(Manifold, height, radius, center, segments = 48) {
  return Manifold.cylinder(height, radius, radius, segments, true).translate(center);
}

/**
 * @param {object} plan parseWish 产出的 FeaturePlan
 */
export async function buildEnclosure(plan) {
  const wasm = await getWasm();
  const { Manifold } = wasm;
  const bounds = plan?.board;
  if (!bounds?.size || !bounds?.min || !bounds?.max) {
    throw new Error('FeaturePlan 缺少 board.bounds');
  }
  const [bw, bd, bh] = bounds.size;
  const [bx, by, bz] = bounds.min;
  const cx = bx + bw / 2;
  const cy = by + bd / 2;
  const p = plan.params;
  const wall = p.wall;
  const clearance = p.clearance;
  const floor = p.floor;
  const W = bw + 2 * (wall + clearance);
  const D = bd + 2 * (wall + clearance);
  const H = p.height;
  const bottom = bz - clearance - floor;

  // 外盒
  const outer = boxAt(Manifold, [W, D, H], [cx, cy, bottom + H / 2]);

  // 内腔：顶部开口，所以 z 方向多切 1mm
  const cavityH = H - floor + 1;
  const cavity = boxAt(Manifold, [Math.max(1, W - 2 * wall), Math.max(1, D - 2 * wall), cavityH], [
    cx,
    cy,
    bottom + floor + cavityH / 2
  ]);
  let body = outer.subtract(cavity);

  const standoffH = Math.max(1.2, bz - (bottom + floor) + 0.2);
  const standoffs = p.standoff;
  if (standoffs?.count > 0) {
    const margin = wall + standoffs.outerD / 2 + 1;
    const sx = W / 2 - margin;
    const sy = D / 2 - margin;
    const spots = [
      [cx - sx, cy - sy], [cx + sx, cy - sy],
      [cx - sx, cy + sy], [cx + sx, cy + sy]
    ].slice(0, standoffs.count);
    for (const [x, y] of spots) {
      body = body.add(cylAt(Manifold, standoffH, standoffs.outerD / 2, [x, y, bottom + floor + standoffH / 2]));
      body = body.subtract(cylAt(Manifold, standoffH + 2, standoffs.holeD / 2, [x, y, bottom + floor + standoffH / 2]));
    }
  }

  const vents = p.vents;
  if (vents?.count > 0) {
    const length = wall + 4;
    const r = vents.diameter / 2;
    const z = Math.min(Math.max(bottom + vents.z, bottom + floor + r + 0.8), bottom + H - wall - r - 0.8);
    const alongX = vents.face === 'right';
    const count = vents.count;
    const usable = (alongX ? D : W) - 2 * (wall + r + 2);
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const offset = -usable / 2 + usable * t;
      let hole;
      if (alongX) {
        hole = Manifold.cylinder(length, r, r, 32, true)
          .rotate([0, 90, 0])
          .translate([cx + W / 2 - wall / 2, cy + offset, z]);
      } else {
        hole = Manifold.cylinder(length, r, r, 32, true)
          .rotate([90, 0, 0])
          .translate([cx + offset, cy - D / 2 + wall / 2, z]);
      }
      body = body.subtract(hole);
    }
  }

  if (p.port) {
    const port = p.port;
    const z = bottom + Math.min(Math.max(port.z, floor + port.height / 2 + 0.5), H - wall - port.height / 2 - 0.5);
    const y = port.face === 'back' ? cy + D / 2 - wall / 2 : cy - D / 2 + wall / 2;
    body = body.subtract(boxAt(Manifold, [port.width, wall + 4, port.height], [cx, y, z]));
  }

  const mesh = body.getMesh();
  const bbox = body.boundingBox();
  return {
    ok: body.status() === 0 || body.status() === undefined,
    status: body.status?.(),
    manifold: body,
    mesh,
    stats: {
      volumeMm3: fmt(body.volume(), 2),
      surfaceAreaMm2: fmt(body.surfaceArea(), 2),
      triangles: Math.floor(mesh.triVerts.length / 3),
      vertices: Math.floor(mesh.vertProperties.length / (mesh.numProp || 3)),
      genus: body.genus?.(),
      bounds: {
        min: bbox.min.map((n) => fmt(n)),
        max: bbox.max.map((n) => fmt(n)),
        size: bbox.max.map((n, i) => fmt(n - bbox.min[i]))
      }
    },
    params: { W: fmt(W), D: fmt(D), H: fmt(H), bottom: fmt(bottom), wall, clearance, floor }
  };
}

function faceNormal(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function meshToObj(mesh, mtlName = 'enclosure.mtl', materialName = 'enclosure') {
  const props = mesh.vertProperties;
  const numProp = mesh.numProp || 3;
  const vertCount = Math.floor(props.length / numProp);
  const lines = [`mtllib ${mtlName}`];
  for (let i = 0; i < vertCount; i++) {
    const o = i * numProp;
    lines.push(`v ${fmt(props[o], 5)} ${fmt(props[o + 1], 5)} ${fmt(props[o + 2], 5)}`);
  }
  const tris = mesh.triVerts;
  for (let i = 0; i < tris.length; i += 3) {
    const ia = tris[i], ib = tris[i + 1], ic = tris[i + 2];
    const a = [props[ia * numProp], props[ia * numProp + 1], props[ia * numProp + 2]];
    const b = [props[ib * numProp], props[ib * numProp + 1], props[ib * numProp + 2]];
    const c = [props[ic * numProp], props[ic * numProp + 1], props[ic * numProp + 2]];
    const n = faceNormal(a, b, c);
    lines.push(`vn ${fmt(n[0], 5)} ${fmt(n[1], 5)} ${fmt(n[2], 5)}`);
  }
  lines.push(`usemtl ${materialName}`);
  for (let i = 0, n = 1; i < tris.length; i += 3, n++) {
    lines.push(`f ${tris[i] + 1}//${n} ${tris[i + 1] + 1}//${n} ${tris[i + 2] + 1}//${n}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * ASCII STL：切片软件最通用的网格格式。
 * Manifold 的 mesh 已经是封闭三角网格；这里只做格式转换，不改几何。
 */
export function meshToStl(mesh, solidName = 'wisheda-enclosure') {
  const props = mesh.vertProperties;
  const numProp = mesh.numProp || 3;
  const tris = mesh.triVerts;
  const vert = (index) => [props[index * numProp], props[index * numProp + 1], props[index * numProp + 2]];
  const lines = [`solid ${solidName}`];
  for (let i = 0; i < tris.length; i += 3) {
    const a = vert(tris[i]);
    const b = vert(tris[i + 1]);
    const c = vert(tris[i + 2]);
    const n = faceNormal(a, b, c);
    lines.push(`  facet normal ${fmt(n[0], 6)} ${fmt(n[1], 6)} ${fmt(n[2], 6)}`);
    lines.push('    outer loop');
    for (const p of [a, b, c]) lines.push(`      vertex ${fmt(p[0], 6)} ${fmt(p[1], 6)} ${fmt(p[2], 6)}`);
    lines.push('    endloop');
    lines.push('  endfacet');
  }
  lines.push(`endsolid ${solidName}`);
  return lines.join('\n') + '\n';
}

export function writeStl(mesh, filePath, solidName = 'wisheda-enclosure') {
  const abs = path.resolve(filePath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const text = meshToStl(mesh, solidName);
  fs.writeFileSync(abs, text, 'utf8');
  return { stlPath: abs, bytes: fs.statSync(abs).size, triangles: Math.floor(mesh.triVerts.length / 3) };
}

export function writeEnclosure(plan, result, outDir, baseName = 'enclosure') {
  const dir = path.resolve(outDir);
  fs.mkdirSync(dir, { recursive: true });
  const safeBase = String(baseName || 'enclosure').replace(/[^\w.-]+/g, '-');
  const objPath = path.join(dir, `${safeBase}.obj`);
  const mtlPath = path.join(dir, `${safeBase}.mtl`);
  const obj = meshToObj(result.mesh, path.basename(mtlPath), safeBase);
  fs.writeFileSync(objPath, obj, 'utf8');
  fs.writeFileSync(mtlPath, [
    `newmtl ${safeBase}`,
    'Ka 0.22 0.30 0.34',
    'Kd 0.22 0.30 0.34',
    'Ks 0.55 0.62 0.66',
    'd 1.0',
    'endmtl',
    ''
  ].join('\n'), 'utf8');
  return { objPath, mtlPath, bytes: fs.statSync(objPath).size };
}
