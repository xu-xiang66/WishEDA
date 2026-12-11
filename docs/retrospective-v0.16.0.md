# v0.16.0 复盘：反思账本先做成可验证的小闭环

## 结论

这次没有把“AGI 认知闭环”做成一个宏大模块，而是先落一个能复现的小闭环：**调用前预测 → 调用后观察 → 写账本 → 更新工具先验 → 下一次同动作可比较**。

能站住的证据是 113/113 单测，加一次真实嘉立创EDA DRC；不能站住的边界也写清楚：没有真实 LLM 自主循环、没有写探针入账、没有把 UCB 用于提示排序。

## 做对了什么

1. **先定义可证伪的量**
   - Brier skill 可以为负。模拟样例就是 `-0.667`，没有改成好看的数字。
   - 反思率只在“失败后下一次同动作”上算，不用“模型说自己反思了”当证据。
   - 能量效率只用“已验证调用/秒”，不冒充焦耳。

2. **账本与策略分离**
   - `ReflectionLedger` 只追加事实，不改写历史。
   - `ToolPolicy` 只存聚合先验，可删除、可重建。
   - 失败、拒绝、未知工具都进账本；只有真正执行的调用进成功率。

3. **真实工具优先**
   - 没有用程序化几何或假 DRC 代替。
   - 真实 EDA 调用是 `lceda-pro.call` → `invoke` → `pcb_Drc.checkDetailed`，返回 `passed/0`。
   - 源工程 SHA256 前后一致，证明只读链路没有偷写。

## 踩到的坑

1. **数值型 observed 被当成布尔**
   - 第一版 `summarizeReflection` 用 `typeof observed === 'boolean'` 过滤，账本里写的是 `1/0`，导致 `samples=0`。
   - 修复：兼容布尔与 `1/0`，统一归一化后再统计。

2. **把 trace 当账本读**
   - `readReflection(dir)` 最初读取目录下所有 `.jsonl`，把 `real-trace.jsonl` 也读进来，CLI 显示 2 次调用，其中 1 次 `unknown`。
   - 修复：目录/文件读取只接受 `schema === wisheda.reflection.v1` 的行；trace 不再污染统计。
   - 新增测试：同目录放一个 trace 行，账本仍只算 5 条。

3. **所有 invoke 都塌成一个动作**
   - 第一版 `actionKey` 对 `lceda-pro.call` 只取 `path`，所有 `invoke` 都是 `lceda-pro.call:invoke`，策略无法区分 DRC、读 PCB、保存。
   - 修复：从 `input.code` 取最后一个 `eda.xxx.yyy(` 作为主动作；真实账本从 `invoke` 变为 `invoke:pcb_Drc.checkDetailed`。

4. **真实 EDA 会话不是天然连着的**
   - 开始 `doctor` 是 `connected:false`，不是代码错，是专业版没开工程。
   - 用 `LcedaCli.openProject(..., {headless:true})` 打开测试工程后，`doctor` 才 `connected:true`，bridge `4.1.126.e878aa07`。

5. **模拟样例的 Brier skill 是负的**
   - 5 次调用、策略从 0.5 起步，预测整体偏低，`brierSkill=-0.667`。
   - 没有调参掩盖；这正好证明指标在工作。单测里另给了一个校准更好的样例，`brierSkill=0.6063`。

## 评估

| 项目 | 结果 | 证据 |
|---|---|---|
| 账本能记录成功/失败/拒绝 | 通过 | `TC-06d`、`REFL-03` |
| 账本不被 trace 污染 | 通过 | `REFL-03` 同目录 trace 行 |
| 工具先验可持久化 | 通过 | `REFL-02` 重新加载后预测仍 0.75 |
| UCB 给未尝试动作更高探索分 | 通过 | `REFL-02` |
| 真实 EDA DRC 可入账 | 通过 | `real-summary.json`，`passed/0`，5322ms |
| 真实只读不写源工程 | 通过 | SHA256 前后一致 |
| 真实 LLM 自主循环 | 未验证 | CLI 无 API key；本地 8080 未启动 |
| 写探针入账 | 未实现 | 下一步 |
| 实物/打样 | 未验证 | 不冒充 |

## 下一步

1. 把 `write-probe` 的“预测 DRC 风险 → 移动 → DRC → 回滚”接入同一账本，形成真正的写操作反思闭环。
2. 用 UCB 重排系统提示里的工具先验，而不只是展示调用次数。
3. 按 `工程 + PCB + 动作` 分层，避免不同板互相污染先验。
4. 给 `verifiedPerSecond` 加真实资源计量（如果 EDA 能返回 CPU/内存/等待时间）。
5. 有模型 API 后，跑一次真实自主 Agent 循环，比较有无账本先验的成功率/步数/耗时。
