import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startWish, answerWish, planWish } from '../src/open/wish.mjs';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-wish-'));
}

const MOBILE_GOAL = '自动跟随行李架，不需要设计行李箱，只需要替换轮子，往里面添加控制模块电池，再加一个自动避障跟踪功能（注意检查悬空障碍规避风险能力），能做到自动跟随行人手里这个遥控器钥匙（能控制前后左右远近）的能力，注意冗余设计验证各种干扰能否实现，走哪里就跟到哪里';

test('WISH-01 低电压目标：建立会话、给出建议默认值，但不先生成 BOM', () => {
  const outDir = tempDir();
  const result = startWish({
    goal: '阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳',
    outDir
  });
  assert.equal(result.ok, true);
  assert.equal(result.stage, 'wish-clarify');
  assert.equal(result.session.classification.id, 'low-voltage-mcu-sensor');
  assert.equal(result.session.questions.length, 5);
  assert.equal(result.session.answers['W-02'].source, 'goal');
  assert.equal(result.session.answers['W-04'].source, 'default');
  assert.equal(result.session.gates.find((g) => g.id === 'G3').status, 'not-run');
  assert.ok(fs.existsSync(path.join(outDir, 'wish.json')));
  assert.ok(fs.existsSync(path.join(outDir, 'wish.md')));
  assert.equal(fs.existsSync(path.join(outDir, 'bom.csv')), false);
  assert.equal(fs.existsSync(path.join(outDir, 'design.json')), false);
  const md = fs.readFileSync(path.join(outDir, 'wish.md'), 'utf8');
  assert.match(md, /建议默认值/);
  assert.match(md, /G3/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-02 多轮回答后生成设计计划：AHT20 + 预算 50，BOM 仍是 plan 阶段', () => {
  const outDir = tempDir();
  startWish({ goal: '阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳', outDir });
  const answered = answerWish({
    sessionDir: outDir,
    answers: { 'W-02': 'aht20', 'W-04': '50' }
  });
  assert.equal(answered.ok, true);
  assert.equal(answered.session.answers['W-02'].source, 'user');
  assert.equal(answered.session.answers['W-02'].optionId, 'aht20');

  const result = planWish({ sessionDir: outDir });
  assert.equal(result.ok, true);
  assert.equal(result.stage, 'design-plan');
  assert.equal(result.session.planSummary.planningReady, true);
  assert.equal(result.session.planSummary.bom.totalCny, 14);
  assert.equal(result.session.artifacts.bom, 'plan/bom.csv');
  assert.ok(fs.existsSync(path.join(outDir, 'plan', 'design.json')));
  assert.ok(fs.existsSync(path.join(outDir, 'plan', 'bom.csv')));
  const design = JSON.parse(fs.readFileSync(path.join(outDir, 'plan', 'design.json'), 'utf8'));
  assert.equal(design.selectedIds.includes('aht20'), true);
  assert.equal(design.selectedIds.includes('sht30'), false);
  const md = fs.readFileSync(path.join(outDir, 'wish.md'), 'utf8');
  assert.match(md, /design-plan/);
  assert.match(md, /plan\/bom.csv/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-03 移动平台：会话可以续跑，但只生成系统评估，不生成 BOM/PCB', () => {
  const outDir = tempDir();
  const started = startWish({ goal: MOBILE_GOAL, outDir });
  assert.equal(started.session.classification.id, 'mobile-follow-cart');
  assert.equal(started.session.questions.length, 6);
  assert.equal(started.session.questions.some((q) => q.id === 'C-06'), true);

  const result = planWish({ sessionDir: outDir });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'system-gap-assessment');
  assert.equal(result.session.assessmentSummary.verdict.production, 'no-go');
  assert.equal(result.session.assessmentSummary.missingSubsystems.length, 7);
  assert.ok(fs.existsSync(path.join(outDir, 'plan', 'assessment.json')));
  assert.ok(fs.existsSync(path.join(outDir, 'plan', 'assessment.md')));
  assert.equal(fs.existsSync(path.join(outDir, 'plan', 'design.json')), false);
  assert.equal(fs.existsSync(path.join(outDir, 'plan', 'bom.csv')), false);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-04 未知域：只出发现报告，不把机械臂硬塞进温湿度 BOM', () => {
  const outDir = tempDir();
  const started = startWish({ goal: '做一个能自动折叠的桌面机械臂，帮我拿杯子', outDir });
  assert.equal(started.session.classification.id, 'unknown');
  assert.match(started.session.classification.label, /机械|未验证/);

  const result = planWish({ sessionDir: outDir });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'discovery');
  assert.ok(fs.existsSync(path.join(outDir, 'plan', 'discovery.json')));
  assert.ok(fs.existsSync(path.join(outDir, 'plan', 'discovery.md')));
  assert.equal(fs.existsSync(path.join(outDir, 'plan', 'bom.csv')), false);
  const discovery = JSON.parse(fs.readFileSync(path.join(outDir, 'plan', 'discovery.json'), 'utf8'));
  assert.equal(discovery.schema, 'wisheda.wish-discovery.v1');
  assert.equal(discovery.capabilityMatrix.verified.length >= 5, true);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-05 电池门：低电压目标选锂电池，明确拒绝且不写设计产物', () => {
  const outDir = tempDir();
  startWish({ goal: '阳台温湿度计，USB-C供电', outDir });
  answerWish({ sessionDir: outDir, answers: { 'W-01': 'battery' } });
  const result = planWish({ sessionDir: outDir });
  assert.equal(result.ok, false);
  assert.equal(result.stage, 'blocked');
  assert.equal(result.error.code, 'UNVERIFIED_POWER');
  assert.equal(fs.existsSync(path.join(outDir, 'plan', 'design.json')), false);
  assert.equal(fs.existsSync(path.join(outDir, 'plan', 'bom.csv')), false);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-06 会话不覆盖：同一目录重复 start 返回 SESSION_EXISTS', () => {
  const outDir = tempDir();
  const first = startWish({ goal: '温湿度计', outDir });
  const second = startWish({ goal: '另一个目标', outDir });
  assert.equal(first.ok, true);
  assert.equal(second.ok, false);
  assert.equal(second.error.code, 'SESSION_EXISTS');
  const session = JSON.parse(fs.readFileSync(path.join(outDir, 'wish.json'), 'utf8'));
  assert.equal(session.goal, '温湿度计');
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-07 非法答案：不静默吞掉，列出可选 id', () => {
  const outDir = tempDir();
  startWish({ goal: '温湿度计', outDir });
  const result = answerWish({ sessionDir: outDir, answers: { 'W-02': 'sht31' } });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'INVALID_ANSWER');
  assert.match(result.error.nextStep, /sht30/);
  assert.match(result.error.nextStep, /aht20/);
  const session = JSON.parse(fs.readFileSync(path.join(outDir, 'wish.json'), 'utf8'));
  assert.equal(session.answers['W-02'].optionId, 'sht30');
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-08 计划过期：改了答案后旧计划标记 stale，不继续冒充当前结果', () => {
  const outDir = tempDir();
  startWish({ goal: '阳台温湿度计，USB-C供电', outDir });
  planWish({ sessionDir: outDir });
  const answered = answerWish({ sessionDir: outDir, answers: { 'W-02': 'aht20' } });
  assert.equal(answered.session.planStale, true);
  assert.equal(answered.session.gates.find((g) => g.id === 'G2').status, 'stale');
  assert.match(answered.session.nextAction, /过期|重新生成/);
  const md = fs.readFileSync(path.join(outDir, 'wish.md'), 'utf8');
  assert.match(md, /旧产物|过期/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-09 移动安全答案：载重/场景/遥控/台架门被记录，评估仍 no-go', () => {
  const outDir = tempDir();
  startWish({ goal: MOBILE_GOAL, outDir });
  const answered = answerWish({
    sessionDir: outDir,
    answers: {
      'C-01': '50kg',
      'C-02': 'airport',
      'C-03': 'deadman',
      'C-04': '24v',
      'C-05': '5000',
      'C-06': 'yes'
    }
  });
  assert.equal(answered.ok, true);
  assert.equal(answered.session.answers['C-01'].optionId, '50kg');
  assert.equal(answered.session.answers['C-02'].optionId, 'airport');
  assert.equal(answered.session.answers['C-03'].optionId, 'deadman');
  assert.equal(answered.session.answers['C-06'].optionId, 'yes');
  const result = planWish({ sessionDir: outDir });
  assert.equal(result.stage, 'system-gap-assessment');
  assert.equal(result.session.assessmentSummary.verdict.production, 'no-go');
  assert.match(fs.readFileSync(path.join(outDir, 'wish.json'), 'utf8'), /airport/);
  const assessment = JSON.parse(fs.readFileSync(path.join(outDir, 'plan', 'assessment.json'), 'utf8'));
  assert.equal(assessment.wish.confirmedChoices.find((item) => item.id === 'C-01').optionId, '50kg');
  assert.match(fs.readFileSync(path.join(outDir, 'plan', 'assessment.md'), 'utf8'), /本次会话已记录的选择/);
  assert.doesNotMatch(fs.readFileSync(path.join(outDir, 'wish.md'), 'utf8'), /W-02=aht20/);
  fs.rmSync(outDir, { recursive: true, force: true });
});

test('WISH-10 旧计划改电池：旧 BOM 被标记过期，不冒充当前设计', () => {
  const outDir = tempDir();
  startWish({ goal: '阳台温湿度计，USB-C供电', outDir });
  const planned = planWish({ sessionDir: outDir });
  assert.equal(planned.ok, true);
  answerWish({ sessionDir: outDir, answers: { 'W-01': 'battery' } });
  const blocked = planWish({ sessionDir: outDir });
  assert.equal(blocked.stage, 'blocked');
  assert.equal(blocked.error.code, 'UNVERIFIED_POWER');
  assert.equal(blocked.session.planStale, true);
  assert.equal(blocked.session.artifacts.bom, undefined);
  assert.equal(blocked.session.supersededArtifacts.bom, 'plan/bom.csv');
  const md = fs.readFileSync(path.join(outDir, 'wish.md'), 'utf8');
  assert.match(md, /旧产物|过期/);
  fs.rmSync(outDir, { recursive: true, force: true });
});
