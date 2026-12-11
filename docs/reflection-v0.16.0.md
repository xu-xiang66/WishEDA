# v0.16.0 反思账本与工具策略

## 定位

v0.16.0 不再给“AGI 总分”，而是把上一轮讨论里能计算的三个东西落进 Agent 循环：

1. **预测—观察—误差**：每次工具调用前记成功率预测，调用后记实际成功/失败、耗时和误差。
2. **反思系数**：失败后，下一次同一动作是否降低预测，或直接转成功。
3. **探索/利用**：工具策略用 Laplace 平滑成功率做利用，用 UCB 给未尝试动作探索分。

其余公式（泛化、集体智能、安全总指数）没有可靠的工程代理，暂不伪造数值。

## 代码落点

### `src/agent/reflection.mjs`

- `actionKey()`：把工具调用压成稳定动作。`lceda-pro.call` 不再统一记成 `invoke`，而是取 invoke 代码里最后一个 `eda.xxx.yyy(...)`，例如：
  - `lceda-pro.call:invoke:pcb_Drc.checkDetailed`
  - `lceda-pro.call:invoke:dmt_Pcb.getAllPcbsInfo`
- `ReflectionLedger`：每个任务一个 JSONL，字段：
  - `taskId`、`step`、`tool`、`action`、`key`
  - `predictedP`：调用前预测成功率
  - `observed`：1 成功 / 0 失败 / null 未执行
  - `executed`、`denied`、`ok`、`costMs`、`brier`、`error`
- `ToolPolicy`：`.wisheda/tool-policy.json`
  - 预测：`(successes + 1) / (calls + 2)`（Laplace）
  - UCB：`p + 1.2 * sqrt(ln(totalCalls + 1) / (calls + 1))`
  - `brief()`：把同一工程下跑过的动作、成功/尝试、平均耗时压成最多 8 行，注入系统提示。
- `summarizeReflection()`：
  - `brier`：预测与实际结果的均方误差
  - `brierSkill = 1 - brier / baselineBrier`，大于 0 才说明预测比“只猜历史基础成功率”更好
  - `reflectionRate = correctedFailures / failures`，纠错定义为下一次同动作转成功，或预测下降超过 0.01
  - `verifiedPerSecond = 已执行调用数 / 总耗时秒`，只是能量效率代理，不是真实焦耳
  - `denied`：被写门禁拒绝的次数，单独统计，不混入工具成功率

### `src/agent/loop.mjs`

每次工具调用：

1. 解析参数后计算 `key`
2. 从 `ToolPolicy` 取 `predictedP`
3. 执行/拒绝/未知/解析错误
4. 只有真正执行的调用才更新 `ToolPolicy`
5. 所有分支都写 `ReflectionLedger`
6. `trace` 里同时记录 `predictedP`、`observed`、`brier`
7. 返回 `reflection` 摘要

### `src/viewer/pro-tools.mjs`、`bin/wisheda.mjs`

- 工程 Agent 与 `wisheda ask` 自动创建：
  - `.wisheda/reflection/<工程>-<时间>.jsonl`
  - `.wisheda/tool-policy.json`
- 新增 `wisheda reflection [--dir ...] [--policy ...] [--json]`。
- Viewer 的工程 Agent 结果末尾追加一行反思摘要。

## 公式映射

| 讨论里的公式 | v0.16.0 的可计算代理 | 不是什么 |
|---|---|---|
| 新认知 = 旧认知 + 感知 × 反思系数 | `reflectionRate`：失败后下一次同动作是否降预测/转成功 | 不是神经科学常数 |
| 最优决策 = 利用 + 探索 - 试错成本 | `ToolPolicy.rank()` 的 UCB；`costMs` 记录试错成本 | 还没有把成本并入 UCB 排序 |
| 智能 = 信息增益 / 能量 | `verifiedPerSecond`，以及每次调用的 `brier` 变化 | 不是焦耳/瓦特 |
| 可控性 = 透明度 × 可解释性 / 黑箱风险 | `executed/denied`、`error`、`trace`、源工程 SHA | 不是安全证明 |
| 泛化、集体智能、适应性 | 未实现 | 不伪造分数 |

## 证据

### 单测

`npm test`：**113/113 通过**。

新增：

- `TC-06d`：同一 Agent 循环里一次成功、一次失败，账本 2 条，`ToolPolicy` 成功 1/尝试 2。
- `REFL-01`：动作键细分，`invoke` 代码取最后一个 `eda.*` 方法。
- `REFL-02`：Laplace、持久化、UCB 未尝试动作分数更高。
- `REFL-03`：Brier skill、反思率、能量代理、目录只读账本不误读 trace。

`REFL-03` 的校准样例：`brier=0.0945`，`baselineBrier=0.24`，`brierSkill=0.6063`，`reflectionRate=0.5`。

### 真实嘉立创EDA

环境：嘉立创EDA专业版 `4.1.126.e878aa07`，headless 会话 `0a0a5b81-eabb-417f-871e-424b01d0afd6`。

工程：`WishEDA Smoke 20261208` / `PCB4`。

真实调用：

- `lceda-pro.call` → `invoke` → `eda.pcb_Drc.checkDetailed({})`
- 返回：`state:"passed"`，`totalCount:0`，`failedItems:0`
- 耗时：`5322 ms`
- 账本：`reports/v0.16.0-real-eda/real-ledger.jsonl`
- 轨迹：`reports/v0.16.0-real-eda/real-trace.jsonl`
- 汇总：`reports/v0.16.0-real-eda/real-summary.json`
- 归档证据：`docs/assets/v0.16.0/evidence.json`
- 源工程 SHA256 前后均为 `f2f5ea5f715b99e28f4662ea251343b9960afe6524a3c8b243acfa4cf18d185e`，未改动。

### 模拟校准样例

`node scripts/reflection-demo.mjs` 生成 `reports/v0.16.0-reflection/`。

该样例 5 次已执行调用，`reflectionRate=1`，但 `brierSkill=-0.667`。原因是策略从 0.5 起步、样本只有 5 次，预测整体偏保守。这个负数保留在证据里，说明指标不会为了好看而改公式。

## 边界

- 真实 EDA 只跑了 1 次只读 DRC；没有模型 API，未跑真实 LLM 自主决策循环。
- 真实测试使用脚本化 LLM 触发工具，验证的是“工具—账本—策略”链路，不是模型智能。
- UCB 已实现并测试，但系统提示目前按调用次数展示先验，尚未用 UCB 重排工具列表。
- 只按工程 + 动作聚合，没有按板/任务/用户分层。
- 写探针尚未接入账本；下一步应把 `write-probe` 的移动、DRC、回滚也记成同一套 `predicted/observed`。
- 未打样、未实物测试；反射账本不改变“不能自动下单”的门禁。

## 复现

```powershell
npm test
node scripts/reflection-demo.mjs
node bin/wisheda.mjs reflection --dir reports/v0.16.0-reflection --policy reports/v0.16.0-reflection/demo-policy.json

# 真实 EDA：先确保专业版已打开工程
node scripts/reflection-eda-test.mjs
node bin/wisheda.mjs reflection --dir reports/v0.16.0-real-eda --policy reports/v0.16.0-real-eda/real-policy.json
```
