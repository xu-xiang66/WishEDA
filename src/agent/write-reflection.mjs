import path from 'node:path';
import { ReflectionLedger, ToolPolicy, projectScopedKey } from './reflection.mjs';

export function writeProbeAction(pcb) {
  return `write-probe:${String(pcb || 'unknown').trim() || 'unknown'}:move`;
}

/**
 * 把一次受控试移写成高层动作账本。
 * observed 只表示“试移能安全执行并回滚”，不表示“布局 DRC 一定通过”；
 * 布局风险单独记在 designRisk / drcMoved。
 */
export function recordWriteProbeReflection({
  rootDir,
  projectName,
  pcb,
  result = {},
  executed = true,
  costMs = 0,
  sourceUnchanged = true,
  error = null
}) {
  if (!rootDir) throw new Error('缺少 rootDir');
  const project = String(projectName || 'project');
  const action = writeProbeAction(pcb);
  const key = projectScopedKey(project, action);
  const policy = new ToolPolicy(path.resolve(rootDir, '.wisheda', 'tool-policy.json'));
  const predictedP = policy.predict(key);
  const blocked = result.stage === 'blocked';
  const ran = Boolean(executed) && !blocked;
  const ok = Boolean(result.ok) && Boolean(sourceUnchanged);
  const observed = ran ? (ok ? 1 : 0) : null;
  const ms = Math.max(0, Number(costMs) || 0);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safeName = project.replace(/[\\/:*?"<>|]+/g, '_');
  const ledgerRel = path.join('.wisheda', 'reflection', `${safeName}-write-${stamp}.jsonl`).replace(/\\/g, '/');
  const ledger = new ReflectionLedger(path.resolve(rootDir, ledgerRel));
  const row = ledger.record({
    taskId: `write-probe:${project}:${pcb || 'unknown'}:${stamp}`,
    step: 1,
    tool: 'write-probe',
    action,
    key,
    predictedP,
    observed,
    executed: ran,
    blocked,
    denied: false,
    ok,
    costMs: ms,
    brier: observed == null ? null : Math.round(((predictedP ?? 0.5) - observed) ** 2 * 10000) / 10000,
    sourceUnchanged: Boolean(sourceUnchanged),
    stage: result.stage || 'unknown',
    verdict: result.verdict || null,
    designRisk: Boolean(result.drcMoved && result.drcMoved.state !== 'passed'),
    drcBefore: result.drcBefore || null,
    drcMoved: result.drcMoved || null,
    drcRestored: result.drcRestored || null,
    error: error || (!sourceUnchanged ? '源工程 SHA256 在试移前后不一致' : (ok ? null : result.summary || '试移未安全完成'))
  });
  if (ran) policy.record(key, { ok, ms });
  return { row, summary: ledger.summary(), ledger: ledgerRel, action, key, predictedP };
}
