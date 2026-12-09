import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planOpenDesign } from '../src/open/planner.mjs';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-assess-'));
}

const FOLLOW_CART_GOAL = '自动跟随行李架，不需要设计行李箱，只需要替换轮子，往里面添加控制模块电池，再加一个自动避障跟踪功能（注意检查悬空障碍规避风险能力），能做到自动跟随行人手里这个遥控器钥匙（能控制前后左右远近）的能力，注意冗余设计验证各种干扰能否实现，走哪里就跟到哪里';

test('ASSESS-01 自动跟随行李架：识别为移动平台，不再误判成温湿度计', () => {
  const outDir = tempDir();
  const result = planOpenDesign({ goal: FOLLOW_CART_GOAL, outDir });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'needs-system-design');
  assert.equal(result.error.code, 'OUT_OF_VERIFIED_DOMAIN');
  assert.equal(result.assessment.productClass.id, 'mobile-follow-cart');
  assert.equal(result.assessment.verdict.canProduceNow, false);
  assert.equal(result.assessment.verdict.production, 'no-go');
  assert.equal(result.design, null);
  assert.equal(fs.existsSync(path.join(outDir, 'design.json')), false);
  assert.equal(fs.existsSync(path.join(outDir, 'bom.csv')), false);
  for (const file of ['assessment.json', 'assessment.md']) {
    assert.ok(fs.existsSync(path.join(outDir, file)), file);
  }
  const md = fs.readFileSync(path.join(outDir, 'assessment.md'), 'utf8');
  assert.match(md, /悬空/);
  assert.match(md, /3D 深度\/点云/);
  assert.match(md, /不能直接产出可制造包/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('ASSESS-02 缺口必须覆盖驱动/电池/跟随/避障/遥控/安全，且悬空是 blocker', () => {
  const outDir = tempDir();
  const result = planOpenDesign({ goal: FOLLOW_CART_GOAL, outDir });
  const ids = result.assessment.missingSubsystems.map((item) => item.id);
  for (const id of ['mechanical', 'drive', 'battery', 'follow', 'obstacle', 'remote', 'safety']) {
    assert.ok(ids.includes(id), id);
  }
  const blockers = result.assessment.risks.filter((item) => item.level === 'blocker').map((item) => item.id);
  for (const id of ['RISK-01', 'RISK-02', 'RISK-03', 'RISK-04', 'RISK-05', 'RISK-08']) {
    assert.ok(blockers.includes(id), id);
  }
  assert.match(result.assessment.risks.find((item) => item.id === 'RISK-01').detail, /桌沿|横梁|悬挂/);
  assert.ok(result.assessment.testPlan.some((item) => item.id === 'T-04'));
  assert.ok(result.assessment.testPlan.some((item) => item.id === 'T-06'));
  assert.ok(result.assessment.redundancy.some((item) => item.id === 'RED-01'));
  assert.ok(result.assessment.redundancy.some((item) => item.id === 'RED-02'));
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('ASSESS-03 空目录直接评估：不依赖 scene.json 或旧工程', () => {
  const outDir = tempDir();
  assert.equal(fs.readdirSync(outDir).length, 0);
  const result = planOpenDesign({ goal: FOLLOW_CART_GOAL, outDir });
  assert.equal(result.stage, 'needs-system-design');
  assert.equal(fs.existsSync(path.join(outDir, 'assessment.json')), true);
  assert.match(result.assessment.hardBoundary, /不是 BOM/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('ASSESS-04 普通温湿度目标仍走原规划器，不被移动平台评估吞掉', () => {
  const outDir = tempDir();
  const result = planOpenDesign({ goal: '阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳', outDir });
  assert.equal(result.ok, true);
  assert.equal(result.stage, 'design-plan');
  assert.equal(result.assessment, undefined);
  assert.equal(result.design.selectedIds.includes('sht30'), true);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('ASSESS-05 只提电池但没有移动语境：仍走原 UNVERIFIED_BLOCK，不误判为移动平台', () => {
  const result = planOpenDesign({ goal: '给环境节点加锂电池' });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'refused');
  assert.equal(result.error.code, 'UNVERIFIED_BLOCK');
  assert.equal(result.assessment, undefined);
});

test('ASSESS-06 旧 BOM 目录：拒绝把移动评估混进旧设计，不删除旧文件', () => {
  const outDir = tempDir();
  fs.writeFileSync(path.join(outDir, 'bom.csv'), 'old-bom\n', 'utf8');
  const result = planOpenDesign({ goal: FOLLOW_CART_GOAL, outDir });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'refused');
  assert.equal(result.error.code, 'OUT_DIR_HAS_STALE_DESIGN');
  assert.equal(fs.readFileSync(path.join(outDir, 'bom.csv'), 'utf8'), 'old-bom\n');
  assert.equal(fs.existsSync(path.join(outDir, 'assessment.json')), false);
  fs.rmSync(outDir, { recursive: true, force: true });
});
