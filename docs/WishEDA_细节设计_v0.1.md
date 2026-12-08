# WishEDA 细节设计 v0.1

> 历史设计文档：本文记录 v0.1 设计阶段的模块划分与验收口径，部分“尚未/失败”描述已过时；当前状态以 `README.md` 与 `docs/acceptance.md` 为准。

> 用途：先把“要做成什么、每个模块怎么验收”写死，再按第 10 节的步骤一步一步实现。

---

## 0. 阅读顺序

1. 先读第 1–3 节：确认产品边界、数据模型、总体架构。
2. 再读第 4 节：每个模块的输入、输出、错误、验收。
3. 实现时只看第 10 节对应步骤，不跨步骤提前铺代码。
4. 每完成一步，在第 10 节状态列和 `docs/实现台账.md` 里登记证据。

---

## 1. 产品需求

### 1.1 一句话

用户用自然语言提出硬件工程需求，WishEDA 读取真实 `.eprj3` 工程，调用嘉立创EDA专业版 CLI / MCP，完成体检、改版、验证，并交付可复现报告。

### 1.2 用户故事

| 编号 | 用户故事 | 验收 |
|---|---|---|
| US-01 | 作为硬件工程师，我想在打样前快速知道工程有哪些风险 | 输出按严重级别排序的体检报告，每条带证据 |
| US-02 | 作为 Layout 工程师，我想用一句话改一个器件参数并确认改成功 | 修改前后值、DRC、读回结果都在报告里 |
| US-03 | 作为项目经理，我想确认 Gerber/BOM/坐标文件是否齐全 | 输出缺项清单，不靠人工翻目录 |
| US-04 | 作为评审，我想复现参赛者的结果 | 同一工程、同一命令、同一报告结构 |
| US-05 | 作为开发者，我想把体检规则复用到别的工程 | 规则与 CLI 解耦，可单独测试 |

### 1.3 非目标

- 不做全自动布线；
- 不做云端多人协作；
- 不直接修改正在被编辑器打开的 `.eprj3` 源文件；
- 不承诺“模型说通过就通过”，必须读回/DRC/数量核对；
- 首版保留 DRC 原文、关键计数与 `violations` 明细，不做失败规则的修复自动化。

---

## 2. 数据模型

### 2.1 Project

```json
{
  "name": "MyBoard",
  "root": "D:/Projects/MyBoard",
  "indexPath": "MyBoard.eprj3",
  "index": { "name": "MyBoard" },
  "indexError": "",
  "documents": [],
  "components": [],
  "typeCounts": {},
  "warnings": [],
  "stats": {
    "documents": 2,
    "schematics": 1,
    "pcbs": 1,
    "panels": 0,
    "components": 12,
    "records": 240,
    "warnings": 0
  }
}
```

### 2.2 Document

```json
{
  "path": "sch/Main/Sheet1.esch2",
  "ext": ".esch2",
  "records": 120,
  "types": { "DOCHEAD": 1, "COMPONENT": 12, "WIRE": 40 }
}
```

### 2.3 Component

```json
{
  "designator": "R1",
  "name": "10k",
  "footprint": "0402",
  "manufacturer": "YAGEO",
  "partNumber": "RC0402FR-0710KL",
  "layer": "Top",
  "rawType": "COMPONENT",
  "document": "sch/Main/Sheet1.esch2"
}
```

### 2.4 Finding

```json
{
  "id": "DFM012",
  "severity": "high",
  "title": "元件缺少封装",
  "detail": "C1 没有封装，无法进入 PCB。",
  "evidence": "sch/Main/Sheet1.esch2",
  "suggestion": "在器件属性里绑定封装。"
}
```

### 2.5 Run / Trace

```json
{
  "runId": "run_20261208_001",
  "wish": "检查这块板打样前有什么风险",
  "project": "D:/Projects/MyBoard",
  "startedAt": "2026-12-08T10:00:00+08:00",
  "steps": [
    { "type": "tool", "name": "lceda.doctor", "ok": true, "ms": 1200 },
    { "type": "rule", "name": "DFM012", "ok": false }
  ],
  "result": "reported"
}
```

---

## 3. 总体架构

```mermaid
flowchart LR
    CLI[bin/wisheda.mjs] --> CMD[命令路由]
    CMD --> DOC[doctor]
    CMD --> INS[inspect]
    CMD --> AUD[audit]
    CMD --> ASK[ask]
    CMD --> MCP[mcp-tools]

    INS --> READ[.eprj3 Reader]
    AUD --> READ
    AUD --> RULES[DFM Rules]
    AUD --> REP[Report Renderer]
    ASK --> AGENT[Agent Loop]
    AGENT --> LLM[OpenAI-compatible LLM]
    AGENT --> MCPC[MCP Client]
    AGENT --> TRACE[trace.jsonl]
    AGENT --> REP
    MCP --> MCPC
    DOC --> LCEDA[LcedaCli]
    MCPC --> LCEDA
```

### 3.1 分层边界

| 层 | 允许做 | 禁止做 |
|---|---|---|
| CLI 层 | 参数解析、退出码、打印 | 直接改工程 |
| 领域层 | 读工程、跑规则、生成报告 | 调模型 |
| Agent 层 | 规划、选工具、调用、验证 | 绕过写闸门 |
| 适配层 | 调 CLI/MCP、解析输出 | 编造工具结果 |
| 证据层 | 记录、渲染 | 修改结论 |

---

## 4. 模块详细规格

### 4.1 `src/config.mjs`

输入：`.env` + 进程环境变量。
输出：

```js
{
  lcedaBin: 'lceda-pro',
  model: { baseUrl, apiKey, model },
  agentMaxSteps: 12,
  allowWrite: false
}
```

规则：
- `.env` 不覆盖已存在的环境变量；
- `AGENT_ALLOW_WRITE` 只有显式 `1` 才为 true；
- `LCEDA_BIN` 支持绝对路径。

验收：
- 单测：无 `.env` 时返回默认值；
- 单测：环境变量优先。

---

### 4.2 `src/lceda/cli.mjs`

#### 命令契约

| 方法 | CLI | 超时 | 成功判定 |
|---|---|---|---|
| `doctor()` | `lceda-pro doctor` | 15s | 退出码 0 或输出含 endpoint |
| `openProject(path)` | `open --path <p> --headless true` | 60s | 输出可解析出 session id |
| `invoke(session, code)` | `invoke --session <id> --ext-uuid eda --code <js>` | 180s | 退出码 0，输出 JSON |
| `startMcp()` | `--mcp stdio` | — | initialize 成功 |

#### 返回契约

```js
{ ok: boolean, code: number, stdout: string, stderr: string, json: object|null }
```

错误分类：

| 场景 | 错误码 | 处理 |
|---|---|---|
| 命令不存在 | `CLI_NOT_FOUND` | 提示安装/配置 `LCEDA_BIN` |
| 未启动编辑器 | `CLI_NOT_RUNNING` | 提示先打开专业版 |
| 超时 | `CLI_TIMEOUT` | 保留 stdout/stderr，建议重试 |
| JSON 解析失败 | `CLI_BAD_JSON` | 保留原文，不猜结果 |

验收：
- 用假可执行文件测 `CLI_NOT_FOUND`；
- 用 `node -e` 假 CLI 测 stdout 解析；
- 不允许 `shell: true`。

---

### 4.3 `src/lceda/mcp-client.mjs`

协议：
- JSON-RPC 2.0；
- 同时支持 `Content-Length` 头和按行 JSON；
- 请求 id 自增；
- 超时 reject，进程退出 reject 所有 pending。

方法：
- `start()`：spawn + initialize + initialized；
- `listTools()`：`tools/list`；
- `callTool(name,args)`：`tools/call`；
- `close()`。

验收：
- 假 MCP 服务返回 2 个工具，`listTools` 长度为 2；
- `callTool` 返回文本；
- 假服务延迟 2s，客户端 500ms 超时能报错；
- stdout 分片到达时仍能正确拼包。

---

### 4.4 `src/lceda/project.mjs`

#### 文件发现

- 根目录必须存在 `*.eprj3`；
- 递归读取 `sch/`、`pcb/`、`panel/`；
- 只解析 `.esch2` `.epcb2` `.epan2`。

#### 记录解析

兼容三种行：

```text
{"type":"COMPONENT",...}
HEADER||{"type":"COMPONENT",...}|
{"type":"COMPONENT",...}|
```

规则：
- 空行跳过；
- 解析失败进 `warnings`，不中断；
- `COMPONENT` 归一化为统一字段；
- 统计 `typeCounts`。

验收：
- 合成工程：1 原理图 + 1 PCB + 4 元件；
- 非法行：warning +1，其他记录仍解析；
- 缺索引：`indexError` 非空，不抛异常。

---

### 4.5 `src/rules/dfm.mjs`

| 规则 | 等级 | 条件 | 证据 |
|---|---|---|---|
| DFM001 | blocker | 索引缺失/损坏 | 索引路径或错误 |
| DFM002 | high | 无原理图 | 工程根目录 |
| DFM003 | high | 无 PCB | 工程根目录 |
| DFM010 | medium | 位号重复 | 文档路径 |
| DFM011 | high | 元件缺位号 | 文档路径 |
| DFM012 | high | 元件缺封装 | 文档路径 |
| DFM013 | medium | 缺制造商/料号 | 文档路径 |
| DFM020 | medium | ≥8 元件且无测试点 | 文档清单 |
| DFM030 | low | 记录无法解析 | 文件:行号 |

误报保护：
- 测试点判断同时看位号 `TP/TEST` 与名称 `test point/测试点`；
- BOM 字段只对 `COMPONENT` 记录生效；
- 同一问题不重复报，按 `id + evidence + designator` 去重（已实现）。

验收：
- 合成工程命中 DFM012、DFM013；
- 有 TP1 时不命中 DFM020；
- 排序按 blocker→high→medium→low，同级别按 id。

---

### 4.6 `src/agent/loop.mjs`

输入：
- `wish`：用户一句话；
- `project`：Project；
- `tools`：MCP 工具列表；
- `llm`：OpenAI 兼容客户端；
- `opts`：`maxSteps`、`allowWrite`、`trace`。

循环：
1. 构造 system prompt（角色 + 工程摘要 + 技能 + 安全规则）；
2. 模型返回文本或 tool_calls；
3. 如果文本是最终答复 → 结束；
4. 如果是工具调用：
   - 工具名必须在 `tools` 白名单；
   - 参数必须过 JSON Schema；
   - 写操作检查 `allowWrite`；
   - 执行并记录 trace；
   - 结果回填模型；
5. 超过 `maxSteps` → 停止并输出未完成原因。

安全规则：
- 默认只读；
- 写操作必须 `--allow-write`；
- 不执行 shell；
- 不把模型生成的命令直接交给 shell；
- 工具报错原样回填，不隐藏。

验收：
- 假模型返回 1 次工具调用 + 最终文本，循环能结束；
- 假模型调用白名单外工具，被拒绝；
- 写工具在 `allowWrite=false` 时被拒绝；
- 超过步数有明确错误。

---

### 4.7 `src/report/render.mjs`

报告固定章节：
1. 工程摘要；
2. 问题总览；
3. 逐项证据；
4. 真实接入记录；
5. 参赛验收表；
6. 下一步。

要求：
- 同一输入，输出确定性排序；
- 表格转义 `|`；
- 每条问题有编号、等级、证据、建议；
- 验收表状态不能写“已完成”除非有证据。

验收：
- 报告包含“参赛验收表”；
- 包含 DFM012/DFM013；
- 包含 CLI/MCP/模型占位说明；
- 两次渲染结果一致。

---

### 4.8 `bin/wisheda.mjs`

命令：

| 命令 | 作用 | 是否需模型 | 是否需 CLI |
|---|---|---|---|
| `doctor` | 检查 CLI/模型/Node | 否 | 是（可失败） |
| `inspect <project>` | 只读解析工程 | 否 | 否 |
| `audit <project> --out` | 规则体检 + 报告 | 否 | 否 |
| `ask <wish> --project` | Agent 执行 | 是 | 是 |
| `mcp-tools` | 列 CLI MCP 工具 | 否 | 是 |

退出码：
- 0 成功；
- 1 参数错误；
- 2 环境不满足；
- 3 执行失败但有报告；
- 4 安全拒绝。

验收：
- `node bin/wisheda.mjs inspect test/fixtures/demo-board` 输出摘要；
- `audit` 生成报告；
- 缺参数打印用法，退出码 1。

---

### 4.9 `src/skills/*.md`

| 技能 | 内容 |
|---|---|
| `dfm.md` | 打样前检查表、严重级别、常见误报 |
| `eco.md` | 改版流程、before/after、DRC、读回 |
| `handoff.md` | Gerber/BOM/坐标核对清单 |

要求：
- 每个技能有“输入、步骤、验收、失败处理”；
- 技能不是万能提示词，必须能落到规则或工具调用。

---

## 5. JSON 契约

### 5.1 `inspect --json`

```json
{
  "ok": true,
  "project": { "name": "DemoBoard", "stats": { "components": 4 } },
  "warnings": []
}
```

### 5.2 `audit --json`

```json
{
  "ok": true,
  "project": "DemoBoard",
  "findings": [
    { "id": "DFM012", "severity": "high", "title": "元件缺少封装" }
  ],
  "counts": { "blocker": 0, "high": 1, "medium": 2, "low": 0 }
}
```

### 5.3 `ask --json`

```json
{
  "ok": true,
  "runId": "run_...",
  "steps": 4,
  "report": "reports/MyBoard.md",
  "trace": "reports/MyBoard.trace.jsonl"
}
```

---

## 6. 错误模型

| 错误码 | 含义 | 用户提示 |
|---|---|---|
| `E_ARGS` | 参数缺失/非法 | 打印用法 |
| `E_PROJECT` | 工程目录/索引不存在 | 检查路径 |
| `E_CLI_NOT_FOUND` | CLI 未安装 | 安装专业版或设 `LCEDA_BIN` |
| `E_CLI_NOT_RUNNING` | 编辑器未启动 | 先打开专业版 |
| `E_CLI_TIMEOUT` | 命令超时 | 保留输出，建议重试 |
| `E_MCP` | MCP 连接/调用失败 | 检查 `--mcp stdio` |
| `E_LLM` | 模型不可用 | 检查 `OPENAI_*` |
| `E_WRITE_DENIED` | 未允许写 | 加 `--allow-write` |
| `E_MAX_STEPS` | 超过步数 | 缩小任务或提高上限 |

---

## 7. 安全与边界

1. **只读默认**：`inspect`、`audit` 绝不写工程。
2. **写闸门**：Agent 写操作必须同时满足 `--allow-write` + 工具在白名单 + 参数合法。
3. **不并发写盘**：编辑器打开工程时，不直接写 `.eprj3`。
4. **路径检查**：写操作只允许工程根目录内；拒绝 `..` 越界。
5. **命令注入**：全部 `execFile`，不拼 shell。
6. **证据留存**：每次工具调用写 `trace.jsonl`，报告引用 trace id。
7. **模型不可信**：模型输出只当“建议”，执行前必须校验工具名/参数/权限。

---

## 8. 测试计划

### 8.1 单元测试

| 文件 | 覆盖 |
|---|---|
| `test/eprj3-reader.test.mjs` | 文件发现、记录解析、warning、统计 |
| `test/rules.test.mjs` | DFM012/DFM013/DFM020、排序 |
| `test/report.test.mjs` | 章节、证据、确定性 |
| `test/mcp-client.test.mjs` | initialize/list/call/超时/分片 |
| `test/cli.test.mjs` | doctor/open/invoke 契约 |
| `test/drc.test.mjs` | DRC 适配、工程目录解析 |
| `test/eco.test.mjs` | ECO 改值、读回、元数据告警 |
| `test/handoff.test.mjs` | 交付核对缺项 |
| `test/agent-loop.test.mjs` | 只读工具循环、写工具默认拒绝/显式放行 |

### 8.2 集成测试

- 假 CLI：`test/fixtures/fake-lceda.mjs`，验证 `doctor/open/invoke` 返回契约；
- 假 MCP：`test/fixtures/fake-mcp-server.mjs`，验证 MCP 客户端；
- 不依赖真实嘉立创EDA，保证 CI 可跑。

### 8.3 实机冒烟（手动，录屏）

1. 安装嘉立创EDA专业版；
2. `wisheda doctor` 通过；
3. 打开真实 `.eprj3`；
4. `inspect` 元件数与专业版一致；
5. `wisheda drc` 跑真实 DRC，保存原始结果；
6. `audit --drc` 生成含 DRC 章节的报告；
7. `ask` 做一次只读检查（先不写）；
8. 再 `ask --allow-write` 做一次小改版，读回验证。

### 8.4 通过标准

- `npm test` 全绿；
- 至少 3 个测试文件；
- 实机冒烟 5 步有截图/输出；
- 同一报告跑 3 次结论一致。

---

## 9. 验收标准

| 里程碑 | 验收 |
|---|---|
| M0 文档 | 本文件 + 框架文档 + 实现台账，三份独立存在 |
| M1 只读体检 | `inspect` / `audit` 可跑，报告有证据 |
| M2 CLI 接入 | `doctor` 能区分未安装/未启动/正常 |
| M3 MCP 接入 | `mcp-tools` 能列工具，至少调用 1 个只读工具 |
| M4 Agent | `ask` 能完成一次只读任务并留 trace |
| M5 改版 | `ask --allow-write` 能改一个参数并读回验证 |
| M6 交付 | 测试全绿、演示视频、README、验收表 |

---

## 10. 实施步骤（按顺序，不跳步）

> 状态列初始为 `pending`；完成一步后改为 `done`，并在 `docs/实现台账.md` 写证据。
> 任何一步没有证据，不得把下一步标成 done。

| 步骤 | 目标 | 主要文件 | 验收 | 状态 |
|---|---|---|---|---|
| Step 0 | 仓库基线 | `package.json`、`.gitignore`、`LICENSE`、`README.md` | `node --version`、目录结构齐全 | done |
| Step 1 | 工程读取 | `src/lceda/project.mjs`、fixture | TC-01 通过 | done |
| Step 2 | 规则引擎 | `src/rules/dfm.mjs` | TC-02 通过 | done |
| Step 3 | 报告器 | `src/report/render.mjs` | TC-03 通过 | done |
| Step 4 | CLI 适配 | `src/lceda/cli.mjs`、假 CLI | TC-05 通过 | done |
| Step 5 | MCP 客户端 | `src/lceda/mcp-client.mjs`、假 MCP | TC-04 通过 | done |
| Step 6 | CLI 命令入口 | `bin/wisheda.mjs` | `inspect/audit/doctor` 可跑；34/34 测试通过 | done |
| Step 7 | Agent 循环 | `src/agent/llm.mjs`、`loop.mjs`、`trace.mjs` | TC-06/06b/06c 通过 | done |
| Step 8 | 技能包 | `src/skills/*.md` | 三个技能有输入/步骤/验收 | done |
| Step 9 | 实机接入 | 真实 `.eprj3` + 专业版 CLI | 8.3 前 7 步通过；交付核对待补 | done（DRC failed、ECO 读回已跑） |
| Step 10 | 参赛材料 | README、验收表、演示脚本、devlog | 提交清单全勾 | 文档 done；GitHub/视频 pending |
| Step 11 | 3D 增量许愿 | `src/cad/plan.mjs`、`src/cad/apply.mjs`、`viewer/index.html`、`model-state.json` | CAD-07–10 + 页面原地更新/撤销 | done（参数状态/历史栈，不是完整 B-rep） |
| Step 12 | 选型/包络/固件/试制包 | `src/product/catalog.mjs`、`build.mjs`、`firmware.mjs`、`viewer/index.html` | BOM-01–04 + 3D-07；14/14；`SIM_OK`；34/34 | done（`productionReady=false`，未写 EDA） |

### Step 0 已完成证据

- 目录：仓库根目录
- 文件：`package.json`、`LICENSE`、`.gitignore`、`.env.example`

### Step 1 已完成证据

- `src/lceda/project.mjs`
- 合成 fixture：`test/fixtures/demo-board`
- 测试：`test/eprj3-reader.test.mjs`（TC-01/01b 通过）
- 修正：原理图与 PCB 同名元件合并字段，不再误报重复位号。

### Step 2 已完成证据

- `src/rules/dfm.mjs`
- 规则：DFM001/002/003/010/011/012/013/020/030

### Step 3 已完成证据

- `src/report/render.mjs`
- 报告固定章节与验收表

> 说明：Step 1–8 的测试已跑绿（`npm test` 34/34，含 3D/CAD 增量用例）。Step 9 已用真实专业版 4.1.126 和真实工程 `WishEDA Smoke 20261208` 完成安装、探活、工程解析、真实 DRC、真实 ECO 读回；DRC 当前是 `failed`（1 条 `Import Changes`），不能写成“通过”；ECO 只改了 Value，料号/描述/数据手册未同步，已告警。交付核对仍待补。

### Step 11 已完成证据：V1.1 增量许愿

- `parseWishPatch(text, board, basePlan)`：有上一版时以 `current.params` 为基准，只产生本句提到的字段补丁；没有上一版时才用默认值。
- `applyWish()`：读 `viewer/model-state.json` → 解析补丁 → `planFromParams` → Manifold → 写 `enclosure.obj` / `model-plan.json` / `scene.json`；失败不覆盖上一版。
- 状态结构：
  - `current.params`：当前壁厚/间隙/底板/高度/支撑柱/散热孔/接口口；
  - `history`：每步 `paramsBefore`、`paramsAfter`、`statsBefore`、`statsAfter`、`patch.ops`、OBJ SHA256；
  - `events`：撤销/重置/定稿也留痕；
  - `revision`：每次动作递增，`step` = 当前几何历史条数。
- 页面：`load({quiet:true})` 原地清旧 assembly、重载 OBJ/MTL，不整页刷新；证据面板显示第几步、rev、最近许愿、历史。
- 证据：`test/cad.test.mjs` CAD-07–10；`viewer/model-state.json`；`viewer/screenshot-incremental.png`；`reports/3d-evidence.json`。
- 边界：没有孔位坐标/面选择，不能单独拖某个孔；圆角/螺纹/STEP 仍未实现；仍是规则解析，没有接 LLM。

### Step 12 已完成证据：V1.2 选型 → 3D 包络 → 固件 → 试制包

- `CATALOG`：15 个候选，含封装/尺寸/价格/理由/替代组；默认 12 类、15 个器件，BOM ¥18.30。
- `buildProduct()`：读 `scene.json` + `model-plan.json` → BOM → 11 条网表 → 3D 包络 → 14 项检查 → 试制包。
- 检查：CHK-01 关键件、CHK-02 3.3V 裕量、CHK-03 压差、CHK-04 传感器唯一、CHK-05 I2C 地址、CHK-06 GPIO、CHK-07 板面、CHK-08 高度/净空、CHK-09 包络/干涉、CHK-10 USB-C CC、CHK-11 BOM、CHK-12 固件引脚、CHK-13 5V 电流、CHK-14 软件仿真。
- 固件：`viewer/firmware/`；`main.py` 的 `decide_led()` 与主机仿真共用；三场景 `SIM_OK`，LED `[0,1,0]`。
- 产线包：全过写 6 个文件；失败清旧包只写 `BLOCKED.md`。
- UI：`#bomCard` 复选框、`保存勾选` → `POST /api/product`；`addComponentEnvelopes()` 把 12 个包络加入 assembly。
- 证据：`test/product.test.mjs` BOM-01–04；`test/viewer.test.mjs` 3D-07；`viewer/screenshot-bom.png`；`reports/product-evidence.json`。
- 边界：包络不是 EDA 封装；没有逐颗写入 `.eprj3`；真实 DRC 仍 `failed`；未做实物测试；`productionReady=false`。

---

## 11. 实现台账格式

`docs/实现台账.md` 每行一条：

```text
| 日期 | 步骤 | 做了什么 | 证据（文件/命令/输出） | 结果 | 下一步 |
```

规则：
- 失败也记录；
- 不写“应该可以”，只写“命令 + 输出”；
- 每次提交对应一条台账。

---

## 12. 演示脚本（细节版）

### 0:00–0:30 问题

- 展示一个真实 `.eprj3` 工程目录；
- 说明“AI 不能只看截图，要读工程”。

### 0:30–1:10 环境

- `wisheda doctor`；
- 故意展示一次 CLI 未启动的报错，再启动专业版恢复。

### 1:10–2:10 体检

- `wisheda audit <真实工程> --out reports/demo.md`；
- 打开报告，指出 DFM012/DFM013 与证据。

### 2:10–3:10 一句话改版

- `wisheda ask "把 LED1 限流电阻改到 330R，跑 DRC" --project ... --allow-write`；
- 展示 before/after、读回、DRC。

### 3:10–3:50 交付核对

- `wisheda ask "核对 Gerber/BOM/坐标"`；
- 展示缺项清单。

### 3:50–4:30 证据

- 打开 `trace.jsonl` 和报告；
- 说明同一命令可复现。

### 4:30–5:00 收尾

- 仓库结构、测试命令、后续计划。

---

## 13. 开放问题

1. 真实 DRC 结果格式：已校准 `state / totalCount / failedItems / violations / checkedAt`；`failedItems` 不能当违规数，仍以 `totalCount` 为准。
2. `lceda-pro open` 的 session id 输出：真实格式为 `value.sessionId`；已加入兼容。
3. 坐标文件/BOM 的实际导出路径：Step 9 尚未确认，待交付核对场景补。
4. 写操作的最小安全粒度：只允许单对象属性修改，批量仍不开放。
5. 模型端点：本地 Qwen 与云端 OpenAI 兼容服务均可，尚未用 `ask` 真实跑通。

---

## 14. 附：报告样例结构

```markdown
# WishEDA 工程体检报告

- 工程：MyBoard
- 结论：有高风险项，建议修复后打样

## 1. 问题总览
| 等级 | 数量 |
| --- | --- |
| high | 2 |

## 2. 逐项证据
| 编号 | 等级 | 问题 | 说明 | 证据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| DFM012 | high | 元件缺少封装 | C1 没有封装 | sch/Main/Sheet1.esch2 | 绑定封装 |

## 3. 真实接入记录
- CLI：lceda-pro doctor
- 工程读取：.eprj3
- MCP 工具：26 个
- 模型：qwen...
- 写操作：0 次（只读）

## 4. 参赛验收表
...

## 5. 下一步
...
```

---

*本文是独立细节文档；实现必须按第 10 节顺序推进，每步先补证据再进下一步。*



