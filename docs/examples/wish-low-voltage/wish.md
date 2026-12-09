# WishEDA 许愿会话：阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳

> 会话：`wish-20261209003440-3e0865ef`｜版本：0.6.0｜阶段：**design-plan**｜产品类：**低压 MCU 传感器/控制板**（置信度 0.86）
> 更新时间：2026-12-09T00:34:47.735Z

## 1. 我听到的目标

阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳

## 2. 分类依据与不确定项

- 依据：环境传感、低压供电、联网
- 不确定：无
- 结论：可以进入该域的前期规划

## 3. 需要你拍板的事（已给建议默认值）

| 编号 | 问题 | 当前建议 | 来源 | 为什么重要 |
|---|---|---|---|---|
| W-01 | 这块板怎么供电？ | USB-C 5V（推荐） | goal | 电源决定板级拓扑和安全边界；电池不是“接两根线”就能给新手用。 |
| W-02 | 第一版用哪颗环境传感器？ | AHT20 降本替代 | user | 传感器决定 I2C 地址、开孔和量程；先选一颗，不要同组堆两颗。 |
| W-03 | 要不要 3D 打印外壳？ | 需要 3D 打印外壳 | goal | 外壳会影响 USB-C 开口、传感器透气孔、按键和板框；不是画完板再随便套一个盒子。 |
| W-04 | BOM 预算上限大概多少？ | ¥50 以内 | user | 预算是选件约束，不是“越便宜越好”；低于 BOM 成本时规划检查会直接 fail。 |
| W-05 | 这次做多少件？ | 1 件（打样） | default | 数量决定打样还是试产；当前版本只做到设计计划，不覆盖产线。 |

> 来源为 `default` 的行是 Agent 建议，不是你已经确认；用 `--answer <问题编号>=<候选 id>` 覆盖后会变成 `user`。

## 4. 决策记录

| 时间 | 问题 | 选择 | 来源 |
|---|---|---|---|
| 2026-12-09T00:34:40.946Z | W-01 | USB-C 5V（推荐） | goal |
| 2026-12-09T00:34:40.946Z | W-02 | SHT30 温湿度（推荐） | goal |
| 2026-12-09T00:34:40.946Z | W-03 | 需要 3D 打印外壳 | goal |
| 2026-12-09T00:34:40.946Z | W-04 | 暂不设预算 | default |
| 2026-12-09T00:34:40.946Z | W-05 | 1 件（打样） | default |
| 2026-12-09T00:34:41.153Z | W-02 | AHT20 降本替代 | user |
| 2026-12-09T00:34:41.153Z | W-04 | ¥50 以内 | user |

## 5. 当前门禁

| 门 | 名称 | 状态 | 说明 |
|---|---|---|---|
| G0 | 目标与场景 | pass | 分类为「低压 MCU 传感器/控制板」，置信度 0.86。 |
| G1 | 架构与选件 | pass | 已有已验证块选件与 BOM 草案；不是实时库存价。 |
| G2 | 设计计划 | pass | 规划检查通过；原理图/PCB 仍未执行。 |
| G3 | 原理图/PCB | not-run | 没有真实 EDA 会话，不得标记为已生成。 |
| G4 | DRC/生产资料 | not-run | 没有本次 DRC、Gerber、BOM 交付包或坐标文件。 |
| G5 | 台架/实物验证 | not-run | 没有台架、负载、干扰或场景测试数据。 |

## 6. 会话检查

| 编号 | 检查 | 状态 | 说明 |
|---|---|---|---|
| WISH-01 | 目标分类可解释 | pass | 置信度 0.86；依据：环境传感、低压供电、联网；不确定：无。 |
| WISH-02 | 关键假设可见 | assumption | 1 个问题仍采用建议默认值；已写入决策记录，可在 --answer 覆盖。 |
| WISH-03 | 产物边界 | pass | 设计计划有 design.json 与 bom.csv。 |
| WISH-04 | 决策可追溯 | pass | 7 条决策；每条记录来源（目标/默认/用户）和时间。 |
| WISH-05 | EDA 诚实门 | pass | G3/G4 均为 not-run；会话不会因为“聊完了”就宣称有原理图、PCB 或 Gerber。 |

## 7. 产物

| 类型 | 路径 |
|---|---|
| planDir | `plan` |
| design | `plan/design.json` |
| designMarkdown | `plan/design.md` |
| bom | `plan/bom.csv` |
| checklist | `plan/checklist.md` |


## 8. 下一步

人工审阅 plan/design.md 与 plan/checklist.md；需要真实 EDA 时再执行 plan 里的 9 步，当前仍未生成原理图/PCB。

## 9. 边界

会话可以继续，但没有验证证据就不生成 BOM/原理图/PCB/DRC/Gerber；移动平台和未知域只做评估/发现。

## 10. 参考

- [pcbGPT: Automatic PCB Schematic Synthesis from Natural Language Requirements](https://arxiv.org/html/2606.01188)
- [PCBSchemaGen: Constraint-Guided Schematic Design via LLM for PCB](https://arxiv.org/pdf/2602.00510v1)
- [IoTGen: Towards LLM-Driven IoT Hardware PCB Generation](https://dl.acm.org/doi/pdf/10.1145/3745756.3809239)
- [ChatEDA: A Large Language Model Powered Autonomous Agent for EDA](https://arxiv.org/abs/2308.10204)
