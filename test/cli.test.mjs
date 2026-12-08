import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { LcedaCli } from '../src/lceda/cli.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-lceda.mjs');
const execFileAsync = promisify(execFile);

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

test('TC-05b CLI --help 版本必须与 package.json 一致', async () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(here, '..', 'package.json'), 'utf8'));
  const { stdout } = await execFileAsync(process.execPath, [path.join(here, '..', 'bin', 'wisheda.mjs'), '--help']);
  assert.match(stdout, new RegExp(`^WishEDA ${pkg.version.replaceAll('.', '\\.')}\\b`));
});

test('TC-05c doctor 在 CLI 不存在时不得误报 connected', async () => {
  const cli = new LcedaCli('definitely-not-a-real-lceda-binary', { timeoutMs: 3000 });
  const doctor = await cli.doctor();
  assert.equal(doctor.ok, false);
  assert.equal(doctor.connected, false);
  assert.equal(doctor.json, null);
});
