import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordWriteProbeReflection, writeProbeAction } from '../src/agent/write-reflection.mjs';
import { ToolPolicy, readReflection } from '../src/agent/reflection.mjs';

const passed = { state: 'passed', totalCount: 0 };
const failed = { state: 'failed', totalCount: 4 };

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-write-refl-'));
}

test('WREFL-01 试移成功：动作账本成功，但试移后 DRC 风险单独标记', () => {
  const root = tempRoot();
  const r = recordWriteProbeReflection({
    rootDir: root,
    projectName: 'Demo',
    pcb: 'PCB4',
    result: {
      ok: true,
      stage: 'done',
      verdict: 'found-layout-risk',
      summary: '移动后 DRC 4 条，已回滚',
      drcBefore: passed,
      drcMoved: failed,
      drcRestored: passed
    },
    executed: true,
    costMs: 1200,
    sourceUnchanged: true
  });
  assert.equal(r.action, 'write-probe:PCB4:move');
  assert.equal(r.row.observed, 1);
  assert.equal(r.row.designRisk, true);
  assert.equal(r.row.sourceUnchanged, true);
  assert.equal(r.summary.samples, 1);
  assert.equal(r.summary.successes, 1);
  assert.equal(r.summary.blocked, 0);
  assert.equal(readReflection(path.join(root, '.wisheda', 'reflection')).length, 1);
  const policy = new ToolPolicy(path.join(root, '.wisheda', 'tool-policy.json'));
  assert.equal(policy.predict(r.key), 0.6667);
  fs.rmSync(root, { recursive: true, force: true });
});

test('WREFL-02 基线阻塞：入账但不计成功率、不更新先验', () => {
  const root = tempRoot();
  const r = recordWriteProbeReflection({
    rootDir: root,
    projectName: 'Demo',
    pcb: 'PCB4',
    result: {
      ok: false,
      stage: 'blocked',
      verdict: 'baseline-drc-not-passed',
      summary: '试移前 DRC 已是 failed',
      drcBefore: failed
    },
    executed: false,
    costMs: 500,
    sourceUnchanged: true
  });
  assert.equal(r.row.observed, null);
  assert.equal(r.row.blocked, true);
  assert.equal(r.summary.samples, 0);
  assert.equal(r.summary.blocked, 1);
  const policy = new ToolPolicy(path.join(root, '.wisheda', 'tool-policy.json'));
  assert.equal(policy.state.tools[r.key], undefined);
  fs.rmSync(root, { recursive: true, force: true });
});

test('WREFL-03 源工程 SHA 变化：按失败记录，不冒充成功', () => {
  const root = tempRoot();
  const r = recordWriteProbeReflection({
    rootDir: root,
    projectName: 'Demo',
    pcb: 'PCB4',
    result: { ok: true, stage: 'done', verdict: 'no-new-drc-violation', summary: '看似成功', drcRestored: passed },
    executed: true,
    costMs: 800,
    sourceUnchanged: false
  });
  assert.equal(r.row.observed, 0);
  assert.equal(r.row.ok, false);
  assert.match(r.row.error, /SHA256/);
  const policy = new ToolPolicy(path.join(root, '.wisheda', 'tool-policy.json'));
  assert.equal(policy.state.tools[r.key].successes, 0);
  fs.rmSync(root, { recursive: true, force: true });
});

test('WREFL-04 动作名按 PCB 分桶，不把不同板混成一个先验', () => {
  assert.equal(writeProbeAction('PCB4'), 'write-probe:PCB4:move');
  assert.equal(writeProbeAction(''), 'write-probe:unknown:move');
});
