import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
});
