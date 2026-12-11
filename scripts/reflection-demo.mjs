import fs from 'node:fs';
import path from 'node:path';
import { ReflectionLedger, ToolPolicy, projectActionKey } from '../src/agent/reflection.mjs';

const outDir = path.resolve(process.argv[2] || 'reports/v0.16.0-reflection');
fs.mkdirSync(outDir, { recursive: true });
const ledgerFile = path.join(outDir, 'demo-ledger.jsonl');
const policyFile = path.join(outDir, 'demo-policy.json');
for (const f of [ledgerFile, policyFile]) if (fs.existsSync(f)) fs.rmSync(f);

const ledger = new ReflectionLedger(ledgerFile);
const policy = new ToolPolicy(policyFile);
const projectName = 'WishEDA Reflection Demo';

function call(step, action, args, { ok = true, ms = 100, executed = true, denied = false } = {}) {
  const name = action.startsWith('lceda-pro.call:') ? 'lceda-pro.call' : action;
  const pathArg = action.startsWith('lceda-pro.call:') ? { path: action.slice('lceda-pro.call:'.length) } : args;
  const key = projectActionKey(projectName, name, pathArg);
  const predictedP = policy.predict(key);
  ledger.record({
    taskId: 'demo',
    step,
    tool: name,
    action,
    key,
    predictedP,
    observed: executed ? (ok ? 1 : 0) : null,
    executed,
    denied,
    ok,
    costMs: executed ? ms : 0,
    brier: executed ? Math.round(((predictedP) - (ok ? 1 : 0)) ** 2 * 10000) / 10000 : null,
    error: ok ? null : 'demo failure'
  });
  if (executed) policy.record(key, { ok, ms });
}

// 同一 DRC 动作：两次成功 -> 一次失败 -> 下一次降先验后成功。
call(1, 'lceda-pro.call:eda.pcb_Drc.checkDetailed', {}, { ok: true, ms: 820 });
call(2, 'lceda-pro.call:eda.pcb_Drc.checkDetailed', {}, { ok: true, ms: 790 });
call(3, 'lceda-pro.call:eda.pcb_Drc.checkDetailed', {}, { ok: false, ms: 900 });
call(4, 'lceda-pro.call:eda.pcb_Drc.checkDetailed', {}, { ok: true, ms: 880 });
// 只读文件动作。
call(5, 'file.read', { path: 'Demo.eprj3' }, { ok: true, ms: 12 });
// 写动作被门禁拒绝：进入账本，但不进入工具成功率。
call(6, 'demo_write', {}, { executed: false, denied: true, ok: false });

const summary = ledger.summary();
fs.writeFileSync(path.join(outDir, 'demo-summary.json'), JSON.stringify({ summary, policy: policy.snapshot() }, null, 2), 'utf8');
console.log(JSON.stringify({ ledger: ledgerFile, policy: policyFile, summary }, null, 2));
