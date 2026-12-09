# WishEDA v0.6.0 复盘

> 日期：2026-12-09　范围：许愿式会话（`wisheda wish`）　结论：可以发 `0.6.0`，但只能按“会话/计划/评估/发现层”发布，不能按“任意产品自动出板”发布。

## 1. 这版要解决什么

v0.5 已经能让“自动跟随行李架”不再被误判成温湿度计，但仍是 `open` 一次性调用：

- 用户改选件/预算，只能重跑整条命令；
- 默认值不可见，用户不知道 Agent 替他假设了什么；
- 旧计划不会因为改答案而失效，容易把过期 BOM 当当前设计；
- 移动平台/未知域没有“下一步问什么”的状态。

v0.6 的目标不是“更会生成”，而是把许愿变成**可续跑、可追溯、有门禁**的会话。

## 2. 实际交付

### 2.1 代码

| 文件 | 作用 |
|---|---|
| `src/open/classify.mjs` | 目标分类、置信度、依据/不确定项 |
| `src/open/wish.mjs` | 会话 schema、问题/默认值/决策、三路计划、G0–G5、WISH-01–05、stale 规则 |
| `bin/wisheda.mjs` | `wish` 命令、参数解析、中文输出、退出码 |
| `test/wish.test.mjs` | WISH-01–10 |
| `package.json` / `package-lock.json` | 版本 `0.6.0`，测试脚本加入 wish |

### 2.2 三路产物

| 目标类型 | 产物 | 是否出 BOM |
|---|---|---|
| 低压已验证域 | `plan/design.json`、`design.md`、`bom.csv`、`checklist.md` | 是，且过预算/供电/检查门 |
| 移动平台 | `plan/assessment.json`、`assessment.md` | 否 |
| 未知域 | `plan/discovery.json`、`discovery.md` | 否 |

### 2.3 证据

- `npm test`：**75/75 通过**（49 原有 + 9 OPEN + 1 蜂鸣器安全门 + 6 ASSESS + 10 WISH）；
- 低电压 CLI：AHT20 + 预算 50 → BOM 12 行 / 15 器件 / ¥14，`planningReady=true`；
- 移动 CLI：7 个缺失子系统，`OUT_OF_VERIFIED_DOMAIN / no-go`，退出码 2，只出 assessment；
- 未知 CLI：只出 discovery，不出 BOM；
- 运行记录：`reports/v0.6.0-test.txt`、`reports/v0.6.0-wish-low-voltage.txt`、`reports/v0.6.0-wish-mobile.txt`；
- 示例：`docs/examples/wish-low-voltage/`、`docs/examples/wish-mobile/`。

## 3. 做对的地方

1. **先分类再问**：移动平台/低压/未知域走不同问题组，避免“所有目标都问传感器”。
2. **默认值可见**：每题都有 `why` 和 `recommendation`；`source=default` 不会被伪装成用户确认。
3. **决策可追溯**：`source=goal/default/user` 三类分开记录，`wish.md` 能直接看出哪些是 Agent 替用户假设的。
4. **改答案会 stale**：计划后改答案 `planStale=true`，旧产物进 `supersededArtifacts`，不继续冒充当前设计。
5. **门禁诚实**：G3/G4/G5 硬编码 `not-run`；不因为“会话完成”就宣称原理图/PCB/DRC 通过。
6. **三路不混**：移动平台不硬凑 BOM，未知域不选件；这比“看起来完整”更重要。
7. **复查修复**：发现会话模板对移动平台仍用 `--answer W-02=aht20` 举例，已改为通用占位符；移动评估的 `assessment.json` 现在写入 `wish.confirmedChoices`，C-01/C-02 等用户选择会出现在评估里，但仍不改 `no-go`。

## 4. 没做到 / 不能宣称

- 没有接大模型 API；`wish` 是确定性规则/模板，不是自由自然语言对话。
- 没有 v0.6 新生成的 PCB/DRC/Gerber；旧 `reports/eda-placement.json` 和 `viewer/manufacturing/` 是 v0.3 证据，不能写成 v0.6 新结果。
- 没有真实移动平台、台架、UWB/3D 深度/电机/BMS 测试。
- 不能因为会话能继续，就宣称“任意产品都能做出来”。当前承诺边界是：低压已验证域出计划，移动平台出评估，未知域出发现报告。
- 低电压域仍只覆盖已验证块（ESP32-C3 + SHT30/AHT20 等）；ESP32-S3、继电器、220V、电池充电、显示屏、射频/多板仍拒绝。

## 5. 风险与对策

| 风险 | 现状 | 对策 |
|---|---|---|
| 用户把默认值当成自己确认的 | `source=default` 可见，但新手可能不看 | `wish.md` 顶部/决策区明确标“默认假设”；下一步在 CLI 输出里也加一句 |
| 旧计划被误用 | `planStale` + `supersededArtifacts` | 计划前检查 stale；`--plan` 重新生成；文档写清“旧文件不要用” |
| 会话被当成“已能生产” | G3–G5 永远 not-run；`production=no-go` | README/验收表/复盘三处统一口径；发布说明不写“可制造” |
| 分类置信度低但仍继续 | `WISH-01` 在 <0.5 时 `needs-answer` | 未知域只出发现报告，不选件；下一步让问题动态化 |
| 目录混用旧产物 | `OUT_DIR_HAS_STALE_ARTIFACTS` / `OUT_DIR_HAS_STALE_DESIGN` | 不静默删除；明确报错，让用户换目录或清理 |

## 6. 发布门检查

| 门 | 结果 | 证据 |
|---|---|---|
| 代码可运行 | 通过 | `npm test` 75/75 |
| 三条 CLI 路径可复现 | 通过 | 低电压/移动/未知实跑记录 |
| 文档与代码一致 | 通过 | README、`docs/acceptance.md`、`docs/architecture.md`、本文件、`docs/WishEDA_许愿式智能体_v0.1.md` |
| 示例可读 | 通过 | `docs/examples/wish-low-voltage/`、`docs/examples/wish-mobile/` |
| 无 API key/隐私信息 | 通过 | 本轮未写 key；发布前再跑一次 secret 扫描 |
| 不冒充 EDA/生产 | 通过 | G3–G5 not-run；无 v0.6 新 PCB/DRC/Gerber；`reports/v0.6.0-eda-verify.txt` 只是旧证据复核（15/15 PASS，physicalTested=false） |
| GitHub 发布 | 待执行 | commit / tag `v0.6.0` / Release / 源码包 |

## 7. 版本决定

**发 `0.6.0`**。理由：会话状态、决策追溯、stale 门禁、三路产物和 10 个测试都已完成并可复现；边界写清楚，不会误导为“任意产品自动出板”。

**不跳 `1.0`**。理由：没有真实 EDA 生成（G3）、没有 DRC/生产资料（G4）、没有台架/实物（G5），不满足“从目标到可制造”的完整闭环。

## 8. 下一步优先级

1. 动态问题生成（仍限制在已验证候选），减少固定模板感；
2. 选件/数据手册 grounding：候选带引脚/电压/封装证据；
3. G3 接真实 EDA 执行器：真实生成原理图/PCB 并读回，才允许 `pass`；
4. 移动平台 P0 台架：急停、单侧失效、悬空障碍；
5. 模型接入单独做：API key 不进仓库，模型输出只作为建议，不作为证据。

## 9. 参考

- pcbGPT — https://arxiv.org/html/2606.01188
- ChatEDA — https://arxiv.org/abs/2308.10204
- PCBSchemaGen — https://arxiv.org/pdf/2602.00510v1
- IoTGen — https://dl.acm.org/doi/pdf/10.1145/3745756.3809239
- v0.5 复盘：`docs/retrospective-v0.5.0.md`
- 许愿式智能体说明：`docs/WishEDA_许愿式智能体_v0.1.md`
