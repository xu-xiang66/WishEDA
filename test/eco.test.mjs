import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LcedaCli } from '../src/lceda/cli.mjs';
import { runEco } from '../src/lceda/eco.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-lceda.mjs');
const fixture = path.join(here, 'fixtures', 'demo-board');

test('TC-08 ECO 适配：改值、读回、返回元数据告警', async () => {
  const cli = new LcedaCli(process.execPath, { binArgs: [fake], timeoutMs: 5000 });
  const result = await runEco(fixture, { cli, designator: 'C1', to: '2nF' });
  assert.equal(result.stage, 'done');
  assert.equal(result.ok, true);
  assert.equal(result.before, '1nF');
  assert.equal(result.after, '2nF');
  assert.equal(result.changed, true);
  assert.equal(result.warnings.length, 1);
});
