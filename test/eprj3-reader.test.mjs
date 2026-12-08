import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readProject, parseRecord, projectBrief } from '../src/lceda/project.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = path.join(here, 'fixtures', 'demo-board');

test('TC-01 .eprj3 工程读取：文档、元件去重、统计', () => {
  const p = readProject(fixture);
  assert.equal(p.name, 'DemoBoard');
  assert.equal(p.stats.schematics, 1);
  assert.equal(p.stats.pcbs, 1);
  assert.equal(p.stats.components, 4);
  assert.equal(p.stats.componentRecords, 8);
  assert.equal(p.duplicates.length, 0);
  assert.equal(p.warnings.length, 0);
  assert.ok(projectBrief(p).includes('原理图 1'));
});

test('TC-01b 记录解析兼容裸 JSON、|| 分隔、坏行', () => {
  assert.equal(parseRecord('{"type":"COMPONENT","designator":"R1"}').designator, 'R1');
  assert.equal(parseRecord('HEADER||{"type":"WIRE","net":"GND"}|').net, 'GND');
  assert.equal(parseRecord('not json'), null);
});
