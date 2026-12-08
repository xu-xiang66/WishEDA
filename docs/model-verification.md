# WishEDA 模型接入实测记录

## 结论

2026-12-09 00:51（UTC+8），用真实模型跑通一次只读 Agent 任务：模型调用成功，真实执行嘉立创EDA DRC，返回 `PCB4 / passed / 0`。不是 mock，也不是只发一条聊天请求。

## 接入对象

| 项 | 值 |
|---|---|
| 模型 ID | `qwen4-35b-a3b-ud-iq3_xxs` |
| 模型 | Qwen4-35B-A3B UD IQ3_XXS |
| 接口 | OpenAI 兼容 Chat Completions |
| 测试时服务上下文 | 65536 tokens |
| 并发槽 | 2 |
| 采样温度 | 0.2（`src/agent/llm.mjs` 默认） |
| 临时接入地址/密钥 | 不写入仓库；测试后已清除 |

## 测试样例

愿望：

```text
当前工程已打开，sessionId=<EDA_SESSION_ID>。不要调用 help 或 discover，不要修改文件；只直接调用一次 lceda-pro.call，path=invoke，input.session 使用该 sessionId，input.code 使用下面代码，然后返回结果：const pcbs=await eda.dmt_Pcb.getAllPcbsInfo(); const pcb=pcbs.find(p=>String(p.name)==="PCB4"); const tab=await eda.dmt_EditorControl.openDocument(pcb.uuid); await eda.dmt_EditorControl.waitForDocumentReady(tab,60000); const result=await eda.pcb_Drc.checkDetailed({}); return {pcb:pcb.name,state:result.state,totalCount:result.totalCount};
```

预期结果：

- Agent 返回 `ok=true`，步数不超过 10。
- 工具调用成功，`pcb=PCB4`。
- 本次 DRC 为 `state=passed`，`totalCount=0`。
- 不执行任何写操作。

实际结果：

```json
{
  "ok": true,
  "steps": 2,
  "pcb": "PCB4",
  "state": "passed",
  "totalCount": 0
}
```

模型最终回答：

```text
调用成功，结果如下（本次运行，非缓存）：
- PCB：PCB4
- DRC 状态：passed
- 问题总数：0
结论：PCB4 本次 DRC 检查通过，未发现任何问题。
```

## 复现命令

先确认 EDA CLI 已连接，并取得当前工程的 session：

```powershell
node bin/wisheda.mjs doctor
node bin/wisheda.mjs mcp-call lceda-pro.call --args '{"path":"session.list","input":{}}'
```

把下面的端点、密钥、模型名和 `<EDA_SESSION_ID>` 换成自己的；不要把真实密钥写入仓库：

```powershell
$env:OPENAI_BASE_URL="<OpenAI-compatible-endpoint>/v1"
$env:OPENAI_API_KEY="<redacted>"
$env:OPENAI_MODEL="qwen4-35b-a3b-ud-iq3_xxs"
$env:AGENT_MAX_STEPS="10"

node bin/wisheda.mjs ask "当前工程已打开，sessionId=<EDA_SESSION_ID>。不要调用 help 或 discover，不要修改文件；只直接调用一次 lceda-pro.call，path=invoke，input.session 使用该 sessionId，input.code 使用下面代码，然后返回结果：const pcbs=await eda.dmt_Pcb.getAllPcbsInfo(); const pcb=pcbs.find(p=>String(p.name)===\"PCB4\"); const tab=await eda.dmt_EditorControl.openDocument(pcb.uuid); await eda.dmt_EditorControl.waitForDocumentReady(tab,60000); const result=await eda.pcb_Drc.checkDetailed({}); return {pcb:pcb.name,state:result.state,totalCount:result.totalCount};" --project ".staging/WishEDA Product 20261208" --json
```

## 证据

- 脱敏运行轨迹：`docs/evidence/model-run-20261209.jsonl`
- 记录中的 session ID 已替换为 `<EDA_SESSION_ID>`。
- 记录中没有 API Key、临时端点、本机绝对路径。

## 边界

- 这是只读 DRC 验证，不代表已经打样或量产。
- `productionReady` 仍为 `false`。
- 模型输出可能随版本/采样变化；验收以 `ok`、`steps`、真实工具返回和 DRC 结果为准。
