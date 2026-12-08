#!/usr/bin/env node
// 假 MCP 服务：只用于单元测试协议，不连接真实 EDA。
import readline from 'node:readline';

const slow = process.argv.includes('--slow');
const tools = [
  {
    name: 'demo_read',
    description: 'Read a demo value',
    inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] }
  },
  {
    name: 'demo_write',
    description: 'Write a demo value',
    inputSchema: { type: 'object', properties: { key: { type: 'string' }, value: { type: 'string' } }, required: ['key', 'value'] }
  }
];

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const s = line.trim();
  if (!s) return;
  let msg;
  try { msg = JSON.parse(s); } catch (_e) { return; }
  if (msg.method === 'notifications/initialized') return;
  const reply = (result) => {
    const payload = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
    const write = () => process.stdout.write(payload + '\n');
    slow ? setTimeout(write, 800) : write();
  };
  if (msg.method === 'initialize') {
    reply({
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'fake-mcp', version: '0.1.0' }
    });
  } else if (msg.method === 'tools/list') {
    reply({ tools });
  } else if (msg.method === 'tools/call') {
    const name = msg.params?.name;
    if (!tools.some((t) => t.name === name)) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'unknown tool ' + name } }) + '\n');
      return;
    }
    reply({
      content: [{ type: 'text', text: JSON.stringify({ ok: true, tool: name, args: msg.params?.arguments || {} }) }]
    });
  } else if (msg.id != null) {
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'method not found' } }) + '\n');
  }
});
