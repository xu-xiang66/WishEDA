# WishEDA 开放式设计 v0.1

> 日期：2026-12-09
> 对应版本：v0.4.0（开放式设计规划器 MVP）
> 结论：**“提出目标 → Agent 建议 → 用户选件 → 自动布局布线 → 生产资料”在技术上可拆成一条可验证的编译器链路，但不能让 LLM 一次性吐网表/PCB。v0.4.0 只落地了链路的前半段：目标、规格、候选、选择、BOM、网表草案、规划检查与 EDA 执行计划；原理图/PCB/DRC/生产资料仍未由 open 命令执行。**

## 1. 为什么不是“一句话直接出板”

这轮检索到的资料有一个共同结论：LLM 可以提出电路结构，但必须把“生成”与“验证”分开。

- 嘉立创EDA专业版官方文档称，扩展 API 基本覆盖编辑器大部分功能，CLI 可以脚本或 AI 操作客户端，完成工程从 0 到 1 到制造文件输出的流程；官方 CLI 指南展示了原理图放器件、画导线、导出网表、PCB 画板框、导入变更、放器件、自动布线的完整步骤。但官方同时明确：**原理图元件坐标、导线顶点、PCB 元件位置都要调用方自己生成**；导线端点必须与引脚坐标完全一致。[官方简介](https://prodocs.lceda.cn/cn/introduction/introduction/) · [CLI 指南](https://prodocs.lceda.cn/cn/api/guide/cli.html)
- `PCB_Document.autoRouting()` 当前是 **BETA**，内部有固定 **900 秒**硬上限，CLI `--timeout` 不能覆盖；超时/失败中间几何不提交。需要长任务时应用 `startAutoRouting()` 作业模型查询进度、取消、读日志。[autoRouting](https://prodocs.easyeda.com/cn/api/reference/pro-api.pcb_document.autorouting.html) · [startAutoRouting](https://prodocs.lceda.cn/cn/api/reference/pro-api.pcb_document.startautorouting.html)
- SKiDL 证明“用代码描述电路 → ERC → 网表 → 可编辑 KiCad 原理图/自动布局布线”的路线可行；它支持电气规则检查、层次设计，并能生成可编辑的原理图和自动放置/连线。[SKiDL](https://devbisme.github.io/skidl/)
- PCBSchemaGen 用 LLM 生成 SKiDL，再用数据手册知识图谱 + 子图同构做约束校验；它在 23 个数字/模拟/电源任务上验证，核心不是“模型更会写”，而是**生成后有过得去的验证器**。[PCBSchemaGen](https://arxiv.org/pdf/2602.00510v1)
- IoTGen 用 LLM 做 IoT PCB 生成，报告元件匹配 90%、原理图生成成功率 82%，并明确说不能保证完全正确，需要用户在每一阶段确认。[IoTGen](https://dl.acm.org/doi/pdf/10.1145/3745756.3809239)
- SchGen 把原理图生成从“几何坐标”转成“相对放置 + 按引脚名连线”的语义表示，说明**表示层设计**直接决定 LLM 能不能稳定生成可编辑原理图。[SchGen](https://arxiv.org/pdf/2605.30345)

因此路线不是“LLM → PCB”，而是：

```text
目标 → 规格 → 功能块图 → 已验证块选件 → 网表 → 原理图 → PCB 布局/布线 → ERC/DRC → 生产资料 → 装配/测试
```

每一段都要有确定性检查；LLM 只负责提出候选、解释取舍、把用户的话翻译成结构化意图。

## 2. 开放式设计的分层

```text
┌─────────────────────────────────────────────┐
│ G0 目标域：低压 USB-C / 3.3V MCU 传感器/控制板 │
│    明确拒绝市电、高压、继电器、蜂鸣器、电池充电等未验证域 │
└───────────────────┬─────────────────────────┘
                    │
┌───────────────────▼─────────────────────────┐
│ G1 规格：主控/供电/传感/输出/输入/外壳/预算     │
│    规则解析 + LLM 提议，必须输出同构 JSON       │
└───────────────────┬─────────────────────────┘
                    │
┌───────────────────▼─────────────────────────┐
│ G2 选件：已验证块库 + 替代组 + 兼容规则         │
│    用户确认；未验证块显式拒绝，不静默 noop       │
└───────────────────┬─────────────────────────┘
                    │
┌───────────────────▼─────────────────────────┐
│ G3 设计图：BOM + 网表草案 + GPIO + 电源预算     │
│    规划检查；不通过不进入 EDA                   │
└───────────────────┬─────────────────────────┘
                    │
┌───────────────────▼─────────────────────────┐
│ G4 EDA 编译器：放件 → 连网 → 读回 → 布局/布线   │
│    每次写操作都要读回；DRC 以本次返回为准        │
└───────────────────┬─────────────────────────┘
                    │
┌───────────────────▼─────────────────────────┐
│ G5 生产资料：Gerber/BOM/坐标/IPC + 哈希核验     │
└───────────────────┬─────────────────────────┘
                    │
┌───────────────────▼─────────────────────────┐
│ G6 装配/测试：外壳、装配顺序、上电与功能测试     │
└─────────────────────────────────────────────┘
```

### 2.1 已验证块库

每个块至少带：

- 立创编号、符号、封装、3D 模型；
- 引脚角色（电源/地/输入/输出/I2C/使能）；
- 电气约束（电压、电流、上拉、去耦、I2C 地址）；
- 参考设计（在哪个真实工程里跑过、DRC 结果、证据路径）；
- 布局约束（板边、天线净空、晶振/电源靠近、接口方向）；
- 失败案例（不能怎么接）。

没有这些字段的块只能出现在“未开放候选”，不能进入 `--select`。

### 2.2 设计图与网表

网表不是 LLM 自由文本，而是“块实例 + 端点”的结构化图：

```json
{
  "blocks": [{ "id": "esp32-c3-mini", "ref": "U2" }],
  "nets": [{ "net": "I2C_SDA", "endpoints": ["U2.GPIO4", "U3.SDA", "R2.2"] }]
}
```

检查项至少包括：端点全局唯一、每个非被动引脚有归宿、I2C 地址不冲突、电源裕量、替代组唯一、封装/位号齐全。

### 2.3 EDA 编译器

嘉立创EDA 侧的真实调用链（来自官方 CLI 指南与现有 v0.3 实测）：

1. `DMT_EditorControl.openDocument` 打开原理图页；
2. `SCH_PrimitiveComponent.create` 放器件，`modify` 写位号/属性；
3. `SCH_PrimitiveWire.create` 按网表画导线，端点必须与引脚坐标一致；
4. `SCH_Netlist.getNetlist('Protel2')` 读回网络/端点；
5. `PCB_Document.importChanges` 导入 PCB；
6. `PCB_Document.startAutoRouting` 做作业式自动布线；
7. `PCB_Drc.checkDetailed` 跑带网络 DRC；
8. `PCB_ManufactureData` 导出 Gerber/BOM/坐标/IPC；
9. `eda-verify` 核对哈希、网络、铜箔、过孔、DRC 与交付包。

这条路线的关键不是“能不能调通一个 API”，而是**每一步都能读回、能对账、失败不往下游走**。

## 3. v0.4.0 实际落地了什么

新增命令：

```powershell
node bin/wisheda.mjs open "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out designs/balcony
```

输出：

- `design.json`：规格、候选、选择、BOM、网表草案、检查、放行门、EDA 执行计划；
- `design.md`：给人看的设计计划；
- `bom.csv`：可导入表格的 BOM 估算；
- `checklist.md`：进入 EDA 前的选件确认清单。

默认域：ESP32-C3 + USB-C/AMS1117-3.3 + SHT30/AHT20/BMP280 + LED/AO3400 + 按键 + 0603 阻容。默认 12 类 / 15 个器件 / ¥18.30。

明确拒绝：

- ESP32-S3：没有已验证符号/封装/参考板/DRC；
- 两路继电器：没有驱动、隔离、安规间距与高压测试；
- 5V 有源蜂鸣器：现有 BZ1 直连 VBUS/GND，没有 GPIO 驱动/三极管/续流，会常响或灌流不足；
- 220V 市电/高压：当前域不做；
- 锂电池/充电管理：没有充电、保护、热验证；
- 显示屏/OLED、射频前端、多板背板：没有验证块。

这不是“功能缺失的借口”，而是把原来会静默 `noop` 的电路级愿望改成**明确报错 + 下一步**。对新手来说，静默成功比报错更危险。

### 3.1 复现

```powershell
npm test
node bin/wisheda.mjs open "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out designs/demo
node bin/wisheda.mjs open "温湿度计" --select aht20 --out designs/aht20
node bin/wisheda.mjs open "把主控换成 ESP32-S3，加两路继电器" --json
node bin/wisheda.mjs open "做一个 220V 市电控制板" --json
node bin/wisheda.mjs wish "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out wish-sessions/balcony
```

预期：

- 默认计划：12 行 BOM / 15 个器件 / ¥18.30；规划检查通过；`schematic/pcb/drc/manufacturing = not-run`；
- AHT20：BOM ¥14.00，替代组检查通过；
- ESP32-S3/继电器：`UNVERIFIED_MCU` / `UNVERIFIED_BLOCK`，退出码 2；
- 220V：`UNSAFE_DOMAIN`，退出码 2；
- `npm test`：49 个旧测试 + 9 个 open 测试 + 1 个蜂鸣器安全门测试 + 6 个移动目标评估测试 + 10 个许愿会话测试，共 75/75 通过。

## 4. 还没做到什么

- **没有 open 命令驱动的原理图/PCB 生成**：`design.json` 里的 EDA 计划是“计划”，状态全部是 `not-run`；真实执行仍要单独跑 v0.3 的受控脚本/CLI，并逐项读回。
- **没有自动布局质量证明**：`startAutoRouting` 能布通不等于布局合理；器件摆位、电源回路、天线净空、热、EMC 仍需规则与人工复核。
- **没有第二个真实产品**：目前只有 `WishEDA Product V1` 这一块真实板；开放式规划器还没有独立跑出一块新板。
- **没有多模型通用性**：本轮没有把本地 Qwen 临时 API 接入 open 规划器；open 当前是确定性规则解析，不是 LLM 生成。这样可复现，但语言覆盖有限。
- **没有高压/电池/射频/显示能力**：这些域需要额外验证块与测试台，不能在当前版本开放。

## 5. 下一阶段（按证据门推进）

### P0：API 能力矩阵（先验证，不写产品代码）

用一块空白参考工程，逐项验证：创建工程/原理图/PCB、放器件、改属性、画导线、读网表、导入变更、自动布线、DRC、导出。每项记录 API 名称、返回、读回、失败模式。没有这一张矩阵，不把 open 接到写操作。

### P1：块库扩展（每个块都要有证据）

先补 ESP32-S3、继电器、电源开关、电平转换、I2C 多传感器；每个块必须带符号/封装/3D、引脚角色、参考设计、DRC 证据和失败案例。没有证据的块继续留在“未开放”。

### P2：原理图编译器

从 `design.json` 生成放件/连网脚本，写完立即 `SCH_Netlist.getNetlist` 读回；网络数/端点数/重复端点不一致就不进入 PCB。

### P3：布局/布线/DRC 闭环

布局规则先行（板边、接口、天线、电源、去耦），再用 `startAutoRouting` 作业模型；布通后按网络做连通性并查集，DRC 失败则回滚，不把中间几何当成品。

### P4：外壳/装配/测试

用 `scene.json` + 板级 bounds 做板壳干涉；输出装配顺序、上电检查、功能测试表和失败回退。没有实物测试，不写“量产就绪”。

### P5：多后端

嘉立创EDA 是主后端；SKiDL/KiCad 作为可复现的备后端，用于验证“设计图 → 网表 → 可编辑原理图”的通用性。后端可以换，验证门不能少。

## 6. 边界

- 不承诺“任意产品”：只承诺“在已验证域内，目标可以开放，组合可以开放，验证必须闭合”。
- 不承诺“自动布线 = 可制造”：DRC 0 只是软件规则检查，不是电气、热、EMC、安规或实物测试。
- 不把 LLM 的话当证据：LLM 可以提议，不能签字；签字的是读回、DRC、哈希、实物测试。
- 不把计划当交付：`design.md` 是计划，不是原理图/PCB/Gerber。

## 7. v0.5.0 补充：移动类目标不硬凑 BOM

`open` 现在先做产品类识别：自动跟随行李架/小车/载物平台会进入 `src/open/assess.mjs`，输出 `assessment.json` / `assessment.md`，而不是 `design.json` / `bom.csv`。

- 典型目标：自动跟随行李架，替换轮子、加电池/控制模块/避障/遥控，要求悬空障碍与干扰冗余。
- 当前结论：`OUT_OF_VERIFIED_DOMAIN`，`canProduceNow=false`，`production=no-go`；缺机械、驱动/制动、电池/BMS、跟随、避障/悬空、遥控/急停、功能安全。
- 产出：缺口子系统、风险门、冗余策略、T-01–T-10 测试矩阵、P0–P5 路线、5 个需求问题。
- 边界：不是 BOM/原理图/PCB，不写 `.eprj3`、不跑 DRC。

详见 `docs/WishEDA_移动跟随平台评估_v0.1.md`、`docs/examples/follow-cart-assessment/` 与 `docs/retrospective-v0.5.0.md`。

## 8. v0.6.0 补充：开放式目标先变成可续跑会话

`wish` 不是替代 `open`，而是在 `open` 前面加一层“许愿会话”：

- 先分类：移动平台 / 低压已验证域 / 未知域，带置信度和依据；
- 再问关键问题：每题给建议默认值、为什么问、推荐项；
- 记录决策：目标里已体现的约束 vs 默认值 vs 用户改选，全部可追溯；
- 分路执行：低压域出设计计划，移动平台出系统评估，未知域出发现报告；
- 门禁：G3 原理图/PCB、G4 DRC/生产资料、G5 台架/实物永远是 `not-run`，除非有真实证据；
- 改答案：旧计划 `stale`，旧产物进 `supersededArtifacts`，不冒充当前设计。

这条补充解决的是“开放式目标怎么被接住”，不是“任意产品自动出板”。真正的块库、原理图编译、布局布线和实物验证仍按第 5 节的 P0–P5 推进。

详见 `docs/WishEDA_许愿式智能体_v0.1.md` 与 `docs/retrospective-v0.6.0.md`。

## 9. 参考

- [嘉立创EDA专业版：简介](https://prodocs.lceda.cn/cn/introduction/introduction/)
- [嘉立创EDA专业版：扩展 API 参考](https://prodocs.lceda.cn/cn/api/reference/pro-api.html)
- [嘉立创EDA专业版：命令行客户端](https://prodocs.lceda.cn/cn/api/guide/cli.html)
- [PCB_Document.autoRouting()](https://prodocs.easyeda.com/cn/api/reference/pro-api.pcb_document.autorouting.html)
- [PCB_Document.startAutoRouting()](https://prodocs.lceda.cn/cn/api/reference/pro-api.pcb_document.startautorouting.html)
- [SKiDL](https://devbisme.github.io/skidl/)
- [PCBSchemaGen](https://arxiv.org/pdf/2602.00510v1)
- [pcbGPT](https://arxiv.org/html/2606.01188)
- [ChatEDA](https://arxiv.org/abs/2308.10204)
- [IoTGen](https://dl.acm.org/doi/pdf/10.1145/3745756.3809239)
- [SchGen](https://arxiv.org/pdf/2605.30345)
- [Anthropic: Claude can design electronic prototypes](https://www.anthropic.com/research/claude-electronics-design)
- [JLCPCB: EasyEDA Extension API Guide](https://jlcpcb.com/blog/easyeda-extension-api-guide)

## v0.7.0 追加：制造交付包不是“自动出板”

`package` 只消费已有真实证据：

- 参考产品：`viewer/product-state.json` + `reports/eda-placement.json` + `viewer/manufacturing/` + `viewer/enclosure.obj`；
- 许愿低电压：`plan/design.json` + `plan/bom.csv`，没有 EDA 时只出试装 STL + BOM，状态 `blocked`；
- 移动平台：拒绝打包，返回 `PACKAGE_DOMAIN_NOT_READY`。

`ready-for-prototype-order` 的门槛是：BOM/坐标 15/15、Gerber/钻孔齐套、DRC 0、STL 三角面 > 0、装配说明存在、无密钥、哈希一致。它不代表拼板/工艺复核/实物测试通过，`productionReady` 永远 false。详见 `docs/WishEDA_制造交付包_v0.1.md`。
