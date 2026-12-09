import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildHandoffPackage, verifyHandoffPackage } from '../src/handoff/package.mjs';
import { packageWish, startWish, answerWish, planWish } from '../src/open/wish.mjs';
import { scanTextForSecrets } from '../src/handoff/artifacts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');

function tempDir(prefix = 'wisheda-handoff-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('PKG-01 参考产品：交付包齐套、15 位号、STL、可人工打样但非量产', async () => {
  const out = tempDir();
  const r = await buildHandoffPackage({
    source: 'product',
    productDir: path.join(repo, 'viewer'),
    outDir: out,
    includeEdaSource: true
  });
  assert.equal(r.ok, true);
  assert.equal(r.status, 'ready-for-prototype-order');
  assert.equal(r.prototypeOrderReady, true);
  assert.equal(r.productionReady, false);
  assert.equal(r.manifest.jlc.designatorCount, 15);
  assert.equal(r.manifest.jlc.lcscMapped, 15);
  for (const f of [
    'README.md', 'CHECKLIST.md', 'manifest.json', 'verification.json',
    'mechanical/enclosure.stl', 'mechanical/print-settings.md',
    'jlc/Gerber.zip', 'jlc/BOM.xlsx', 'jlc/CPL.xlsx', 'jlc/IPC-D-356A.ipc',
    'jlc/BOM-JLC.csv', 'jlc/CPL-JLC.csv', 'jlc/JLC-ORDER.md',
    'assembly/assembly-manual.md', 'assembly/assembly-manual.html', 'assembly/test-checklist.md',
    'assembly/firmware/main.py', 'submit/SUBMIT-INTENT.json', 'submit/JLC-UPLOAD.md',
    'design/product-state.json', 'design/eda-placement.json'
  ]) assert.ok(fs.existsSync(path.join(out, f)), f);
  assert.ok(fs.existsSync(path.join(out, 'design', 'eda-project', 'pcb', 'PCB4.epcb2')));
  const stl = fs.readFileSync(path.join(out, 'mechanical/enclosure.stl'), 'utf8');
  assert.ok((stl.match(/facet normal/g) || []).length >= 2000);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  assert.equal(manifest.submission.autoSubmitted, false);
  assert.equal(manifest.productionReady, false);
  assert.ok(manifest.checks.some((c) => c.id === 'PKG-10' && c.status === 'not-run'));
  assert.equal(manifest.blockers.length, 0);
  const readme = fs.readFileSync(path.join(out, 'README.md'), 'utf8');
  assert.match(readme, /不是.*量产/);
  assert.match(readme, /人工.*打样/);
  const manual = fs.readFileSync(path.join(out, 'assembly/assembly-manual.md'), 'utf8');
  assert.match(manual, /安全边界/);
  assert.match(manual, /上电/);
  assert.match(manual, /烧录/);
  assert.match(manual, /装入外壳/);
  fs.rmSync(out, { recursive: true, force: true });
});

test('PKG-02 校验器：齐套包 PASS，篡改 BOM 后哈希失败', async () => {
  const out = tempDir();
  const r = await buildHandoffPackage({ source: 'product', productDir: path.join(repo, 'viewer'), outDir: out, includeEdaSource: false });
  assert.equal(r.status, 'ready-for-prototype-order');
  const v1 = verifyHandoffPackage({ packageDir: out });
  assert.equal(v1.ok, true);
  fs.appendFileSync(path.join(out, 'jlc', 'BOM-JLC.csv'), '\nHACK,,\n');
  const v2 = verifyHandoffPackage({ packageDir: out });
  assert.equal(v2.ok, false);
  assert.ok(v2.checks.some((c) => c.id === 'VERIFY-03' && c.status === 'fail'));
  assert.ok(v2.blockers.some((b) => b.includes('哈希不一致')));
  fs.rmSync(out, { recursive: true, force: true });
});

test('PKG-03 人工确认：只写 submit intent，不自动下单', async () => {
  const out = tempDir();
  const r = await buildHandoffPackage({
    source: 'product', productDir: path.join(repo, 'viewer'), outDir: out,
    includeEdaSource: false, confirmSubmit: true
  });
  assert.equal(r.status, 'ready-for-prototype-order');
  const intent = JSON.parse(fs.readFileSync(path.join(out, 'submit', 'SUBMIT-INTENT.json'), 'utf8'));
  assert.equal(intent.status, 'confirmed-manual-submit');
  assert.equal(intent.confirmedByUser, true);
  assert.equal(intent.autoSubmitted, false);
  assert.equal(intent.manualUploadRequired, true);
  assert.match(intent.note, /未联网下单/);
  fs.rmSync(out, { recursive: true, force: true });
});

test('PKG-04 许愿低电压：有试装 STL + BOM，但缺 Gerber/坐标时明确阻断', async () => {
  const dir = tempDir('wisheda-wish-pkg-');
  const start = startWish({ goal: '阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳', outDir: dir });
  assert.equal(start.ok, true);
  const answered = answerWish({ sessionDir: dir, answers: { 'W-02': 'aht20', 'W-04': '50' } });
  assert.equal(answered.ok, true);
  const planned = planWish({ sessionDir: dir });
  assert.equal(planned.stage, 'design-plan');
  const pkgDir = path.join(dir, 'handoff');
  const r = await packageWish({ sessionDir: dir, outDir: pkgDir });
  assert.equal(r.ok, true);
  assert.equal(r.status, 'blocked');
  assert.equal(r.prototypeOrderReady, false);
  assert.equal(r.manifest.jlc.designatorCount, 15);
  assert.equal(r.manifest.jlc.lcscMapped, 0);
  assert.ok(fs.existsSync(path.join(pkgDir, 'mechanical', 'enclosure-provisional.stl')));
  assert.ok(fs.existsSync(path.join(pkgDir, 'jlc', 'JLC-ORDER.md')));
  assert.equal(fs.existsSync(path.join(pkgDir, 'jlc', 'Gerber.zip')), false);
  assert.ok(r.manifest.blockers.some((b) => b.includes('Gerber')));
  assert.ok(r.manifest.blockers.some((b) => b.includes('试装')));
  const readme = fs.readFileSync(path.join(pkgDir, 'README.md'), 'utf8');
  assert.match(readme, /阻断/);
  const jlc = fs.readFileSync(path.join(pkgDir, 'jlc', 'JLC-ORDER.md'), 'utf8');
  assert.match(jlc, /不能提交打样/);
  const rejected = await packageWish({ sessionDir: dir, outDir: path.join(dir, 'handoff-confirm'), confirmSubmit: true });
  assert.equal(rejected.ok, true);
  assert.equal(rejected.status, 'blocked');
  assert.equal(rejected.error?.code, 'PACKAGE_NOT_READY');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('PKG-05 移动平台：拒绝打包，只保留系统评估', async () => {
  const dir = tempDir('wisheda-wish-mobile-');
  const goal = '自动跟随行李架，不需要设计行李箱，只需要替换轮子，往里面添加控制模块电池，再加一个自动避障跟踪功能，能跟随遥控器钥匙，前后左右远近，走哪里跟到哪里';
  const start = startWish({ goal, outDir: dir });
  assert.equal(start.ok, true);
  const planned = planWish({ sessionDir: dir });
  assert.equal(planned.stage, 'system-gap-assessment');
  const r = await packageWish({ sessionDir: dir, outDir: path.join(dir, 'handoff') });
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'PACKAGE_DOMAIN_NOT_READY');
  assert.match(r.error.nextStep, /台架/);
  assert.equal(fs.existsSync(path.join(dir, 'handoff')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('PKG-06 敏感信息扫描：临时 API/本地端点必须命中', () => {
  const dir = tempDir('wisheda-secret-');
  const fakeKey = ['sk', 'xuyu', 'local'].join('-');
  const fakeEndpoint = ['http://127.0.0.1', '8080', 'v1'].join(':').replace(':8080:v1', ':8080/v1');
  fs.writeFileSync(path.join(dir, 'bad.md'), `API Key: ${fakeKey}\nBase URL: ${fakeEndpoint}\n`, 'utf8');
  const hits = scanTextForSecrets(dir);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].file, 'bad.md');
  fs.rmSync(dir, { recursive: true, force: true });
});
