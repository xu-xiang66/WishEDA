import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
import { unpack3dZip, summarizeObj, makeScene, sha256File } from '../src/viewer/obj.mjs';
import { startViewer } from '../src/viewer/server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-viewer-'));
}

test('3D-01 ZIP 解包：OBJ/MTL 文件与相对目录安全', () => {
  const dir = tempDir();
  const zip = path.join(dir, 'board.zip');
  const obj = ['mtllib board.mtl', 'v 0 0 0', 'v 10 0 0', 'v 0 5 0', 'f 1 2 3', 'usemtl mtl1'].join('\n');
  const mtl = 'newmtl mtl1\nKd 0.2 0.8 0.4\n';
  fs.writeFileSync(zip, Buffer.from(zipSync({
    'sub/board.obj': strToU8(obj),
    'sub/board.mtl': strToU8(mtl),
    'notes/readme.txt': strToU8('ignore me')
  })));
  const r = unpack3dZip(zip, path.join(dir, 'out'));
  assert.ok(fs.existsSync(r.objPath));
  assert.ok(fs.existsSync(r.mtlPath));
  assert.equal(path.basename(r.objPath), 'board.obj');
  assert.match(r.objText, /^mtllib board\.mtl/);
  assert.ok(r.files.every((f) => f.startsWith(path.join(dir, 'out'))));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('3D-02 OBJ 统计：顶点、面、材质面数与包围盒', () => {
  const s = summarizeObj([
    'o Board', 'v 0 0 0', 'v 10 0 0', 'v 10 5 0', 'v 0 5 0',
    'usemtl copper', 'f 1 2 3', 'f 1 3 4',
    'usemtl mask', 'f 1 2 4'
  ].join('\n'));
  assert.equal(s.vertices, 4);
  assert.equal(s.faces, 3);
  assert.deepEqual(s.objects, ['Board']);
  assert.deepEqual(s.materials, ['copper', 'mask']);
  assert.equal(s.materialFaces.copper, 2);
  assert.equal(s.materialFaces.mask, 1);
  assert.deepEqual(s.bounds.size, [10, 5, 0]);
});

test('3D-03 scene.json：真实来源、文件、证据哈希', () => {
  const dir = tempDir();
  const f = path.join(dir, 'a.obj');
  fs.writeFileSync(f, 'v 0 0 0\n');
  const hash = sha256File(f);
  const scene = makeScene({
    projectName: 'WishEDA Smoke 20261208',
    pcb: { name: 'PCB1', uuid: 'e8d9807c87a6fc0d' },
    copperLayers: 2,
    objFile: f,
    mtlFile: null,
    zipFile: path.join(dir, 'board.zip'),
    summary: summarizeObj('v 0 0 0\n'),
    sessionId: 's1',
    evidence: { objSha256: hash, zipBytes: 123 }
  });
  assert.equal(scene.source.project, 'WishEDA Smoke 20261208');
  assert.equal(scene.source.pcb.name, 'PCB1');
  assert.equal(scene.files.zip, 'board.zip');
  assert.equal(scene.files.obj, 'a.obj');
  assert.equal(scene.evidence.objSha256, hash);
  assert.equal(scene.copperLayers, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('3D-04 本地查看器：health、MIME、404、越界拒绝', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>ok</title>');
  fs.writeFileSync(path.join(dir, 'x.js'), 'export const x=1;');
  const { server, port } = await startViewer({ rootDir: dir, port: 0 });
  try {
    const health = await fetch(`http://127.0.0.1:${port}/health`).then((r) => r.json());
    assert.deepEqual(health, { ok: true, root: dir });
    const html = await fetch(`http://127.0.0.1:${port}/`).then((r) => r.text());
    assert.match(html, /<title>ok<\/title>/);
    const js = await fetch(`http://127.0.0.1:${port}/x.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type'), /text\/javascript/);
    const missing = await fetch(`http://127.0.0.1:${port}/nope`);
    assert.equal(missing.status, 404);
    const traversal = await fetch(`http://127.0.0.1:${port}/../package.json`);
    assert.ok([403, 404].includes(traversal.status));
    const noHook = await fetch(`http://127.0.0.1:${port}/api/model`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wish: '外壳' })
    });
    assert.equal(noHook.status, 501);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('3D-06 查看器建模接口：POST /api/model 走注入的 FeaturePlan 执行器', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>ok</title>');
  const seen = [];
  const { server, port } = await startViewer({
    rootDir: dir,
    port: 0,
    onModel: async (wish) => {
      seen.push(wish);
      return { ok: true, summary: '外壳已更新', stats: { triangles: 10 } };
    }
  });
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/model`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wish: '做外壳' })
    });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.ok, true);
    assert.equal(data.summary, '外壳已更新');
    assert.deepEqual(seen, ['做外壳']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('3D-07 查看器选型接口：POST /api/product 把勾选数组交给构建器', async () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>ok</title>');
  const seen = [];
  const { server, port } = await startViewer({
    rootDir: dir,
    port: 0,
    onProduct: async (selected) => {
      seen.push(selected);
      return { ok: true, selectedIds: selected, checkSummary: { total: 14, passed: 14, failed: 0 }, allPassed: true };
    }
  });
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/product`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ selected: ['esp32-c3-mini', 'sht30'] })
    });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.deepEqual(data.selectedIds, ['esp32-c3-mini', 'sht30']);
    assert.deepEqual(seen, [['esp32-c3-mini', 'sht30']]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('3D-05 Three.js 分体模块齐全：three.module.js 依赖 three.core.js', () => {
  const modulePath = path.join(repo, 'viewer', 'vendor', 'three.module.js');
  const corePath = path.join(repo, 'viewer', 'vendor', 'three.core.js');
  assert.ok(fs.existsSync(modulePath), 'three.module.js 缺失');
  assert.ok(fs.existsSync(corePath), 'three.core.js 缺失（模块加载会失败）');
  const text = fs.readFileSync(modulePath, 'utf8');
  assert.match(text, /from '\.\/three\.core\.js'/);
});
