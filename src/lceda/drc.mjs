import { LcedaCli, resolveProjectFile, findSessionForProject } from './cli.mjs';

const DRC_CODE = `let pcbs = [];
for (let i = 0; i < 40; i++) {
  pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
  if (pcbs && pcbs.length) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!pcbs || !pcbs.length) throw new Error('工程内没有 PCB 文档（等待 20 秒后仍为空）');
const pcb = pcbs[0];
const tab = await eda.dmt_EditorControl.openDocument(pcb.uuid);
const ready = await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000);
if (!ready) throw new Error('PCB 文档未在 60 秒内就绪');
const result = await eda.pcb_Drc.checkDetailed({});
return { pcb: { name: pcb.name, uuid: pcb.uuid }, ready, result };`;

export async function runDrc(projectPath, opts = {}) {
  const cli = opts.cli || new LcedaCli(opts.bin || process.env.LCEDA_BIN || 'lceda-pro');
  let opened = null;
  let sessionId = opts.session || null;
  if (!sessionId) {
    const match = await findSessionForProject(cli, projectPath);
    if (match) sessionId = match.sessionId;
  }
  if (!sessionId) {
    opened = await cli.openProject(projectPath, { headless: opts.headless !== false, timeoutMs: opts.openTimeoutMs || 60000 });
    if (!opened.ok) {
      return {
        ok: false,
        stage: 'open',
        error: opened.json?.error || { message: opened.stderr || '打开工程失败' },
        projectFile: resolveProjectFile(projectPath),
        raw: opened
      };
    }
    sessionId = opened.json?.value?.sessionId || opened.json?.session;
  }
  if (!sessionId) {
    return { ok: false, stage: 'open', error: { message: '未找到可用编辑器会话' }, raw: opened };
  }
  const invoked = await cli.invoke(sessionId, DRC_CODE, { timeoutMs: opts.timeoutMs || 180000 });
  const value = invoked.json?.value;
  if (!invoked.ok || !value) {
    return {
      ok: false,
      stage: 'invoke',
      sessionId,
      error: invoked.json?.error || { message: invoked.stderr || 'DRC 调用失败' },
      raw: invoked
    };
  }
  const result = value.result || {};
  return {
    ok: result.state === 'passed',
    stage: 'done',
    sessionId,
    projectFile: resolveProjectFile(projectPath),
    pcb: value.pcb,
    state: result.state || 'unknown',
    totalCount: result.totalCount ?? null,
    violations: Array.isArray(result.violations) ? result.violations : [],
    checkedAt: result.checkedAt || null,
    result,
    raw: invoked
  };
}

export function summarizeDrc(drc) {
  if (!drc) return 'DRC：未运行';
  if (drc.stage !== 'done') return `DRC：失败（${drc.stage}）`;
  const v = drc.violations || [];
  const first = v[0]?.ruleName ? `；首条：${v[0].ruleName}` : '';
  return `DRC：${drc.state}，${drc.totalCount ?? v.length} 条${first}`;
}
