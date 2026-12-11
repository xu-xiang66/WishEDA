import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runAgent, isWriteTool } from '../src/agent/loop.mjs';
import { ReflectionLedger, ToolPolicy, readReflection } from '../src/agent/reflection.mjs';

const project = {
  name: 'Demo',
  indexPath: 'Demo.eprj3',
  stats: { schematics: 1, pcbs: 1, panels: 0, records: 8, components: 4, warnings: 0 }
};

const tools = [
  { name: 'demo_read', description: 'read', inputSchema: { type: 'object', properties: {} } },
  { name: 'demo_write', description: 'write', inputSchema: { type: 'object', properties: {} } }
];

function fakeClient(calls) {
  return {
    async listTools() { return tools; },
    async callTool(name, args) {
      calls.push({ name, args });
      return { content: [{ type: 'text', text: '{"ok":true,"value":42}' }] };
    }
  };
}

test('TC-06 Agent 循环：调用只读工具后收敛', async () => {
  const calls = [];
  const replies = [
    { message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'demo_read', arguments: '{"path":"Demo.eprj3"}' } }] } },
    { message: { role: 'assistant', content: '体检完成：读到 4 个元件。' } }
  ];
  let i = 0;
  const llm = async ({ tools: t }) => {
    assert.equal(t.length, 2);
    return replies[i++];
  };
  const r = await runAgent({ wish: '体检', project, client: fakeClient(calls), llm, trace: null });
  assert.equal(r.ok, true);
  assert.equal(r.steps, 2);
  assert.match(r.text, /体检完成/);
  assert.deepEqual(calls, [{ name: 'demo_read', args: { path: 'Demo.eprj3' } }]);
});

test('TC-06b 写工具默认拒绝，不落到工具', async () => {
  const calls = [];
  const replies = [
    { message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'demo_write', arguments: '{}' } }] } },
    { message: { role: 'assistant', content: '未修改。' } }
  ];
  let i = 0;
  const llm = async () => replies[i++];
  const r = await runAgent({ wish: '改电阻', project, client: fakeClient(calls), llm, trace: null, allowWrite: false });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 0);
  const toolMsg = r.messages.find((m) => m.role === 'tool');
  assert.match(toolMsg.content, /写操作被拒绝/);
});

test('TC-06c 写工具显式放行后执行', async () => {
  const calls = [];
  const replies = [
    { message: { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'demo_write', arguments: '{"value":"330R"}' } }] } },
    { message: { role: 'assistant', content: '已改并读回。' } }
  ];
  let i = 0;
  const llm = async () => replies[i++];
  const r = await runAgent({ wish: '改电阻', project, client: fakeClient(calls), llm, trace: null, allowWrite: true });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].args.value, '330R');
  assert.equal(isWriteTool('demo_read'), false);
  assert.equal(isWriteTool('demo_write'), true);
  assert.equal(isWriteTool('lceda-pro.call', { path: 'project.save' }), true);
  assert.equal(isWriteTool('lceda-pro.call', { path: 'doc.api' }), false);
  assert.equal(isWriteTool('lceda-pro.call', { path: 'pcb.document.setProperty' }), true);
});

test('TC-06d Agent 循环：成功/失败都写入反思账本并更新工具先验', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-agent-refl-'));
  const ledger = new ReflectionLedger(path.join(tmp, 'reflection', 'demo.jsonl'));
  const policy = new ToolPolicy(path.join(tmp, 'tool-policy.json'));
  let n = 0;
  const client = {
    async listTools() { return tools; },
    async callTool() {
      n += 1;
      if (n === 2) throw new Error('模拟工具失败');
      return { content: [{ type: 'text', text: '{"ok":true}' }] };
    }
  };
  const replies = [
    {
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'c1', type: 'function', function: { name: 'demo_read', arguments: '{}' } },
          { id: 'c2', type: 'function', function: { name: 'demo_read', arguments: '{}' } }
        ]
      }
    },
    { message: { role: 'assistant', content: '两次都试过了。' } }
  ];
  let i = 0;
  const r = await runAgent({
    wish: '连读两次',
    project,
    client,
    llm: async () => replies[i++],
    ledger,
    policy,
    taskId: 'TC-06d'
  });
  assert.equal(r.ok, true);
  assert.equal(r.reflection.samples, 2);
  assert.equal(r.reflection.successes, 1);
  assert.equal(r.reflection.failures, 1);
  assert.equal(r.reflection.byAction[0].calls, 2);
  assert.equal(readReflection(path.join(tmp, 'reflection')).length, 2);
  const key = 'Demo|demo_read';
  assert.equal(policy.state.tools[key].calls, 2);
  assert.equal(policy.state.tools[key].successes, 1);
  fs.rmSync(tmp, { recursive: true, force: true });
});
