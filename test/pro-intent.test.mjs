import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectProfessionalIntent } from '../src/viewer/wish-agent.mjs';
import { discoverProjects } from '../src/viewer/pro-tools.mjs';

test('PRO-01 点名嘉立创/专业版/DRC 必须走专业工具，不再画假 PCB', () => {
  for (const s of [
    '不要画了，直接用嘉立创EDA专业版检查 PCB4 的真实 DRC',
    '用立创EDA画原理图，导出 Gerber 和 BOM',
    '帮我开板打样，先跑 DRC',
    '把封装换成 0402，导出坐标文件'
  ]) assert.equal(detectProfessionalIntent(s), true, s);
});

test('PRO-02 纯概念/仿真仍留在许愿画布', () => {
  for (const s of [
    '先做一个桌面小风扇的概念预览',
    '仿真一下透明外壳和扇叶位置',
    '画一个温湿度计的示意场景'
  ]) assert.equal(detectProfessionalIntent(s), false, s);
});

test('PRO-03 既说仿真又说专业工具/生产动作时，专业工具优先', () => {
  assert.equal(detectProfessionalIntent('先仿真看看，然后用嘉立创EDA导出 Gerber'), true);
  assert.equal(detectProfessionalIntent('概念图够了，但还要跑真实 DRC'), true);
});

test('PRO-04 专业工具工程列表不列出 Agent 试移副本', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-projects-'));
  const root = path.join(tmp, 'root');
  const staging = path.join(tmp, '.staging');
  for (const [dir, file] of [
    ['Real Board', 'real.eprj3'],
    ['WishEDA Agent Write 20261209000000', 'copy.eprj3'],
    ['WishEDA Write Test 20261209000000', 'test.eprj3']
  ]) {
    const d = path.join(staging, dir);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, file), '');
  }
  fs.mkdirSync(root, { recursive: true });
  try {
    const names = discoverProjects(root).map((p) => p.name);
    assert.ok(names.includes('Real Board'), names.join(','));
    assert.ok(!names.some((n) => /^WishEDA (Agent Write|Write Test)\b/.test(n)), names.join(','));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
