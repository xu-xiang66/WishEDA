import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { LcedaCli, resolveProjectFile } from '../src/lceda/cli.mjs';
import { readProject } from '../src/lceda/project.mjs';
import { runAgent } from '../src/agent/loop.mjs';
import { ReflectionLedger, ToolPolicy } from '../src/agent/reflection.mjs';
import { Trace } from '../src/agent/trace.mjs';

const projectArg = process.argv[2] || '.staging/WishEDA Context 20261209';
const pcbName = process.argv[3] || 'PCB4';
const outDir = path.resolve(process.argv[4] || 'reports/v0.16.0-real-eda');
fs.mkdirSync(outDir, { recursive: true });
const projectFile = resolveProjectFile(projectArg);
const project = readProject(projectArg, { pcb: pcbName });
const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const before = hash(projectFile);

const cli = new LcedaCli(process.env.LCEDA_BIN || 'lceda-pro');
const sessions = await cli.listSessions();
const alive = (sessions.sessions || []).filter((s) => s.status === 'alive');
const session = alive.find((s) => String(s.path || '').toLowerCase() === String(projectFile).toLowerCase())
  || alive[alive.length - 1];
if (!session) throw new Error('没有 alive 的嘉立创EDA会话；先打开工程');

const code = [
  'const pcbs=await eda.dmt_Pcb.getAllPcbsInfo();',
  `const pcb=pcbs.find(p=>String(p.name)==='${pcbName}');`,
  `if(!pcb) throw new Error('找不到 ${pcbName}，可选：'+pcbs.map(p=>p.name).join(','));`,
  'const tab=await eda.dmt_EditorControl.openDocument(pcb.uuid);',
  'await eda.dmt_EditorControl.waitForDocumentReady(tab,60000);',
  'const r=await eda.pcb_Drc.checkDetailed({});',
  'return {pcb:pcb.name,state:r.state,totalCount:r.totalCount,failedItems:r.failedItems,violations:(r.violations||[]).slice(0,20)};'
].join(' ');

const ledgerFile = path.join(outDir, 'real-ledger.jsonl');
const policyFile = path.join(outDir, 'real-policy.json');
const traceFile = path.join(outDir, 'real-trace.jsonl');
for (const f of [ledgerFile, policyFile, traceFile]) if (fs.existsSync(f)) fs.rmSync(f);
const ledger = new ReflectionLedger(ledgerFile);
const policy = new ToolPolicy(policyFile);
const trace = new Trace(traceFile);

const client = cli.startMcp();
let step = 0;
const replies = [
  {
    message: {
      role: 'assistant',
      content: '先跑一次真实 DRC。',
      tool_calls: [{
        id: 'real_drc_1',
        type: 'function',
        function: {
          name: 'lceda-pro.call',
          arguments: JSON.stringify({
            path: 'invoke',
            input: { session: session.sessionId, timeout: 180000, code }
          })
        }
      }]
    }
  },
  { message: { role: 'assistant', content: '真实 DRC 已返回，账本已记录。' } }
];
const llm = async () => replies[step++];
let result;
try {
  await client.start();
  result = await runAgent({
    wish: `对 ${project.name} 的 ${pcbName} 跑一次真实 DRC，记录预测、实际结果与耗时。`,
    project,
    client,
    llm,
    maxSteps: 3,
    allowWrite: false,
    trace,
    ledger,
    policy,
    taskId: 'v0.16.0-real-eda'
  });
} finally {
  client.close();
}

const after = hash(projectFile);
const out = {
  ok: Boolean(result.ok),
  sessionId: session.sessionId,
  project: project.name,
  pcb: pcbName,
  sourceSha256Before: before,
  sourceSha256After: after,
  sourceUnchanged: before === after,
  text: result.text,
  reflection: result.reflection,
  policy: policy.snapshot(),
  ledger: ledger.file,
  trace: trace.file
};
fs.writeFileSync(path.join(outDir, 'real-summary.json'), JSON.stringify(out, null, 2), 'utf8');
console.log(JSON.stringify(out, null, 2));
