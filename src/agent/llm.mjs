export async function chat({ baseUrl, apiKey, model, messages, tools, timeoutMs = 120000, maxTokens, chatTemplateKwargs, responseFormat }) {
  const url = `${String(baseUrl).replace(/\/+$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = {
      model,
      messages,
      temperature: 0.2
    };
    if (maxTokens) body.max_tokens = maxTokens;
    if (chatTemplateKwargs) body.chat_template_kwargs = chatTemplateKwargs;
    if (responseFormat) body.response_format = responseFormat;
    if (Array.isArray(tools) && tools.length) {
      body.tools = tools;
      body.tool_choice = 'auto';
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}: ${text.slice(0, 500)}`);
    let json;
    try { json = JSON.parse(text); } catch (_e) { throw new Error('LLM 返回非 JSON：' + text.slice(0, 300)); }
    const message = json?.choices?.[0]?.message;
    if (!message) throw new Error('LLM 返回缺少 choices[0].message');
    return { message, usage: json.usage || null, raw: json };
  } finally {
    clearTimeout(timer);
  }
}
