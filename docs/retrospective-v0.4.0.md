# v0.4.0 发布前评估与复盘

> 日期：2026-12-09
> 版本：0.4.0（开放式设计规划器 MVP）
> 结论：**可以发 v0.4.0，但只能定位为“目标→设计计划”的 MVP。不能宣称自动出原理图/PCB、任意产品、可打样或量产就绪。**

## 1. 这一版解决的真实问题

v0.3.1 的起点是“已有嘉立创EDA工程”，强项是工程体检、受控 ECO、真实 DRC、交付核对和证据核验。用户提问“能不能从目标开始、让新手选件、走到布局布线”时，旧版暴露了三个硬缺口：

1. `product --reset` 在空目录直接失败（没有 `scene.json`），没有“从零建工程”的入口；
2. 固定模板只有 ESP32-C3 环境节点，换主控/加继电器会返回 `noop`，BOM 不变且 warnings 为空；
3. 没有“目标→规格→选件→网表→EDA 计划”的中间层，用户只能直接面对 EDA 工程。

v0.4.0 补的是第 3 条的前半段，并顺手把第 2 条的静默失败改成显式拒绝。

## 2. 实际交付

### 2.1 新命令

```powershell
node bin/wisheda.mjs open "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out docs/examples/open-design
```

输出：

- `design.json`：规格、候选、选择、BOM、网表草案、8 项规划检查、9 步 EDA 计划、放行门；
- `design.md`：给人看的设计计划；
- `bom.csv`：BOM 估算；
- `checklist.md`：进入 EDA 前的确认清单。

### 2.2 默认结果（真实跑出）

```text
设计计划：阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳
选件：12 类 / BOM 12 行 / 15 个器件 / ¥18.3
规划检查：6 通过 / 2 规划态或无需适用 / 共 8 项；planningReady=true
放行门：规划 pass / 原理图 not-run / PCB not-run / 生产资料 not-run
注意：设计计划自洽；原理图/PCB/DRC/生产资料尚未执行，不能宣称可打样或可量产。
```

示例文件在 `docs/examples/open-design/`。

### 2.3 用户改选（真实跑出）

```text
node bin/wisheda.mjs open "温湿度计" --select aht20 --out designs/aht20
选件：12 类 / BOM 12 行 / 15 个器件 / ¥14
规划检查：6 通过 / 2 规划态或无需适用 / 共 8 项；planningReady=true
```

AHT20 替换 SHT30，替代组检查通过；价格从 ¥18.30 降到 ¥14.00。

### 2.4 明确拒绝（真实跑出）

| 输入 | 错误码 | 行为 |
|---|---|---|
| 把主控换成 ESP32-S3 | `UNVERIFIED_MCU` | 退出码 2，不静默改回 C3 |
| 加两路继电器 | `UNVERIFIED_BLOCK` | 退出码 2，要求先补驱动/隔离/安规/高压测试 |
| 加蜂鸣器报警 | `UNVERIFIED_BLOCK` | 退出码 2，现有 BZ1 直连 VBUS/GND，会常响，先补驱动 |
| 做一个 220V 市电控制板 | `UNSAFE_DOMAIN` | 退出码 2，不生成高压板 |
| `--select sht31` | `UNKNOWN_COMPONENT` | 退出码 2，列出可用 id |
| 同时选 SHT30 与 AHT20 | `ALTERNATIVE_CONFLICT` | 退出码 2，要求只留一个 |
| 预算 5 元 | `OPEN-07 fail` | `planningReady=false`，规划门 blocked，不进入 EDA |

## 3. 验证记录

### 3.1 自动化测试

```text
npm test
tests 59
pass 59
fail 0
```

其中 49 个是 v0.3.1 原有测试，9 个是 `test/open.test.mjs` 新增：

- OPEN-01 默认目标→计划；
- OPEN-02 AHT20 替换；
- OPEN-03 ESP32-S3 拒绝；
- OPEN-04 继电器拒绝；
- OPEN-05 220V 拒绝；
- OPEN-06 未知元件；
- OPEN-07 替代组冲突；
- OPEN-08 预算门；
- OPEN-09 蜂鸣器拒绝。

另新增 BOM-08：`product` 侧选中 `buzzer-5v` 时直接拒绝生成产线包，避免 BZ1 直连 VBUS/GND 的常响风险进入试制包。

### 3.2 旧证据链未被破坏

```text
node bin/wisheda.mjs eda-verify
EDA-V01–V15：PASS
结论：证据链一致；量产门禁仍为 false，不能据此投板。
```

v0.4.0 没有改 `reports/eda-placement.json`、真实工程、Gerber/BOM/坐标/IPC，也没有重跑自动布线；新增的是规划层，旧证据链仍按原样可核验。

### 3.3 计划边界

`design.json` 的 `gates` 固定为：

```json
{
  "planning": "pass",
  "schematic": "not-run",
  "pcb": "not-run",
  "drc": "not-run",
  "manufacturing": "not-run",
  "production": "no-go"
}
```

`open` 不会写 `.eprj3`、不会生成原理图/PCB、不会跑 DRC、不会导出 Gerber。它输出的 `edaPlan` 每一步都是 `execution: "not-run"`，只作为下一阶段的执行清单。

## 4. 研究结论与路线判断

这轮检索到的资料支持“开放式设计编译器”的方向，但不支持“LLM 一句话直接出板”：

- 嘉立创EDA专业版官方 API 基本覆盖编辑器大部分功能，CLI 指南展示了原理图放件、连网、导出网表、PCB 画板框、导入变更、放器件、自动布线的完整步骤；但元件坐标、导线顶点、PCB 位置都要调用方自己生成，导线端点必须与引脚坐标完全一致。
- `autoRouting()` 是 BETA，固定 900 秒硬上限；长任务要用 `startAutoRouting()` 作业模型。自动布线“布通”不等于布局合理，也不等于可制造。
- SKiDL 证明“代码描述电路 → ERC → 网表 → 可编辑原理图/自动布局布线”可行；PCBSchemaGen、IoTGen、SchGen 进一步说明：LLM 需要语义化表示、数据手册约束、子图同构/ERC 校验和分阶段人工确认。
- 因此 v0.4.0 选择先做“目标→计划→选件→网表草案→检查→EDA 执行计划”，而不是直接跳到“自动出 PCB”。这是为了不把未验证的几何/网络写进工程，避免“看起来成功、实际不能用”。

详见 `docs/WishEDA_开放式设计_v0.1.md`。

## 5. 还没做到什么（必须写清楚）

1. **没有 open 驱动的原理图/PCB 生成**：EDA 计划是计划，不是执行结果。
2. **没有第二个真实产品**：目前仍只有 `WishEDA Product V1` 这一块真实板；open 规划器还没有独立跑出一块新板。
3. **没有自动布局质量证明**：器件摆位、电源回路、天线净空、热、EMC 仍需规则与人工复核。
4. **没有多模型通用性**：open 当前是确定性规则解析，没有接本地 Qwen 临时 API；语言覆盖有限，但可复现。
5. **没有高压/电池/射频/显示能力**：这些域需要额外验证块与测试台。
6. **没有量产结论**：未打样、未拼板工艺复核、未实物上电/热/EMC/跌落测试。

## 6. 发布门禁

- [x] 版本号 0.4.0；`package.json` / `package-lock.json` 一致；
- [x] `npm test` 59/59；
- [x] `open` 默认计划、AHT20 替换、S3/继电器/220V 拒绝均有真实输出；
- [x] `eda-verify` EDA-V01–V15 全 PASS；
- [x] 源码包排除 `.env`、`node_modules`、`.git`、`designs/`；
- [x] 敏感信息扫描：仓库无 API Key、无临时模型端点、无 token；
- [x] README / 验收表 / 开发日志 / 开放式设计文档 / 本复盘同步；
- [x] GitHub Actions Node 20/22 通过；
- [x] tag `v0.4.0` 与 Release 资产发布后复核。

## 7. 复现命令

```powershell
npm ci
npm test

node bin/wisheda.mjs open "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out docs/examples/open-design
node bin/wisheda.mjs open "温湿度计" --select aht20 --out designs/aht20
node bin/wisheda.mjs open "把主控换成 ESP32-S3，加两路继电器" --json
node bin/wisheda.mjs open "做一个 220V 市电控制板" --json

node bin/wisheda.mjs eda-verify
```

预期：前两条 `planningReady=true`；后两条退出码 2；`eda-verify` 15/15 PASS，但量产门禁 false。




