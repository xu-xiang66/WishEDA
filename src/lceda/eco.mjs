import { LcedaCli, resolveProjectFile, findSessionForProject } from './cli.mjs';

function ecoCode(designator, field, to) {
  const safe = JSON.stringify({ designator, field, to });
  return `const args = ${safe};
const pages = await eda.dmt_Schematic.getAllSchematicPagesInfo();
for (const page of pages) {
  const tab = await eda.dmt_EditorControl.openDocument(page.uuid);
  const activated = await eda.dmt_EditorControl.activateDocument(tab);
  const ready = await eda.dmt_EditorControl.waitForDocumentReady(tab, 20000);
  if (!ready) continue;
  const comps = await eda.sch_PrimitiveComponent.getAll();
  const comp = comps.find((c) => c.getState_Designator() === args.designator);
  if (!comp) continue;
  const id = comp.getState_PrimitiveId();
  const before = comp.getState_OtherProperty();
  if (before[args.field] === args.to) {
    return { page: { name: page.name, uuid: page.uuid }, activated, componentId: id, changed: false, before, after: before, warnings: [] };
  }
  await eda.sch_PrimitiveComponent.modify(id, { otherProperty: { [args.field]: args.to } });
  const refreshed = await eda.sch_PrimitiveComponent.get(id);
  const after = refreshed.getState_OtherProperty();
  const warnings = [];
  const nextValue = String(after[args.field]);
  for (const key of ['LCSC Part Name', 'Description', 'Datasheet']) {
    const text = String(after[key] || '');
    if (text && !text.includes(nextValue)) {
      warnings.push(key + ' 与当前 Value(' + nextValue + ') 不一致，需人工确认是否换料号');
    }
  }
  return {
    page: { name: page.name, uuid: page.uuid },
    activated,
    componentId: id,
    changed: true,
    before,
    after,
    warnings
  };
}
throw new Error('未找到位号 ' + args.designator + '（已遍历 ' + pages.length + ' 个原理图页）');`;
}

export async function runEco(projectPath, opts = {}) {
  const cli = opts.cli || new LcedaCli(opts.bin || process.env.LCEDA_BIN || 'lceda-pro');
  const designator = opts.designator;
  const field = opts.field || 'Value';
  const to = opts.to;
  if (!designator || !to) throw new Error('runEco 需要 designator 与 to');
  let sessionId = opts.session || null;
  let opened = null;
  if (!sessionId) {
    const match = await findSessionForProject(cli, projectPath);
    if (match) sessionId = match.sessionId;
  }
  if (!sessionId) {
    opened = await cli.openProject(projectPath, { headless: opts.headless !== false, timeoutMs: opts.openTimeoutMs || 60000 });
    if (!opened.ok) {
      return { ok: false, stage: 'open', error: opened.json?.error || { message: opened.stderr || '打开工程失败' }, raw: opened };
    }
    sessionId = opened.json?.value?.sessionId || opened.json?.session;
  }
  if (!sessionId) return { ok: false, stage: 'open', error: { message: '未找到可用编辑器会话' }, raw: opened };
  const invoked = await cli.invoke(sessionId, ecoCode(designator, field, to), { timeoutMs: opts.timeoutMs || 120000 });
  const value = invoked.json?.value;
  if (!invoked.ok || !value) {
    return { ok: false, stage: 'invoke', sessionId, error: invoked.json?.error || { message: invoked.stderr || 'ECO 调用失败' }, raw: invoked };
  }
  return {
    ok: true,
    stage: 'done',
    sessionId,
    projectFile: resolveProjectFile(projectPath),
    designator,
    field,
    requested: to,
    page: value.page,
    componentId: value.componentId,
    changed: value.changed,
    before: value.before?.[field] ?? null,
    after: value.after?.[field] ?? null,
    beforeAll: value.before,
    afterAll: value.after,
    warnings: value.warnings || []
  };
}
