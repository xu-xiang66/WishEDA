import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpStdioClient } from '../src/lceda/mcp-client.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-mcp-server.mjs');

test('TC-04 MCP 客户端：initialize / tools/list / tools/call', async () => {
  const client = new McpStdioClient(process.execPath, [fake], { timeoutMs: 5000 });
  try {
    await client.start();
    const tools = await client.listTools();
    assert.equal(tools.length, 2);
    assert.deepEqual(tools.map((t) => t.name).sort(), ['demo_read', 'demo_write']);

    const r = await client.callTool('demo_read', { key: 'x' });
    const text = r?.content?.[0]?.text || '';
    assert.ok(text.includes('"tool":"demo_read"'));
    assert.ok(text.includes('"key":"x"'));

    await assert.rejects(() => client.callTool('demo_nope', {}), /unknown tool/);
  } finally {
    client.close();
  }
});
