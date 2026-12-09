import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createViewerServer } from '../src/viewer/server.mjs';
import { saveSetup, publicSetup, readSetup } from '../src/viewer/setup.mjs';

function tmpRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-onboarding-'));
}

test('SETUP-01 保存 API 配置后，状态接口只暴露脱敏值', () => {
  const root = tmpRoot();
  const old = process.env.WISHEDA_CONFIG;
  process.env.WISHEDA_CONFIG = path.join(root, '.wisheda', 'config.json');
  try {
    const saved = saveSetup(root, {
      provider: 'local',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'qwen2.5:7b',
      apiKey: 'sk-test-secret-1234'
    });
    assert.equal(saved.ok, true);
    assert.equal(saved.configured, true);
    assert.equal(saved.apiKey, undefined);
    assert.equal(saved.apiKeyMasked, '••••1234');
    const raw = readSetup(root);
    assert.equal(raw.apiKey, 'sk-test-secret-1234');
    assert.ok(raw.file.endsWith('config.json'));
  } finally {
    if (old === undefined) delete process.env.WISHEDA_CONFIG;
    else process.env.WISHEDA_CONFIG = old;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('SETUP-02 跳过 API 也记录 onboardingDone，且不伪造 configured', () => {
  const root = tmpRoot();
  const old = process.env.WISHEDA_CONFIG;
  process.env.WISHEDA_CONFIG = path.join(root, '.wisheda', 'config.json');
  try {
    const saved = saveSetup(root, { skipped: true });
    assert.equal(saved.ok, true);
    assert.equal(saved.configured, false);
    assert.equal(saved.skipped, true);
    assert.equal(saved.onboardingDone, true);
    assert.equal(saved.provider, 'skip');
  } finally {
    if (old === undefined) delete process.env.WISHEDA_CONFIG;
    else process.env.WISHEDA_CONFIG = old;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('SETUP-03 静态服务器拒绝 .wisheda 与 work，不把 key/生成物当静态文件', async () => {
  const root = tmpRoot();
  fs.writeFileSync(path.join(root, 'index.html'), '<html>ok</html>');
  fs.mkdirSync(path.join(root, '.wisheda'), { recursive: true });
  fs.writeFileSync(path.join(root, '.wisheda', 'config.json'), '{"apiKey":"sk-must-not-serve"}');
  fs.mkdirSync(path.join(root, 'work'), { recursive: true });
  fs.writeFileSync(path.join(root, 'work', 'x.txt'), 'must not serve');

  const server = createViewerServer(root, {});
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(health.status, 200);
    const setup = await fetch(`http://127.0.0.1:${port}/api/setup/status`);
    assert.equal(setup.status, 200);
    const setupText = await setup.text();
    assert.ok(!setupText.includes('sk-must-not-serve'));
    assert.ok(setupText.includes('providers'));

    const config = await fetch(`http://127.0.0.1:${port}/.wisheda/config.json`);
    assert.equal(config.status, 403);
    const work = await fetch(`http://127.0.0.1:${port}/work/x.txt`);
    assert.equal(work.status, 403);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});
