import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProject } from '../src/lceda/project.mjs';
import { runDfm } from '../src/rules/dfm.mjs';
import { renderReport } from '../src/report/render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'demo-board');

test('TC-03 报告：固定章节、证据、验收表、确定性', () => {
  const p = readProject(fixture);
  const findings = runDfm(p);
  const at = new Date('2026-12-08T00:00:00.000Z');
  const a = renderReport({ project: p, findings, generatedAt: at, run: { cliCommand: 'fake lceda-pro doctor' } });
  const b = renderReport({ project: p, findings, generatedAt: at, run: { cliCommand: 'fake lceda-pro doctor' } });

  assert.equal(a, b, '同一输入必须生成同一报告');
  assert.ok(a.includes('参赛验收表'));
  assert.ok(a.includes('真实接入记录'));
  assert.ok(a.includes('DFM012'));
  assert.ok(a.includes('DFM013'));
  assert.ok(a.includes('npm test'));
  assert.ok(a.includes('C1') || a.includes('元件缺少封装'));
  assert.ok(!a.includes(fixture), '报告不得写入本机绝对工程路径');
});

test('TC-03b 可按 PCB 过滤工程，报告不混入其他板', () => {
  const all = readProject(fixture);
  const one = readProject(fixture, { pcb: 'DemoBoard' });
  assert.equal(one.board, 'DemoBoard');
  assert.equal(one.stats.pcbs, 1);
  assert.equal(one.documents.length, 1);
  assert.ok(one.components.length <= all.components.length);
  assert.throws(() => readProject(fixture, { pcb: 'NO-SUCH-PCB' }), /未找到 PCB/);
});
