# WishEDA 许愿式智能体 v0.1

> 版本：`0.6.0`　日期：2026-12-09　状态：会话/计划/评估/发现层通过；G3–G5 未跑
>
> 一句话：`wisheda wish` 把“用户提一个目标”变成可续跑、可追溯、有门禁的会话，而不是一次性猜一个 BOM。

## 1. 为什么做这一层

v0.4 的 `open` 已经能把“阳台温湿度计”变成设计计划，v0.5 能识别“自动跟随行李架”并先做系统评估。但它们都是一次性调用：

- 用户改一个选件，只能重跑整条命令；
- 默认值来自解析器，用户看不见“为什么这样选”；
- 改完答案后，旧计划还躺在目录里，容易被当成当前结果；
- 移动平台/未知域没有“下一步该问什么”的状态。

v0.6 不再加“更聪明的生成”，而是加“会话状态、假设、决策、门禁”。这层不接大模型 API，全部是确定性规则和模板，目的是先把“许愿怎么被接住”做可验证。

## 2. 不是什么

- 不是自由聊天：`wish` 只问结构化问题，答案必须是候选 id；
- 不是“任意产品自动出板”：低压已验证域才出设计计划；移动平台只出评估；未知域只出发现报告；
- 不是“聊完就算通过”：G3 原理图/PCB、G4 DRC/生产资料、G5 台架/实物永远 `not-run`，除非有真实文件/运行证据；
- 不是大模型接入：本轮没有写 API key，也没有调用 `qwen4-35b`；模型接入仍是独立事项。

## 3. 会话状态机

```text
目标
  ↓ classifyGoal
mobile-follow-cart / low-voltage-mcu-sensor / unknown
  ↓ 建会话（wish.json + wish.md）
问题 + 建议默认值 + 决策记录
  ↓ --answer / --defaults
planWish
  ├─ 低压已验证域 → plan/design.json + design.md + bom.csv + checklist.md
  ├─ 移动平台     → plan/assessment.json + assessment.md
  └─ 未知域       → plan/discovery.json + discovery.md
  ↓
G0–G5 门禁 + WISH-01–05 检查
```

### 3.1 分类

`src/open/classify.mjs` 先判域，再决定问哪组问题：

| 分类 | 触发 | 置信度 | 产物 |
|---|---|---|---|
| `mobile-follow-cart` | 跟随行李架/小车/载物平台/轮子+避障+遥控等移动语境 | 0.95 | 系统评估 |
| `low-voltage-mcu-sensor` | 低压、USB-C/3.3V、MCU、传感器，且无风险域 | 0.86 | 设计计划 |
| `unknown`（混合域） | 低压关键词 + 电机/电池/高压/显示/射频/机械等风险域 | 0.42 | 发现报告 |
| `unknown`（纯风险域） | 只有机械/移动/高压等未验证域 | 0.36 | 发现报告 |
| `unknown`（未分类） | 没有可用信息 | 0.24 | 发现报告 |

分类结果会写 `basis`（命中的词/规则）和 `uncertainties`（没把握的地方），不把置信度藏起来。

### 3.2 问题与默认值

每组问题都有 `defaultId`、`why`、`recommendation`。默认值不是“正确答案”，只是让新手不用从零填。

**低压域 `W-01`～`W-05`**

| id | 问题 | 默认 |
|---|---|---|
| W-01 | 供电方式 | `usb-c` |
| W-02 | 传感器 | `sht30` |
| W-03 | 外壳 | `no` |
| W-04 | 预算 | `none` |
| W-05 | 数量 | `1` |

**移动平台 `C-01`～`C-06`**

| id | 问题 | 默认 |
|---|---|---|
| C-01 | 载重/速度 | `20kg` |
| C-02 | 场景 | `indoor` |
| C-03 | 遥控安全策略 | `deadman` |
| C-04 | 电池 | `defer` |
| C-05 | 预算 | `defer` |
| C-06 | 是否接受“先台架后画板” | `yes` |

**未知域 `G-01`～`G-05`**

| id | 问题 | 默认 |
|---|---|---|
| G-01 | 类别 | `other` |
| G-02 | 供电 | `usb-c` |
| G-03 | 通信 | `offline` |
| G-04 | 外壳 | `none` |
| G-05 | 数量 | `1` |

目标里已经写明的约束标 `source=goal`；默认值标 `source=default`；用户改选标 `source=user`。这三类在 `wish.md` 里分开显示，避免“默认值后来被当成用户确认”。

### 3.3 命令

```powershell
# 新建会话（只给建议，不生成 BOM）
node bin/wisheda.mjs wish "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out wish-sessions/balcony

# 逐条回答；可以只回答关心的
node bin/wisheda.mjs wish --session wish-sessions/balcony --answer W-02=aht20
node bin/wisheda.mjs wish --session wish-sessions/balcony --answer W-04=50

# 一次回答多条；分号分隔
node bin/wisheda.mjs wish --session wish-sessions/balcony --answers "W-02=aht20;W-04=50"

# 全部接受默认值并直接出计划
node bin/wisheda.mjs wish --session wish-sessions/balcony --defaults --plan

# 已有会话直接出计划
node bin/wisheda.mjs wish --session wish-sessions/balcony --plan
```

退出码：

- `0`：设计计划/评估/发现报告已生成且可读；
- `2`：参数错误、会话错误，或评估/发现报告（没有进入设计计划）；
- `5`：设计计划 `planningReady=false`（被预算/供电等门拦住）。

### 3.4 产物

会话目录：

```text
wish-sessions/balcony/
├── wish.json      # 机器可读：分类、问题、决策、门禁、检查、产物摘要
├── wish.md        # 给人看：目标、依据、问题、决策、门禁、下一步
└── plan/
    ├── design.json
    ├── design.md
    ├── bom.csv
    └── checklist.md
```

移动平台只有 `plan/assessment.json` / `assessment.md`；未知域只有 `plan/discovery.json` / `discovery.md`。不会为了“看起来完整”硬凑 BOM。

## 4. 门禁与检查

### 4.1 门禁 G0–G5

| 门 | 含义 | 谁能改 |
|---|---|---|
| G0 | 目标/场景已明确 | 分类 + 用户回答 |
| G1 | 架构/选件已选 | 用户回答 + 已验证块库 |
| G2 | 设计计划已生成 | `planWish` |
| G3 | 原理图/PCB 已生成 | 真实 EDA 执行，不由会话改 |
| G4 | DRC/生产资料已跑 | 真实 EDA 执行，不由会话改 |
| G5 | 台架/实物已测 | 真实测试，不由会话改 |

G3–G5 的实现是硬编码 `not-run`。这不是“悲观”，而是防止“聊完就宣称能打样”。

### 4.2 检查 WISH-01–05

| id | 检查 | 失败意味着 |
|---|---|---|
| WISH-01 | 分类可解释 | 置信度 < 0.5 或没有依据 → 需要继续问 |
| WISH-02 | 关键假设可见 | 还有 `source=default` 的决策 → 标 `assumption` |
| WISH-03 | 产物边界 | 移动/未知域出现 BOM，或设计域缺计划 → `fail` |
| WISH-04 | 决策可追溯 | `decisions` 为空 → `fail` |
| WISH-05 | EDA 诚实门 | G3/G4 不是 `not-run` → `fail`（防止伪造） |

### 4.3 stale 规则

- 计划生成后再改答案：`planStale=true`，`wish.md` 顶部提示“旧计划已过期”；
- 旧产物写入 `supersededArtifacts`，不删除但明确标注；
- 移动平台目录里如果已有 v0.5 的 `design.json`/`bom.csv`，返回 `OUT_DIR_HAS_STALE_DESIGN`，不混用；
- 计划目录里有跨阶段旧产物，返回 `OUT_DIR_HAS_STALE_ARTIFACTS`；
- 同一目录重复 `start` 返回 `SESSION_EXISTS`，不静默覆盖。

## 5. 真实运行证据

### 5.1 低电压

目标：`阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳`

回答：`W-02=aht20`、`W-04=50`

结果：

- 分类 `low-voltage-mcu-sensor`，置信度 0.86；
- `planningReady=true`；
- BOM 12 行 / 15 个器件 / ¥14；
- 产物：`docs/examples/wish-low-voltage/plan/design.json`、`design.md`、`bom.csv`、`checklist.md`；
- 命令记录：`reports/v0.6.0-wish-low-voltage.txt`。

### 5.2 移动平台

目标：完整“自动跟随行李架”句（换轮子、加控制/电池、避障、遥控、悬空障碍、冗余干扰）。

回答：`C-01=50kg`、`C-02=airport`、`C-03=deadman`、`C-06=yes`。

结果：

- 分类 `mobile-follow-cart`，置信度 0.95；
- 7 个缺失子系统；
- `OUT_OF_VERIFIED_DOMAIN`、`canProduceNow=false`、`production=no-go`；
- 用户回答写入 `assessment.wish.confirmedChoices`（C-01 50kg / C-02 airport / C-03 deadman / C-06 yes），但不会把评估变成可生产；
- 只生成 `assessment.json` / `assessment.md`，退出码 2；
- 产物：`docs/examples/wish-mobile/plan/assessment.json`、`assessment.md`；
- 命令记录：`reports/v0.6.0-wish-mobile.txt`。

### 5.3 未知域

目标：`做一个能自动折叠的桌面机械臂，帮我拿杯子`

结果：分类 `unknown`，只生成 `discovery.json` / `discovery.md`，列已验证/未验证能力，不选件、不出 BOM。测试 WISH-04 覆盖。

## 6. 为什么这样切

外部方案对照后的共同模式不是“让模型一次吐完整 PCB”，而是：

- 任务分解 + 分阶段确认：ChatEDA 把 LLM 当控制器、EDA 工具当执行器；IoTGen 把组件检索/原理图/布局分段推进；
- 组件/数据手册 grounding：PCBSchemaGen 用知识图谱 + 结构化验证，不是纯文本生成；
- 生成—执行—修复循环：pcbGPT 保留会话历史、工具调用和修复循环，而不是一次性输出。

WishEDA v0.6 只取“会话状态 + 分阶段确认 + 确定性门禁”这一层，先保证不撒谎、可续跑；组件检索、原理图编译、布局布线仍按 v0.4 文档的 P0–P5 推进。

## 7. 边界

- 没有真实移动平台、台架、UWB/3D 深度/电机/BMS 测试；
- 没有 v0.6 新生成的 PCB/DRC/Gerber；旧 `reports/eda-placement.json` 和 `viewer/manufacturing/` 仍是 v0.3 证据，不能被写成 v0.6 新结果；
- 没有接大模型 API；`wish` 是确定性引擎，不是自然语言自由对话；
- 不能因为会话能继续，就宣称“任意产品都能做出来”。当前能承诺的是：低压已验证域出计划，移动平台出评估，未知域出发现报告。

## 8. 下一步

1. 把“问题”从固定模板升级为按目标动态生成，但答案仍限制在已验证候选；
2. 接入选件/数据手册 grounding，让 `W-02` 的候选有引脚/电压/封装证据；
3. 把 G3 接到真实 EDA 执行器：只有真实生成原理图/PCB 并读回，才允许 G3 变 `pass`；
4. 移动平台先做台架 P0（急停、单侧失效、悬空障碍），再谈画板；
5. 模型接入单独做，不把 API key 写进仓库，也不把“模型说通过”当证据。

## 9. 参考

- pcbGPT: Automatic PCB Schematic Synthesis from Natural Language Requirements — https://arxiv.org/html/2606.01188
- ChatEDA: A Large Language Model Powered Autonomous Agent for EDA — https://arxiv.org/abs/2308.10204
- PCBSchemaGen: Constraint-Guided Schematic Design via LLM for PCB — https://arxiv.org/pdf/2602.00510v1
- IoTGen: A Large Language Model Based IoT Device Code Generation Framework — https://dl.acm.org/doi/pdf/10.1145/3745756.3809239
- 本项目 v0.5 评估：`docs/WishEDA_移动跟随平台评估_v0.1.md`
- 本项目 v0.6 复盘：`docs/retrospective-v0.6.0.md`

## v0.7.0 追加：从计划到制造交付包

v0.6 的 `wish` 解决“目标→决策→计划/评估/发现”，但计划目录仍是 JSON/BOM/清单。v0.7 新增 `packageWish({sessionDir,outDir,confirmSubmit})`，只在 `stage=design-plan` 时允许打包：

- 低电压域：读 `plan/design.json` 和 `plan/bom.csv`，输出 BOM、试装 STL、装配说明书、测试记录、`manifest.json`；
- 没有 EDA 证据时：`jlc/` 不伪造 Gerber/坐标，`status=blocked`，`JLC-ORDER.md` 明确“不能提交打样”；
- 移动平台/发现报告：直接返回 `PACKAGE_DOMAIN_NOT_READY`，不创建 handoff 目录；
- `--confirm-submit` 只写人工确认，不联网下单；blocked 包即使确认也返回 `PACKAGE_NOT_READY`。

边界不变：`wish` 仍是确定性会话层，不接大模型 API；`package` 是文件整理/校验层，不是 PCB 生成器。参考产品包可人工打样，不等于量产放行。详见 `docs/WishEDA_制造交付包_v0.1.md`。
