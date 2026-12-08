import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProject } from '../src/lceda/project.mjs';
import { runDfm, summarizeFindings } from '../src/rules/dfm.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'demo-board');

test('TC-02 DFM 规则：缺封装、缺 BOM 字段、测试点不误报', () => {
  const p = readProject(fixture);
  const findings = runDfm(p);
  const byId = (id) => findings.filter((f) => f.id === id);

  assert.equal(byId('DFM012').length, 1, 'C1 缺封装应只报一次');
  assert.equal(byId('DFM012')[0].severity, 'high');
  assert.equal(byId('DFM013').length, 2, 'R1/TP1 缺 BOM 字段；C1 的料号完整');
  assert.equal(byId('DFM020').length, 0, '有 TP1，不应报无测试点');
  assert.equal(byId('DFM010').length, 0, '原理图与 PCB 同名元件不算重复');

  const counts = summarizeFindings(findings);
  assert.equal(counts.high, 1);
  assert.equal(counts.medium, 2);
  assert.equal(findings[0].severity, 'high');
});
