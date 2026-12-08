import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LcedaCli } from '../src/lceda/cli.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-lceda.mjs');

test('TC-05 CLI 适配：doctor/open/invoke 返回契约', async () => {
  const cli = new LcedaCli(process.execPath, { binArgs: [fake], timeoutMs: 5000 });

  const doctor = await cli.doctor();
  assert.equal(doctor.ok, true);
  assert.equal(doctor.json.endpoint, 'fake-lceda');

  const open = await cli.openProject('D:/Projects/DemoBoard', { headless: true });
  assert.equal(open.ok, true);
  assert.equal(open.json.session, 'fake-session-001');

  const invoke = await cli.invoke('fake-session-001', 'return 1+1');
  assert.equal(invoke.ok, true);
  assert.equal(invoke.json.result, 'fake-ok');
});
