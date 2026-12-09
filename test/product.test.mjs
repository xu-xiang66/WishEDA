import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildProduct } from '../src/product/build.mjs';
import { defaultSelection } from '../src/product/catalog.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-product-'));
  fs.copyFileSync(path.join(repo, 'viewer', 'scene.json'), path.join(dir, 'scene.json'));
  fs.copyFileSync(path.join(repo, 'viewer', 'model-plan.json'), path.join(dir, 'model-plan.json'));
  return dir;
}

test('BOM-01 推荐选型：14 项自洽检查、固件仿真、试制包全部落地', () => {
  const dir = fixture();
  const result = buildProduct({ outDir: dir, scenePath: path.join(dir, 'scene.json'), selected: defaultSelection() });
  assert.equal(result.ok, true);
  assert.equal(result.selectedIds.length, 12);
  assert.equal(result.checkSummary.total, 14);
  assert.equal(result.checkSummary.failed, 0);
  assert.equal(result.allPassed, true);
  assert.equal(result.simulation.ok, true);
  assert.match(result.simulation.stdout, /SIM_OK/);
  assert.equal(result.manufacturing.status, 'ready');
  for (const f of [
    'firmware/main.py',
    'firmware/sim/host_sim.py',
    'manufacturing/01-机械加工.md',
    'manufacturing/02-电气BOM.csv',
    'manufacturing/03-网表与固件.md',
    'manufacturing/04-检查与仿真.md',
    'manufacturing/product-package.json'
  ]) {
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  const scene = JSON.parse(fs.readFileSync(path.join(dir, 'scene.json'), 'utf8'));
  assert.equal(scene.product.components.length, 12);
  assert.equal(scene.product.candidates.length, 15);
  assert.equal(scene.product.netplan.length, 11);
  assert.equal(scene.product.allPassed, true);
  assert.equal(scene.product.productionReady, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOM-02 取消关键件：检查失败、产线包阻断、旧加工清单被清掉', () => {
  const dir = fixture();
  buildProduct({ outDir: dir, scenePath: path.join(dir, 'scene.json'), selected: defaultSelection() });
  assert.ok(fs.existsSync(path.join(dir, 'manufacturing', '02-电气BOM.csv')));

  const result = buildProduct({
    outDir: dir,
    scenePath: path.join(dir, 'scene.json'),
    selected: ['usb-c-16p', 'ams1117-3.3', 'esp32-c3-mini']
  });
  assert.equal(result.allPassed, false);
  assert.equal(result.manufacturing.status, 'blocked');
  assert.ok(fs.existsSync(path.join(dir, 'manufacturing', 'BLOCKED.md')));
  assert.equal(fs.existsSync(path.join(dir, 'manufacturing', '02-电气BOM.csv')), false);
  assert.ok(result.checks.some((c) => c.id === 'CHK-01' && c.status === 'fail'));
  assert.ok(result.checks.some((c) => c.id === 'CHK-10' && c.status === 'fail'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOM-03 替代传感器：AHT20 替换 SHT30 仍通过，网表和 BOM 同步', () => {
  const dir = fixture();
  const selected = defaultSelection().filter((id) => id !== 'sht30').concat('aht20');
  const result = buildProduct({ outDir: dir, scenePath: path.join(dir, 'scene.json'), selected });
  assert.equal(result.allPassed, true);
  assert.ok(result.bom.some((b) => b.id === 'aht20'));
  assert.equal(result.bom.some((b) => b.id === 'sht30'), false);
  assert.ok(result.checks.some((c) => c.id === 'CHK-04' && c.status === 'pass'));
  assert.ok(result.netplan.some((n) => n.net === 'I2C_SDA'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOM-04 缺主控：固件引脚检查保持可解释，产线包仍阻断', () => {
  const dir = fixture();
  const selected = defaultSelection().filter((id) => id !== 'esp32-c3-mini');
  const result = buildProduct({ outDir: dir, scenePath: path.join(dir, 'scene.json'), selected });
  assert.equal(result.allPassed, false);
  assert.ok(result.checks.some((c) => c.id === 'CHK-01' && c.status === 'fail'));
  assert.ok(result.checks.some((c) => c.id === 'CHK-01' && /ESP32-C3/.test(c.detail)));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOM-05 EDA 落位证据：DRC pass 被接入产品态，但网络未连不放开量产', () => {
  const dir = fixture();
  fs.mkdirSync(path.join(dir, 'reports'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'reports', 'eda-placement.json'), JSON.stringify({
    ok: true,
    board: 'WishEDA Product V1',
    schematic: 'Schematic4',
    pcb: 'PCB4',
    componentCount: 15,
    drc: { state: 'passed', totalCount: 0, violations: [] },
    netlist: { connected: false, note: 'no nets' }
  }), 'utf8');
  const result = buildProduct({ outDir: dir, scenePath: path.join(dir, 'scene.json'), selected: defaultSelection() });
  assert.equal(result.edaPlacement.status, 'passed');
  assert.equal(result.edaPlacement.components, 15);
  assert.equal(result.edaPlacement.connected, false);
  assert.equal(result.productionReady, false);
  const scene = JSON.parse(fs.readFileSync(path.join(dir, 'scene.json'), 'utf8'));
  assert.equal(scene.product.edaPlacement.status, 'passed');
  assert.ok(scene.product.productionBlockers.some((b) => /原理图未连线/.test(b)));
  const checksMd = fs.readFileSync(path.join(dir, 'manufacturing', '04-检查与仿真.md'), 'utf8');
  assert.match(checksMd, /PCB4/);
  assert.match(checksMd, /原理图未连线/);
  assert.doesNotMatch(checksMd, /尚未在 \.eprj3 中逐颗落位/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOM-06 无 EDA 证据：门禁写“未完成”，不冒充落位', () => {
  const dir = fixture();
  const result = buildProduct({ outDir: dir, scenePath: path.join(dir, 'scene.json'), selected: defaultSelection() });
  assert.equal(result.edaPlacement, null);
  assert.ok(result.productionBlockers.some((b) => /未完成/.test(b)));
  const checksMd = fs.readFileSync(path.join(dir, 'manufacturing', '04-检查与仿真.md'), 'utf8');
  assert.match(checksMd, /真实 EDA 封装落位\/DRC 未完成/);
  assert.doesNotMatch(checksMd, /DRC 已通过/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOM-07 网表端点唯一：R1.2 只在 LED_A，不能同时出现在 GND', () => {
  const dir = fixture();
  const result = buildProduct({ outDir: dir, scenePath: path.join(dir, 'scene.json'), selected: defaultSelection() });
  const gnd = result.netplan.find((n) => n.net === 'GND');
  const ledA = result.netplan.find((n) => n.net === 'LED_A');
  assert.ok(gnd);
  assert.ok(ledA);
  assert.equal(gnd.endpoints.includes('R1.2'), false);
  assert.equal(ledA.endpoints.includes('R1.2'), true);
  const seen = new Map();
  for (const net of result.netplan) {
    for (const endpoint of net.endpoints) {
      assert.equal(seen.has(endpoint), false, `${endpoint} 同时出现在 ${seen.get(endpoint)} 和 ${net.net}`);
      seen.set(endpoint, net.net);
    }
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('BOM-08 蜂鸣器驱动缺失：拒绝生成含常响 BZ1 的产线包', () => {
  const dir = fixture();
  assert.throws(
    () => buildProduct({
      outDir: dir,
      scenePath: path.join(dir, 'scene.json'),
      selected: [...defaultSelection(), 'buzzer-5v']
    }),
    /蜂鸣器.*VBUS\/GND.*驱动/
  );
  assert.equal(fs.existsSync(path.join(dir, 'manufacturing', '02-电气BOM.csv')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});
