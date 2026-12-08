import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseWish } from '../src/cad/plan.mjs';
import { buildEnclosure, meshToObj, writeEnclosure } from '../src/cad/kernel.mjs';
import { applyWish } from '../src/cad/apply.mjs';

const board = {
  bounds: {
    min: [0.0127, -40.6274, -1.7],
    max: [60.9474, -0.0127, 0.5],
    size: [60.9347, 40.6147, 2.2]
  }
};

test('CAD-01 许愿解析：壁厚/间隙/高度/支撑柱/散热孔/接口', () => {
  const r = parseWish('做一个壁厚2mm的外壳，留1mm间隙，高20mm，4个M3支撑柱，前面开5个3mm散热孔，开个USB口', board);
  assert.equal(r.ok, true);
  assert.equal(r.plan.params.wall, 2);
  assert.equal(r.plan.params.clearance, 1);
  assert.equal(r.plan.params.height, 20);
  assert.equal(r.plan.params.standoff.count, 4);
  assert.equal(r.plan.params.standoff.holeD, 3.2);
  assert.equal(r.plan.params.vents.count, 5);
  assert.equal(r.plan.params.vents.diameter, 3);
  assert.equal(r.plan.params.port.width, 9);
  assert.ok(r.plan.features.some((f) => f.type === 'shell'));
  assert.ok(r.summary.includes('外壳'));
});

test('CAD-02 许愿解析：缺板级包围盒直接拒绝，不猜尺寸', () => {
  const r = parseWish('做个外壳', null);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'NO_BOARD_BOUNDS');
});

test('CAD-03 Manifold 抽壳：体积/包围盒/三角形可读回', async () => {
  const parsed = parseWish('壁厚2mm，留1mm间隙，高18mm，4个M3支撑柱，5个3mm散热孔', board);
  const r = await buildEnclosure(parsed.plan);
  assert.ok(r.stats.volumeMm3 > 0);
  assert.ok(r.stats.triangles > 100);
  assert.ok(r.stats.vertices > 100);
  assert.ok(r.stats.bounds.size[0] >= 60.9347 + 2 * (2 + 1) - 0.01);
  assert.ok(r.stats.bounds.size[2] >= 18 - 0.01);
  assert.equal(r.stats.bounds.size.length, 3);
});

test('CAD-04 OBJ 输出：可解析的 v/f、面数与内核统计一致', async () => {
  const parsed = parseWish('壁厚2mm，留1mm间隙，4个M3支撑柱，不要散热孔', board);
  const r = await buildEnclosure(parsed.plan);
  const obj = meshToObj(r.mesh, 'enclosure.mtl');
  assert.match(obj, /^mtllib enclosure\.mtl/m);
  assert.match(obj, /^v /m);
  assert.match(obj, /^vn /m);
  assert.match(obj, /^f \d+\/\/\d+ /m);
  const faceCount = obj.split(/\r?\n/).filter((l) => l.startsWith('f ')).length;
  assert.equal(faceCount, r.stats.triangles);
});

test('CAD-05 写盘：OBJ/MTL 落盘且体积可复核', async () => {
  const parsed = parseWish('壁厚2mm，留1mm间隙，高16mm，不要支撑柱，不要散热孔', board);
  const r = await buildEnclosure(parsed.plan);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-cad-'));
  const files = writeEnclosure(parsed.plan, r, dir);
  assert.ok(fs.existsSync(files.objPath));
  assert.ok(fs.existsSync(files.mtlPath));
  assert.ok(fs.statSync(files.objPath).size > 1000);
  assert.match(fs.readFileSync(files.mtlPath, 'utf8'), /newmtl enclosure/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('CAD-06 applyWish：写完 OBJ 后更新 scene.models 与 model-plan', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-apply-'));
  const scenePath = path.join(dir, 'scene.json');
  fs.writeFileSync(scenePath, JSON.stringify({
    version: 1,
    kind: 'wisheda-3d-board',
    files: { zip: 'board.zip', obj: 'board.obj', mtl: 'board.mtl' },
    stats: { bounds: board.bounds },
    models: [{ name: 'PCB', role: 'board', obj: 'board.obj', mtl: 'board.mtl' }]
  }, null, 2));
  const r = await applyWish({ wish: '壁厚2mm，留1mm间隙，4个M3支撑柱，不要散热孔', scenePath, outDir: dir });
  assert.equal(r.ok, true);
  assert.ok(fs.existsSync(path.join(dir, 'enclosure.obj')));
  assert.ok(fs.existsSync(path.join(dir, 'model-plan.json')));
  const scene = JSON.parse(fs.readFileSync(scenePath, 'utf8'));
  assert.equal(scene.models.length, 2);
  assert.equal(scene.models[1].role, 'enclosure');
  assert.equal(scene.modelPlan.file, 'model-plan.json');
  fs.rmSync(dir, { recursive: true, force: true });
});
