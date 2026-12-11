import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  actionKey,
  projectActionKey,
  ReflectionLedger,
  ToolPolicy,
  readReflection,
  summarizeReflection
} from '../src/agent/reflection.mjs';

test('REFL-01 动作键：lceda-pro.call 带上具体命令路径', () => {
  assert.equal(actionKey('lceda-pro.call', { path: 'eda.pcb_Drc.checkDetailed' }), 'lceda-pro.call:eda.pcb_Drc.checkDetailed');
  assert.equal(actionKey('demo_read'), 'demo_read');
  assert.equal(projectActionKey('Demo', 'demo_read'), 'Demo|demo_read');
  const code = 'const pcbs=await eda.dmt_Pcb.getAllPcbsInfo(); const r=await eda.pcb_Drc.checkDetailed({}); return r;';
  assert.equal(actionKey('lceda-pro.call', { path: 'invoke', input: { code } }), 'lceda-pro.call:invoke:pcb_Drc.checkDetailed');
});

test('REFL-02 工具策略：Laplace 先验、持久化与 UCB 探索', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-policy-'));
  const file = path.join(tmp, 'policy.json');
  const policy = new ToolPolicy(file);
  const key = projectActionKey('Demo', 'lceda-pro.call', { path: 'eda.pcb_Drc.checkDetailed' });
  assert.equal(policy.predict(key), 0.5);
  policy.record(key, { ok: true, ms: 100 });
  policy.record(key, { ok: true, ms: 300 });
  assert.equal(policy.predict(key), 0.75);
  assert.equal(policy.state.tools[key].calls, 2);
  assert.equal(policy.state.tools[key].totalMs, 400);

  const reloaded = new ToolPolicy(file);
  assert.equal(reloaded.predict(key), 0.75);
  const unknown = projectActionKey('Demo', 'lceda-pro.call', { path: 'eda.pcb_Drc.check' });
  assert.ok(reloaded.score(unknown) > reloaded.score(key), '未尝试动作应获得更高探索分');
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('REFL-03 账本：Brier skill、反思率、能量代理与持久化', () => {
  const rows = [
    { action: 'A', key: 'Demo|A', predictedP: 0.9, observed: 1, executed: true, costMs: 100 },
    { action: 'A', key: 'Demo|A', predictedP: 0.85, observed: 1, executed: true, costMs: 200 },
    { action: 'A', key: 'Demo|A', predictedP: 0.8, observed: 1, executed: true, costMs: 300 },
    { action: 'B', key: 'Demo|B', predictedP: 0.6, observed: 0, executed: true, costMs: 400 },
    { action: 'B', key: 'Demo|B', predictedP: 0.2, observed: 0, executed: true, costMs: 500 },
    { action: 'C', key: 'Demo|C', predictedP: 0.5, observed: null, executed: false, denied: true, costMs: 0 }
  ];
  const s = summarizeReflection(rows);
  assert.equal(s.samples, 5);
  assert.equal(s.successes, 3);
  assert.equal(s.failures, 2);
  assert.ok(s.brierSkill > 0.5, `brierSkill=${s.brierSkill}`);
  assert.ok(s.reflectionRate > 0, `reflectionRate=${s.reflectionRate}`);
  assert.equal(s.denied, 1);
  assert.equal(s.byAction.find((a) => a.action === 'A').calls, 3);
  assert.ok(s.verifiedPerSecond > 0);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-ledger-'));
  const ledger = new ReflectionLedger(path.join(tmp, 'reflection', 'demo.jsonl'));
  for (const row of rows) ledger.record(row);
  fs.writeFileSync(path.join(tmp, 'reflection', 'trace.jsonl'), JSON.stringify({ type: 'tool', observed: 1, tool: 'x' }) + '\n', 'utf8');
  const loaded = readReflection(path.join(tmp, 'reflection'));
  assert.equal(loaded.length, rows.length);
  assert.equal(ledger.summary().samples, 5);
  fs.rmSync(tmp, { recursive: true, force: true });
});
