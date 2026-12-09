# WishEDA v0.11.0：专业工具优先

日期：2026-12-09
定位：把 WishEDA 从“自己画假 PCB”扳回“意图 / 选型 / 约束 / 交接层”，真实工程交给嘉立创EDA专业版。

## 1. 为什么改

v0.10.0 的许愿画布用程序化几何生成元件、外壳和 PCB 预览，看起来像 EDA，实际不是：

- 元件是近似盒子，不是真实封装；
- PCB 排版是示意图，不是网表/铜箔/DRC；
- 模型返回的“看起来对”不能当工程证据。

用户明确指出：**现成的嘉立创EDA专业版工具不用，自己从零写 EDA，是舍西瓜捡芝麻。**

v0.11.0 的原则改成：

> WishEDA 负责把人的愿望变成可执行任务、选型和交接；嘉立创EDA专业版负责原理图、封装、网表、PCB、DRC、Gerber/BOM/STEP。3D 只做概念预览，不冒充工程结果。

## 2. 架构

```text
用户一句话
  → WishEDA 许愿对话
    → 识别是否“真实工程意图”（嘉立创 / 专业版 / 原理图 / 封装 / DRC / Gerber / 打样 / 开板 / 生产文件）
      → 否：概念场景（v0.10 的 3D 预览，明确标注“非可制造结构”）
      → 是：不调用视觉模型，直接返回 handoff
        → /api/tools/status   检查 lceda-pro doctor / 会话 / 工程
        → 用户选 .eprj3 工程
        → /api/tools/agent    工程 Agent 通过 MCP 调 lceda-pro
          → lceda-pro.help / discover / call
          → path:"invoke" 执行 eda.* 编辑器 API
          → 真实 DRC / 读回 / 导出
        → 结果带 sessionId、PCB、DRC 明细，不伪造
```

关键点：**许愿对话的专业意图分支不调用 LLM 生成整机 JSON**。它只做交接，避免模型在“没有元件”时被 `normalizeAgentSpec` 拒绝（旧版 422）。

## 3. 新增/修改

### 3.1 服务端

- `src/viewer/pro-tools.mjs`（新增）
  - `proStatus(rootDir)`：`lceda-pro doctor` + `session list` + 发现 `.eprj3` 工程
  - `proOpen(rootDir, projectPath)`：打开工程，返回 sessionId
  - `proDrc(...)`：真实 DRC，可指定 PCB
  - `proAgent(...)`：启动 MCP，让工程 Agent 调专业工具；默认只读，写操作必须 `confirm=true`
  - `preflightSession(...)`：先找存活会话/打开工程，取 `eda.dmt_Pcb.getAllPcbsInfo()`，把 sessionId 和 PCB 列表注入任务
  - 路径白名单：只允许 viewer 工作区、`.staging`、`Documents/LCEDA-Pro/projects`
- `src/viewer/server.mjs`
  - `GET /api/tools/status`
  - `POST /api/tools/open`
  - `POST /api/tools/drc`
  - `POST /api/tools/agent`

### 3.2 许愿对话

- `src/viewer/wish-agent.mjs`
  - `detectProfessionalIntent(text)`：专业意图识别；纯“仿真/预览/概念”仍走视觉层
  - 专业意图直接返回 `handoff` + `professional`，不要求模型给 `components`
  - 专业意图**不要求先接模型**：没接 API 也能先看到专业工具状态和工程选择
  - 概念意图保持原 v0.10 路径
- `src/skills/eda.md`（新增）
  - 已验证的嘉立创EDA 4.1.126 配方：列 PCB、打开文档、等待就绪、`pcb_Drc.checkDetailed({})`
  - 读取工程、导出资料、写操作确认规则
- `src/agent/prompts.mjs`
  - 默认技能加入 `eda`
  - 硬规则：专业工具优先；常见任务一步到位；没有 DRC/读回不许说通过

### 3.3 UI

- `viewer/onboarding.js`
  - 顶部 `嘉立创EDA已连接 / 未连接` 徽章
  - 专业意图出现时插入“这一步交给嘉立创EDA专业版”卡片
  - 卡片内可选工程下拉框；按钮：检查专业工具 / 打开所选工程 / 让 Agent 调专业工具 / 真实 DRC
  - 专业交接没有 3D 元件时不渲染空场景，保留中间工作台
  - DRC 从当前对话里的 `PCB4` 提取目标板，避免多板工程直接报“请指定 PCB”
- `viewer/onboarding.css`
  - 专业工具徽章、卡片、工程下拉框样式

### 3.4 会话修复

- `src/lceda/cli.mjs`：`findSessionForProject` 优先返回 `status === 'alive'` 的会话，避免复用已关闭会话。
- `src/lceda/drc.mjs`：匹配到 closed 会话时不复用，重新打开工程；否则 `invoke` 必然报 `session is closed`。
- `src/viewer/pro-tools.mjs`：工程发现顺序改为 viewer → `.staging` → Documents；仓库自己的产品工程优先，避免刚打开过 Documents 工程后默认工程被换掉。

## 4. 实跑证据

环境：

- 嘉立创EDA专业版 `4.1.126.e878aa07`
- 端点 `JLCEDAProd96dc040`
- 工程：`D:\XUYU-AGI\WishEDA\.staging\WishEDA Product 20261208\WishEDA Smoke 20261208.eprj3`
- 板：`PCB4`，uuid `1ae8b0dc0a8ce989`

### 4.1 直接 DRC

`/api/tools/status` → `available: true`，会话 5–6 个，工程 2 个。
`/api/tools/drc` 指定 `PCB4` → `DRC：passed，0 条`。

### 4.2 UI 点击

真实 Chrome，1440×1000，页面 `http://127.0.0.1:8791/`：

1. 输入“不要画了，直接用嘉立创EDA专业版检查 PCB4 的真实 DRC”
2. 返回 `llmUsed: false`，插入专业工具卡，不生成假场景
3. 工程下拉默认 `WishEDA Product 20261208`
4. 点击“真实 DRC” → 卡片结果 `DRC：passed，0 条`

截图：

- `reports/v0.11.0-pro-ui/01-pro-status.png`
- `reports/v0.11.0-pro-ui/02-pro-handoff.png`
- `reports/v0.11.0-pro-ui/03-pro-drc.png`
- `reports/v0.11.0-pro-ui/03-pro-agent.png`

### 4.3 UI 让 Agent 调专业工具

点击“让 Agent 调专业工具”，工程 Agent 通过 MCP 执行真实 DRC，返回：

```text
PCB4 本次真实 DRC 检查通过，0 条违规。
state: "passed"
totalCount: 0
failedItems: 0
violations: []
```

工程 Agent 轨迹：`viewer/reports/WishEDA Smoke 20261208-pro-trace.jsonl`（含第一次 10 步未收敛 + 第二次 2 步成功；提交前需脱敏/移出仓库）。

### 4.4 测试

`npm test`：87/87 通过（新增 `PRO-01`–`PRO-03` 专业意图测试）。

## 5. 边界

- 3D 仍是概念预览，不是照片级 CAD，不是 STEP/STL 工程模型。
- 工程 Agent 默认只读；写操作必须 `allowWrite + confirm`。
- DRC `passed` 只代表规则检查无违规，不等于可量产；仍需拼板/工艺复核、实物上电/热/EMC/跌落测试。
- 不自动下单、不代付款；提交嘉立创仍由用户人工确认。
- 工程 Agent 依赖嘉立创EDA专业版已启动；未启动时明确显示“未连接”，不伪造结果。
- 模型不可用时，专业交接卡仍可显示；但“让 Agent 调专业工具”需要模型可用。

## 6. 复现命令

```powershell
# 1. 确认专业版
lceda-pro doctor

# 2. 启动 Viewer
node bin/wisheda.mjs viewer --port 8791

# 3. 页面打开 http://127.0.0.1:8791/
#    输入：不要画了，直接用嘉立创EDA专业版检查 PCB4 的真实 DRC

# 4. 或命令行跑真实 DRC
node bin/wisheda.mjs drc ".staging/WishEDA Product 20261208" --pcb PCB4

# 5. 工程 Agent（只读）
node bin/wisheda.mjs ask "检查 PCB4 的真实 DRC" --project ".staging/WishEDA Product 20261208"
```

## 7. 下一版

- 真实器件资产：用立创商城/嘉立创EDA 的 3D 模型或 STEP 替换程序化几何。
- 工程选择记忆：按最近使用工程记住选择，而不是每次默认仓库工程。
- 专业工具动作扩展：导出 Gerber/BOM/STEP、ECO 改值、原理图读回，全部走同一 `/api/tools/*` 通道。
- 交付包与专业工具证据打通：DRC/Gerber/BOM 的哈希进入 `manifest.json`，不再只靠 3D 预览。
