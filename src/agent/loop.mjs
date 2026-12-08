import { loadSkills, systemPrompt, toOpenAiTools } from './prompts.mjs';

const WRITE_RE = /(write|set(?=[A-Z_.-]|$)|modify|delete|remove|create|place|move|rename|launch|click|type|drag|scroll|save|export|sync|batch)/i;

export function isWriteTool(name, args = null) {
  if (String(name) === 'lceda-pro.call') {
    const path = String(args?.path || '');
    return WRITE_RE.test(path);
  }
  return WRITE_RE.test(String(name || ''));
}

function contentText(result) {
  if (!result) return '';
  if (typeof result === 'string') return result;
  const parts = [];
  if (Array.isArray(result.content)) {
    for (const c of result.content) {
      if (c?.type === 'text' && c.text) parts.push(c.text);
      else parts.push(JSON.stringify(c));
    }
  }
  if (result.structuredContent) parts.push(JSON.stringify(result.structuredContent));
  return parts.join('\n').slice(0, 12000) || JSON.stringify(result).slice(0, 12000);
}

export async function runAgent({
  wish,
  project,
  client,
  llm,
  maxSteps = 12,
  allowWrite = false,
  trace = null,
  skills = null
}) {
  if (!wish || !String(wish).trim()) throw new Error('缺少愿望文本');
  const loaded = skills || loadSkills();
  const mcpTools = await client.listTools();
  const toolMap = new Map(mcpTools.map((t) => [t.name, t]));
  const openAiTools = toOpenAiTools(mcpTools);
  const messages = [
    { role: 'system', content: systemPrompt({ project, skills: loaded, allowWrite }) },
    { role: 'user', content: String(wish).trim() }
  ];
  trace?.step({ type: 'start', wish: String(wish), project: project.name, tools: mcpTools.map((t) => t.name), allowWrite, maxSteps });

  let lastUsage = null;
  for (let step = 1; step <= maxSteps; step += 1) {
    const res = await llm({ messages, tools: openAiTools });
    const message = res?.message || res;
    lastUsage = res?.usage || lastUsage;
    const toolCalls = message?.tool_calls || [];
    messages.push({
      role: 'assistant',
      content: message?.content ?? null,
      ...(toolCalls.length ? { tool_calls: toolCalls } : {})
    });
    trace?.step({ type: 'llm', step, content: message?.content || '', toolCalls: toolCalls.map((t) => ({ id: t.id, name: t.function?.name, args: t.function?.arguments })) });

    if (!toolCalls.length) {
      const text = String(message?.content || '').trim();
      trace?.finish({ ok: true, steps: step, text });
      return { ok: true, text, steps: step, usage: lastUsage, messages };
    }

    for (const call of toolCalls) {
      const name = call?.function?.name;
      const id = call?.id || `call_${step}`;
      let args = {};
      let parseError = '';
      try {
        args = call?.function?.arguments ? JSON.parse(call.function.arguments) : {};
      } catch (e) {
        parseError = '参数不是合法 JSON：' + (e?.message || e);
      }

      let toolText;
      let ok = false;
      if (parseError) {
        toolText = parseError;
      } else if (!toolMap.has(name)) {
        toolText = `未知工具：${name}。可用工具：${[...toolMap.keys()].join(', ')}`;
      } else if (isWriteTool(name, args) && !allowWrite) {
        toolText = `写操作被拒绝：${name}。默认只读；如确需修改，请用户显式加 --allow-write。`;
        trace?.step({ type: 'tool-denied', step, name, args });
      } else {
        const started = Date.now();
        try {
          const result = await client.callTool(name, args);
          toolText = contentText(result);
          ok = true;
          trace?.step({ type: 'tool', step, name, args, ok, durationMs: Date.now() - started, result: toolText.slice(0, 4000) });
        } catch (e) {
          toolText = '工具执行失败：' + (e?.message || e);
          trace?.step({ type: 'tool', step, name, args, ok: false, durationMs: Date.now() - started, result: toolText });
        }
      }
      messages.push({ role: 'tool', tool_call_id: id, name, content: toolText || (ok ? 'ok' : '工具未返回内容') });
    }
  }

  const text = `达到最大步数 ${maxSteps}，任务未收敛。`;
  trace?.finish({ ok: false, steps: maxSteps, text });
  return { ok: false, text, steps: maxSteps, usage: lastUsage, messages };
}
