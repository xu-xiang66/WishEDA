import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planOpenDesign } from '../src/open/planner.mjs';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-open-'));
}

test('OPEN-01 目标→计划：默认 ESP32-C3 + SHT30，BOM 15 器件，规划通过但 EDA 未执行', () => {
  const outDir = tempDir();
  const result = planOpenDesign({
    goal: '阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳',
    outDir
  });
  assert.equal(result.ok, true);
  assert.equal(result.stage, 'design-plan');
  assert.equal(result.design.selectedIds.includes('esp32-c3-mini'), true);
  assert.equal(result.design.selectedIds.includes('sht30'), true);
  assert.equal(result.design.bomSummary.qty, 15);
  assert.equal(result.design.bomSummary.lines, 12);
  assert.equal(result.design.checks.find((c) => c.id === 'OPEN-01').status, 'pass');
  assert.equal(result.design.checks.find((c) => c.id === 'OPEN-03').status, 'pass');
  assert.equal(result.design.checks.find((c) => c.id === 'OPEN-04').status, 'pass');
  assert.equal(result.design.gates.planning, 'pass');
  assert.equal(result.design.gates.schematic, 'not-run');
  assert.equal(result.design.gates.pcb, 'not-run');
  assert.equal(result.design.gates.production, 'no-go');
  assert.equal(result.design.edaPlan.length, 9);
  for (const file of ['design.json', 'design.md', 'bom.csv', 'checklist.md']) {
    assert.ok(fs.existsSync(path.join(outDir, file)), file);
  }
  assert.equal(fs.readdirSync(outDir).some((file) => file.endsWith('.eprj3')), false);
  const md = fs.readFileSync(path.join(outDir, 'design.md'), 'utf8');
  assert.match(md, /不是已生成的原理图\/PCB/);
  assert.match(md, /startAutoRouting/);
  assert.match(md, /不能宣称可打样或可量产/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('OPEN-02 用户选件：AHT20 替换 SHT30，BOM 降到 ¥14，I2C 检查仍通过', () => {
  const outDir = tempDir();
  const result = planOpenDesign({
    goal: '温湿度计，USB-C供电',
    selected: ['aht20'],
    outDir
  });
  assert.equal(result.ok, true);
  assert.equal(result.design.selectedIds.includes('aht20'), true);
  assert.equal(result.design.selectedIds.includes('sht30'), false);
  assert.equal(result.design.bomSummary.totalCny, 14);
  const sensorCheck = result.design.checks.find((c) => c.id === 'OPEN-04');
  assert.equal(sensorCheck.status, 'pass');
  assert.match(sensorCheck.detail, /AHT20/);
  const md = fs.readFileSync(path.join(outDir, 'design.md'), 'utf8');
  assert.match(md, /AHT20/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('OPEN-03 未验证主控：ESP32-S3 明确拒绝，不静默改回 C3', () => {
  const result = planOpenDesign({ goal: '把主控换成 ESP32-S3' });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'refused');
  assert.equal(result.error.code, 'UNVERIFIED_MCU');
  assert.equal(result.design, null);
  assert.match(result.error.nextStep, /ESP32-C3|验证块/);
});

test('OPEN-04 未验证块：两路继电器明确拒绝，不返回空 warnings 的 noop', () => {
  const result = planOpenDesign({ goal: '在环境节点上加两路继电器' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'UNVERIFIED_BLOCK');
  assert.match(result.error.message, /继电器/);
  assert.match(result.error.nextStep, /隔离|安规|高压/);
});

test('OPEN-05 高压域：220V 市电拒绝，不生成高压板', () => {
  const result = planOpenDesign({ goal: '做一个 220V 市电控制板' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'UNSAFE_DOMAIN');
  assert.match(result.error.nextStep, /资质|隔离/);
});

test('OPEN-06 未知元件：--select 拼错时列出可用 id，不写设计目录', () => {
  const outDir = tempDir();
  const result = planOpenDesign({ goal: '温湿度计', selected: ['sht31'], outDir });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'UNKNOWN_COMPONENT');
  assert.match(result.error.nextStep, /sht30/);
  assert.equal(fs.readdirSync(outDir).length, 0);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('OPEN-07 替代组冲突：同时选 SHT30 与 AHT20 报错', () => {
  const result = planOpenDesign({ goal: '温湿度计', selected: ['sht30', 'aht20'] });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'ALTERNATIVE_CONFLICT');
});

test('OPEN-08 预算门：BOM 超预算时规划失败，不进入 EDA', () => {
  const outDir = tempDir();
  const result = planOpenDesign({ goal: '温湿度计，预算 5 元', outDir });
  assert.equal(result.ok, true);
  assert.equal(result.design.checks.find((c) => c.id === 'OPEN-07').status, 'fail');
  assert.equal(result.summary.planningReady, false);
  assert.equal(result.design.gates.planning, 'blocked');
  assert.match(result.design.gates.reason, /失败/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('OPEN-09 未验证蜂鸣器：明确拒绝，不把常响的 BZ1 接进网表', () => {
  const result = planOpenDesign({ goal: '加一个蜂鸣器做报警' });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'UNVERIFIED_BLOCK');
  assert.match(result.error.message, /蜂鸣器/);
  assert.match(result.error.nextStep, /驱动|三极管|续流/);
});
