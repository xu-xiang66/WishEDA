import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LcedaCli, resolveProjectFile } from '../src/lceda/cli.mjs';
import { runDrc, summarizeDrc } from '../src/lceda/drc.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-lceda.mjs');
const fixture = path.join(here, 'fixtures', 'demo-board');

test('TC-07 DRC 适配：使用假 CLI 返回结构化检查结果', async () => {
  const cli = new LcedaCli(process.execPath, { binArgs: [fake], timeoutMs: 5000 });
  const result = await runDrc(fixture, { cli });
  assert.equal(result.stage, 'done');
  assert.equal(result.ok, true);
  assert.equal(result.state, 'passed');
  assert.equal(result.totalCount, 0);
  assert.equal(result.pcb.name, 'PCB1');
  assert.match(summarizeDrc(result), /passed/);
});

test('TC-07b 工程目录会解析到 .eprj3 索引文件', () => {
  const resolved = resolveProjectFile(fixture);
  assert.equal(path.basename(resolved), 'DemoBoard.eprj3');
});

test('TC-07c 多 PCB 工程必须能指定目标板，未知板明确失败', async () => {
  const cli = new LcedaCli(process.execPath, { binArgs: [fake], timeoutMs: 5000 });
  const chosen = await runDrc(fixture, { cli, pcb: 'PCB4' });
  assert.equal(chosen.stage, 'done');
  assert.equal(chosen.pcb.name, 'PCB4');

  const missing = await runDrc(fixture, { cli, pcb: 'NOPE' });
  assert.equal(missing.stage, 'invoke');
  assert.match(missing.error.message, /未找到指定 PCB/);
  assert.match(summarizeDrc(missing), /NOPE/);
});
