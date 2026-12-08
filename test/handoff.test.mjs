import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';
import { readProject } from '../src/lceda/project.mjs';
import { checkHandoff, renderHandoff } from '../src/handoff/check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'demo-board');

test('TC-09 交付核对：缺 Gerber/BOM/坐标时给出阻断项', () => {
  const project = readProject(fixture);
  const result = checkHandoff(project);
  assert.equal(result.ok, false);
  assert.equal(result.findings.some((f) => f.id === 'HND001'), true);
  assert.equal(result.findings.some((f) => f.id === 'HND002'), true);
  assert.equal(result.findings.some((f) => f.id === 'HND003'), true);
  assert.match(renderHandoff(result), /交付核对报告/);
  assert.ok(!renderHandoff(result).includes(fixture), '交接报告不得写入本机绝对工程路径');
});

test('TC-09b 真实导出包：Gerber ZIP + BOM/坐标 xlsx 能核对位号', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-handoff-'));
  try {
    const project = readProject(fixture);
    fs.writeFileSync(path.join(dir, 'Board_Gerber.zip'), Buffer.from(zipSync({
      'Gerber_TopLayer.GTL': strToU8('G04*'),
      'Drill_PTH_Through.DRL': strToU8('M48\n%')
    })));
    const strings = project.components
      .map((c) => `<si><t>${c.designator}</t></si>`)
      .join('');
    const xlsx = () => Buffer.from(zipSync({
      'xl/sharedStrings.xml': strToU8(`<sst>${strings}</sst>`),
      'xl/worksheets/sheet1.xml': strToU8('<worksheet><sheetData/></worksheet>')
    }));
    fs.writeFileSync(path.join(dir, 'Board_BOM.xlsx'), xlsx());
    fs.writeFileSync(path.join(dir, 'Board_坐标.xlsx'), xlsx());

    const result = checkHandoff(project, { dir });
    assert.equal(result.ok, true, JSON.stringify(result.findings));
    assert.equal(result.artifacts.gerbers.length, 1);
    assert.equal(result.artifacts.boms.length, 1);
    assert.equal(result.artifacts.positions.length, 1);
    assert.match(renderHandoff(result), /交付包齐套/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
