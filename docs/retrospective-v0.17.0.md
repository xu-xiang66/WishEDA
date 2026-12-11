# v0.17.0 复盘：把“敢不敢试”变成可计算先验

## 结论

v0.16 的账本只覆盖“工具调用”，写操作仍靠 `probeMove` 自己的布尔结果。v0.17 把受控试移抽成高层动作 `write-probe:<pcb>:move`，并把“动作能否安全完成”和“布局有没有风险”拆开记。

真实证据：C1 右移 1mm，三次都是 `passed/0 → failed/4 → passed/0`，源工程 SHA256 不变；三次 `predictedP` 为 `0.5 → 0.6667 → 0.75`，说明策略确实在用上一次结果。第三次走 Viewer API，证明 UI 与 CLI 同一条账本链路。

## 做对了什么

1. **没有把“发现风险”当成动作失败**
   - 试移后 DRC 4 条，正是试移的目的。
   - 如果把它记成 `observed=0`，策略会学成“别试移”。
   - 现在 `observed=1`，`designRisk=true`，两者分开。

2. **源工程哈希是硬门禁**
   - 不看 `probeMove` 自己的“原工程未动”文案。
   - 前后 `sha256` 不一致就直接 `ok=false`、`observed=0`，不给“看起来成功”留口子。

3. **阻塞、拒绝、执行分开**
   - `blocked`：基线 DRC 未过，没移动。
   - `denied`：写门禁拒绝。
   - `executed`：真正移动/回滚。
   - 只有最后一种更新工具先验。

4. **CLI 与 UI 走同一入口**
   - `/api/tools/write-probe` 和 `wisheda write-probe` 都调用 `probeMoveWithReflection`。
   - 避免“CLI 有账本、UI 没有”的双轨。

## 踩到的坑

1. **`readProject` 参数是目录，不是 `.eprj3` 文件**
   - 第一版包装器直接 `readProject(abs)`，`abs` 可能是 `.eprj3` 文件路径，报“需要传入 .eprj3 文件夹工程目录”。
   - 修复：先 `resolveProjectFile(abs)`，再 `readProject(path.dirname(sourceFile))`。

2. **`ToolPolicy.predict` 已做 4 位小数**
   - 测试按 `2/3` 精确比较失败，实际是 `0.6667`。
   - 修复测试期望，不修改产品精度。

3. **源工程 SHA 变化时错误信息会被 `result.summary` 覆盖**
   - 第一版 `recordWriteProbeReflection` 的 `error` 回退到 `result.summary`，即使 `sourceUnchanged=false` 也写“看似成功”。
   - 修复：源工程哈希不一致优先写明确错误，测试 `WREFL-03` 锁定。

4. **账本目录会混入多个动作文件**
   - 每次试移一个 JSONL，`wisheda reflection --dir` 读取目录汇总。
   - 已经在 v0.16 加了 schema 过滤，不会把 trace 当账本。

## 评估

| 项目 | 结果 | 证据 |
|---|---|---|
| 试移成功入账 | 通过 | 三次真实 EDA，`3/3` |
| 试移后 DRC 风险单独标记 | 通过 | 三次 `designRisk=true`、`drcMoved=failed/4` |
| 源工程不被改 | 通过 | 三次 SHA256 前后一致 |
| 先验连续更新 | 通过 | `0.5 → 0.6667 → 0.75` |
| Viewer API 与 CLI 同链路 | 通过 | 第三次 `viewer-api` 入账 |
| 基线阻塞不入成功率 | 通过 | `WREFL-02` |
| 源工程被改按失败记 | 通过 | `WREFL-03` |
| 真实失败回滚 | 未实测 | 只有单测 |
| 真实基线阻塞 | 未实测 | 只有单测 |
| 浏览器结果卡点击 | 未实测 | Viewer API 已实跑；UI 仅语法检查 |
| 真实 LLM 自主触发 | 未验证 | 无 API key |
| 实物/打样 | 未验证 | 不冒充 |

## 数字说明

三次真实试移全部动作成功，`baseRate=1`，`baselineBrier=0`，因此 `brierSkill=0`。这不是“校准完美”，而是样本全成功时基线没有方差，Brier skill 没有区分度。账本保留这个 0，不伪造一个更好看的分数。

## 下一步

1. 做一次真实的基线阻塞路径：拿一个基线 DRC 失败的副本，确认 `blocked` 行、`observed=null`、策略不更新。
2. 做一次真实回滚失败路径：人为让回滚报错，确认源工程哈希门禁和副本保留。
3. 把 `designRisk` 的 4 条 DRC 归因到具体规则/网络，形成“移动 → 哪条间距/连接被破坏”的可读解释。
4. 有模型 API 后，让 Agent 自己决定“要不要试移”，比较有账本先验和无先验的步数/成功率。
5. 实物打样后再谈“可制造”，当前仍不宣称。
