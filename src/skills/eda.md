# 嘉立创EDA专业版工具配方

这是 WishEDA 工程 Agent 的“专业工具优先”技能。不要自研 EDA，也不要先 `help`/`discover` 猜命令；下面是已在 4.1.126 实机验证的调用路径。只有配方不适用时，才用 `lceda-pro.help` 或 `lceda-pro.discover`。

## 元工具

MCP 只暴露三个元工具：

- `lceda-pro.help`：查看命令树；`{"path":"invoke"}` 可看参数。
- `lceda-pro.discover`：按关键词找命令；不确定时才用。
- `lceda-pro.call`：执行命令。`path` 是命令路径，`input` 是参数对象。

## 常用调用

### 1. 列出当前会话

```json
{"path":"session.list"}
```

返回 `value[]`，每项含 `sessionId`、`status`、`path`。优先选 `status:"alive"` 且路径匹配当前工程的会话。

### 2. 列出工程内 PCB

```json
{
  "path": "invoke",
  "input": {
    "session": "<sessionId>",
    "timeout": 60000,
    "code": "return await eda.dmt_Pcb.getAllPcbsInfo();"
  }
}
```

### 3. 真实 DRC（推荐，一步到位）

```json
{
  "path": "invoke",
  "input": {
    "session": "<sessionId>",
    "timeout": 180000,
    "code": "const pcbs=await eda.dmt_Pcb.getAllPcbsInfo(); const pcb=pcbs.find(p=>String(p.name)==='PCB4'); if(!pcb) throw new Error('找不到 PCB4，可选：'+pcbs.map(p=>p.name).join(',')); const tab=await eda.dmt_EditorControl.openDocument(pcb.uuid); await eda.dmt_EditorControl.waitForDocumentReady(tab,60000); const r=await eda.pcb_Drc.checkDetailed({}); return {pcb:pcb.name,state:r.state,totalCount:r.totalCount,failedItems:r.failedItems,violations:(r.violations||[]).slice(0,20)};"
  }
}
```

`state:"passed"` 且 `totalCount:0` 才是通过；`state:"incomplete"` 不是通过。

### 4. 读取工程/文档信息

```json
{
  "path": "invoke",
  "input": {
    "session": "<sessionId>",
    "timeout": 60000,
    "code": "return await eda.dmt_Project.getProjectInfo();"
  }
}
```

### 5. 导出生产资料

先查 `doc.api` 的导出类，再调用；不要凭记忆猜方法名。常见入口：

```json
{"path":"doc.api","input":{"search":"Manufacture"}}
```

拿到类名/方法名后，用 `lceda-pro.call` 的 `path:"invoke"` 执行。

## 硬规则

1. 先 `session.list`，再 `invoke`；不要把 CLI 自身的 `--session` 和 MCP 的 `session` 参数混用。
2. 写操作（`create`、`modify`、`delete`、`place`、`route`、`save`）必须由用户显式确认；默认只读。
3. DRC/导出结果以工具返回为准，不能口头宣称通过。
4. 工具报错原样带回，不要重试同样的错误参数；先读错误里的可选值。
5. 不要用程序化几何冒充原理图/PCB/Gerber；视觉场景只作概念预览。
