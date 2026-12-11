# v0.17.0 写操作反思：受控试移进账本

## 定位

v0.16 解决的是“单次工具调用”的预测—观察账本。v0.17 把**高层写动作**接进来：

```text
write-probe:PCB4:move
  → 复制工程副本
  → 移动 C1
  → 保存
  → DRC
  → 回滚
  → 再 DRC
  → 源工程 SHA256 前后比对
  → 写入反思账本
```

这样“敢不敢在真实板上试一步”不再靠感觉，而是有历史成功/失败/耗时先验。

## 关键设计

### 1. 预测的是“试移动作能否安全完成”，不是“布局一定通过”

- `observed=1`：试移执行完成、移动和回滚都保存、回滚后 DRC 通过、源工程 SHA256 未变。
- `observed=0`：试移动作失败，或回滚失败，或源工程被改动。
- 试移后 DRC 暴露的布局风险单独记 `designRisk=true`、`drcMoved`，**不把“发现风险”判成动作失败**。

否则模型会学到“不要试移，因为试移会发现风险”，这是反向激励。

### 2. 动作按 PCB 分桶

```text
WishEDA Smoke 20261208|write-probe:PCB4:move
```

不同板的先验不混。当前没有按“元件/方向/距离”继续分桶，避免样本被切得太碎。

### 3. 阻塞也入账，但不计成功率

- 基线 DRC 未通过：`stage:"blocked"`、`blocked:true`、`observed:null`。
- 写门禁拒绝：`denied:true`、`observed:null`。
- 只有真正执行的试移才更新 `ToolPolicy`。

### 4. 源工程哈希是硬证据

`probeMoveWithReflection()` 在试移前后计算源 `.eprj3` 的 SHA256：

- 一致：正常返回，`sourceUnchanged:true`。
- 不一致：`ok` 强制为 `false`，`observed=0`，账本写“源工程 SHA256 在试移前后不一致”。

## 代码落点

- `src/agent/write-reflection.mjs`
  - `writeProbeAction(pcb)`：`write-probe:<pcb>:move`
  - `recordWriteProbeReflection()`：高层动作入账、策略更新、源工程哈希结果
- `src/viewer/pro-write.mjs`
  - `probeMoveWithReflection()`：执行 `probeMove`，前后哈希、耗时、入账
- `src/viewer/server.mjs`
  - `/api/tools/write-probe` 改走 `probeMoveWithReflection`
- `bin/wisheda.mjs`
  - `wisheda write-probe` 改走同一入口，输出 `reflection`、`reflectionLedger`、`predictedP`
- `viewer/onboarding.js`
  - 试移结果卡显示反思摘要、账本路径、源工程 SHA256 前 12 位
- `src/agent/reflection.mjs`
  - `projectScopedKey()`
  - 摘要新增 `blocked` 计数

## 证据

### 单测

`npm test`：**117/117 通过**。

新增 `WREFL-01..04`：

- 试移成功 + 试移后 DRC 4 条：`observed=1`、`designRisk=true`、策略 2/3。
- 基线阻塞：`observed=null`、`blocked=1`、策略不更新。
- 源工程 SHA 变化：`observed=0`、`ok=false`、错误含 `SHA256`。
- 动作名按 PCB 分桶。

### 真实嘉立创EDA

环境：嘉立创EDA专业版 `4.1.126.e878aa07`，工程 `WishEDA Smoke 20261208` / `PCB4`，C1 右移 1mm。

第一次：

- `predictedP=0.5`
- 试移前 DRC `passed/0`
- 试移后 DRC `failed/4`（2 条 Safe Spacing + 2 条 No Connection）
- 回滚后 DRC `passed/0`
- 坐标 `700,-1100 → 739.3701,-1100 → 700,-1100`
- 源工程 SHA256 前后均为 `f2f5ea5f715b99e28f4662ea251343b9960afe6524a3c8b243acfa4cf18d185e`
- 耗时 `46,520ms`
- 账本动作 `write-probe:PCB4:move: 1/1，平均 46520ms`

第二次：

- `predictedP=0.6667`（第一次成功后 Laplace 更新）
- 同样 `passed/0 → failed/4 → passed/0`
- 源工程 SHA256 不变
- 耗时 `39,886ms`

第三次（走 Viewer API `/api/tools/write-probe`，不是 CLI）：

- `predictedP=0.75`（第二次成功后继续更新）
- 同样 `passed/0 → failed/4 → passed/0`
- 源工程 SHA256 不变
- 耗时 `37,020ms`
- 返回 `ok:true`、`sourceUnchanged:true`、`action:"write-probe:PCB4:move"`

汇总：`3/3，平均 41142ms`，`Brier=0.1412`。

三次都 `verdict:"found-layout-risk"`：动作成功，布局有风险。这个区分是 v0.17 的核心；第三次同时证明 Viewer API 和 CLI 走的是同一条账本链路。

### 归档

- `docs/assets/v0.17.0/evidence.json`
- 本地原始账本：`viewer/.wisheda/reflection/*-write-*.jsonl`
- 本地原始策略：`viewer/.wisheda/tool-policy.json`

## 边界

- 只实测了 C1 单件、单轴 1mm；没有实测失败回滚、基线阻塞的真实 EDA 路径（只有单测）。
- 没有真实 LLM 自主决策；试移由 CLI/UI 显式触发。
- 浏览器内结果卡没有在本轮重新点击；Viewer API 已实跑，UI 只做了语法检查。
- 没有把“移动后 DRC 4 条”自动归因到具体网络/间距规则。
- 没有打样、没有实物测试。
- `probeMoveWithReflection` 每个动作一个 JSONL；跨动作汇总靠 `wisheda reflection --dir`。

## 复现

```powershell
npm test
node bin/wisheda.mjs write-probe ".staging/WishEDA Context 20261209" --pcb PCB4 --ref C1 --dx 1 --dy 0 --confirm
node bin/wisheda.mjs reflection --dir viewer/.wisheda/reflection --policy viewer/.wisheda/tool-policy.json
```
