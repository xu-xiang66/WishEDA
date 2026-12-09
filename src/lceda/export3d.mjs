import fs from 'node:fs';
import path from 'node:path';
import { LcedaCli, resolveProjectFile, findSessionForProject } from './cli.mjs';

function exportCode(outFile, format, pcbTarget = '') {
  const target = JSON.stringify(String(pcbTarget || ''));
  return `try { await eda.dmt_Project.waitForReady(); } catch (_e) {}
let pcbs = [];
for (let i = 0; i < 40; i++) {
  pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
  if (pcbs && pcbs.length) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!pcbs || !pcbs.length) throw new Error('工程内没有 PCB 文档');
const target = ${target};
const pcb = target
  ? pcbs.find((p) => String(p.name) === target || String(p.uuid) === target)
  : pcbs[0];
if (!pcb) throw new Error('未找到指定 PCB：' + target + '；可选：' + pcbs.map((p) => p.name).join(', '));
const tab = await eda.dmt_EditorControl.openDocument(pcb.uuid);
const ready = await eda.dmt_EditorControl.waitForDocumentReady(tab, 60000);
if (!ready) throw new Error('PCB 文档未在 60 秒内就绪');
const layers = await eda.pcb_Layer.getAllLayers();
const copper = (layers || []).filter((l) => l.type === 'SIGNAL' && l.layerStatus !== 0).length;
const file = await eda.pcb_ManufactureData.get3DFile(
  'wisheda-board',
  '${format}',
  ['Component Model', 'Via', 'Silkscreen', 'Wire In Signal Layer'],
  'Outfit',
  true
);
if (!file) throw new Error('get3DFile 返回空');
const saved = await eda.sys_FileSystem.saveFileToFileSystem('${outFile.replace(/\\/g, '/')}', file);
return {
  pcb: { name: pcb.name, uuid: pcb.uuid },
  ready,
  copperLayers: copper,
  file: { name: file.name || null, size: file.size || null, type: file.type || null },
  saved
};`;
}

export async function export3d(projectPath, opts = {}) {
  const cli = opts.cli || new LcedaCli(opts.bin || process.env.LCEDA_BIN || 'lceda-pro');
  const outFile = path.resolve(opts.zipFile || path.join(process.cwd(), 'viewer', 'board.zip'));
  const format = (opts.format || 'obj').toLowerCase();
  if (!['obj', 'step'].includes(format)) {
    return { ok: false, stage: 'args', error: { message: 'format 只支持 obj / step' } };
  }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  let sessionId = opts.session || null;
  if (!sessionId) {
    const match = await findSessionForProject(cli, projectPath);
    // 只复用存活会话；closed 会话会直接 invoke 失败。
    if (match?.status === 'alive') sessionId = match.sessionId;
  }
  if (!sessionId) {
    const opened = await cli.openProject(projectPath, { headless: true, timeoutMs: 60000 });
    if (!opened.ok) {
      return { ok: false, stage: 'open', error: opened.json?.error || { message: opened.stderr || '打开工程失败' }, raw: opened };
    }
    sessionId = opened.json?.value?.sessionId || opened.json?.session || null;
  }
  if (!sessionId) return { ok: false, stage: 'open', error: { message: '未找到可用编辑器会话' } };

  const before = fs.existsSync(outFile) ? fs.statSync(outFile).mtimeMs : 0;
  const invoked = await cli.invoke(sessionId, exportCode(outFile, format, opts.pcb), { timeoutMs: opts.timeoutMs || 300000 });
  const value = invoked.json?.value;
  if (!invoked.ok || !value) {
    return {
      ok: false,
      stage: 'invoke',
      sessionId,
      projectFile: resolveProjectFile(projectPath),
      error: invoked.json?.error || { message: invoked.stderr || '3D 导出失败' },
      raw: invoked
    };
  }
  const exists = fs.existsSync(outFile);
  const st = exists ? fs.statSync(outFile) : null;
  const changed = !!st && (!before || st.mtimeMs > before);
  return {
    ok: !!value.saved && exists && st.size > 0,
    stage: 'done',
    sessionId,
    projectFile: resolveProjectFile(projectPath),
    outFile,
    zipFile: outFile,
    format,
    pcb: value.pcb,
    ready: value.ready,
    copperLayers: value.copperLayers,
    file: value.file,
    saved: value.saved,
    bytes: st?.size ?? 0,
    changed,
    raw: invoked
  };
}
