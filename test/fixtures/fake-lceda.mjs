#!/usr/bin/env node
// 假 CLI：只用于单元测试，不连接任何真实 EDA。
const args = process.argv.slice(2);
const cmd = args[0] || '';

if (cmd === 'doctor') {
  console.log(JSON.stringify({ ok: true, connected: true, endpoint: 'fake-lceda', mode: 'test' }));
} else if (cmd === 'open') {
  console.log(JSON.stringify({ ok: true, session: 'fake-session-001', value: { sessionId: 'fake-session-001' }, path: args[2] || '' }));
} else if (cmd === 'invoke') {
  const codeIndex = args.indexOf('--code');
  const code = codeIndex >= 0 ? args[codeIndex + 1] : '';
  if (code.includes('pcb_Drc.checkDetailed')) {
    const targetMatch = code.match(/const target = ("(?:[^"\\]|\\.)*");/);
    const target = targetMatch ? JSON.parse(targetMatch[1]) : '';
    if (target === 'NOPE') {
      console.log(JSON.stringify({
        ok: false,
        session: args[2] || '',
        error: { message: '未找到指定 PCB：NOPE；可选：PCB1, PCB4' }
      }));
    } else {
      const name = target || 'PCB1';
      console.log(JSON.stringify({
        ok: true,
        session: args[2] || '',
        value: {
          pcb: { name, uuid: name === 'PCB4' ? 'pcb-4' : 'pcb-1' },
          ready: true,
          result: { state: 'passed', totalCount: 0, failedItems: 0, violations: [], checkedAt: 1 }
        }
      }));
    }
  } else if (code.includes('sch_PrimitiveComponent.modify')) {
    console.log(JSON.stringify({
      ok: true,
      session: args[2] || '',
      value: {
        page: { name: 'P1', uuid: 'page-1' },
        componentId: 'comp-1',
        changed: true,
        before: { Value: '1nF', 'LCSC Part Name': '1nF' },
        after: { Value: '2nF', 'LCSC Part Name': '1nF' },
        warnings: ['LCSC Part Name 与当前 Value(2nF) 不一致，需人工确认是否换料号']
      }
    }));
  } else {
    console.log(JSON.stringify({ ok: true, session: args[2] || '', code, result: 'fake-ok' }));
  }
} else if (cmd === 'session' && args[1] === 'list') {
  console.log(JSON.stringify({ ok: true, value: [] }));
} else if (cmd === '--help' || cmd === 'help') {
  console.log('fake lceda-pro: doctor | open | invoke | session list | --mcp stdio');
} else {
  console.error('unknown fake command: ' + cmd);
  process.exit(2);
}
