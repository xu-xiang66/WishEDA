# WishEDA EDA 封装落位 v0.1

> 日期：2026-12-08
> **历史快照**：本文件记录 V0.2“只落位、未连网”的阶段。V0.3 已完成 11 条网络 / 140 段铜箔 / 16 过孔 / 带网络 DRC 0，并导出 Gerber/BOM/坐标/IPC；当前状态以 `docs/WishEDA_原理图连网与PCB布线_v0.1.md` 与 `reports/eda-placement.json` 为准。
> 范围：把 V1.2 的 15 个选型真正放进嘉立创EDA专业版工程，跑一次真实 DRC，并导出真实 3D。
> 结论：**封装落位与板框 DRC 已通过；V0.2 当时原理图未连线、PCB 无网络/铜箔；后续 V0.3 已补齐。**

## 1. 为什么单开一块板

原真实工程 `WishEDA Smoke 20261208` 只用于烟测，里面没有可用的产品板。直接往 `PCB1` 上堆 15 个器件会污染烟测基线，也无法证明“选型 → 落位”的完整链路。

所以本次：

- 复制真实工程到 `D:/path/to\WishEDA\.staging\WishEDA Product 20261208`；
- 所有写入只落在 staging 副本，源工程未写入；
- 在副本里新建 `WishEDA Product V1` 板，原理图 `Schematic4`，PCB `PCB4`；
- 板框 2400 × 1600 EDA 单位 = **60.96 × 40.64 mm**。

这不是“合成 fixture”。它是真实 `.eprj3` 文件夹工程、真实系统库器件、真实 PCB 文档、真实 DRC。

## 2. 实际放了什么

15 个器件，全部按立创编号从系统库精确反查，不使用手绘假封装。

| 位号 | 器件 | 立创编号 | 封装 |
|---|---|---|---|
| J1 | USB-3.1TYPE-C16 沉板带螺丝孔双耳 | C9900026744 | USB-C-SMD_USB-3.1TYPE-C16 |
| U1 | AMS1117-3.3 | C2891839 | SOT-223-3 |
| U2 | ESP32-C3-MINI-1 | C5290152 | WIFIM-SMD_ESP32-C3-MINI-1 |
| U3 | SHT30-DIS-B2.5KS | C77361 | DFN-8 2.5×2.5 |
| SW1 | 6×6×5 轻触开关 | C2691649 | SW-SMD_L6.0-W6.0-LS8.0 |
| C1/C2 | 10uF 0805 | C15850 | C0805 |
| C3 | 1uF 0603 | C15849 | C0603 |
| R1 | 1k 0603 | C21190 | R0603 |
| R2/R3 | 4.7k 0603 | C23162 | R0603 |
| R4/R5 | 5.1k 0603 | C23186 | R0603 |
| Q1 | AO3400A | C30094725 | SOT-23-3 |
| D1 | 红色 LED 0603 | C9900005314 | LED0603-RD_RED |

布局按 60.96 × 40.64 mm 板面排：USB-C 在左侧板边，ESP32-C3 居中，SHT30 与按键在右侧，阻容/LED 在下侧。实际坐标见 `reports/eda-placement.json` 的 `components[].xMil/yMil`。

## 3. 真实结果

| 项目 | 结果 |
|---|---|
| 新建板 | `WishEDA Product V1` |
| 原理图 / PCB | `Schematic4` / `PCB4` |
| 器件数 | 15 |
| 板框 | 60.96 × 40.64 mm |
| 真实 DRC | **passed，0 violations** |
| DRC 覆盖 | PCB4 板框 + 15 个实封装 + 原理图/PCB 元件一致性 |
| 3D 导出 | `viewer/product-v1.zip`，686,865 B |
| OBJ | 12,195 顶点 / 21,586 面 / 13,956 法线 |
| 3D 包围盒 | 60.93 × 40.61 × 6.70 mm |
| 证据 | `reports/eda-placement.json` |
| 截图 | `viewer/screenshot-product-v1.png` |

3D 页面：`http://127.0.0.1:4173/product-v1.html`。

## 4. DRC 通过到底证明什么

DRC `passed` 证明的是：

- 15 个真实封装能放进 60.96 × 40.64 mm 板框；
- 封装之间没有触发当前规则集下的间距/重叠/板边违规；
- 原理图里的 15 个元件与 PCB 里的 15 个元件一致，`Import Changes / Netlist Error` 消失。

它**不证明**：

- 电路连对了——原理图没有连线，PCB 没有网络/铜箔；
- 能投板——没有 Gerber、钻孔、坐标文件；
- 能工作——没有上电、热、EMC、跌落测试。

因此 V0.2 当时 `productionReady` 是 `false`，`productionBlockers` 三条真话（V0.3 已把前两条替换为“连网+铜箔+DRC 0，但未打样/未工艺复核”与“未做实物测试”）：

1. 原理图未连线、PCB 无网络/铜箔（V0.3 已补齐）；
2. 未生成 Gerber/钻孔/坐标文件，未做拼板与工艺检查（V0.3 已导出，仍未打样/工艺复核）；
3. 未做实物上电、热、EMC、跌落测试。

## 5. 怎么复现

当前这一步是通过 `lceda-pro invoke` 调 API 完成的，**还没有封装成 `wisheda eda-place` 子命令**；这是下一步要补的自动化缺口，不写成已完成。

实际顺序：

1. 复制真实工程到 staging；
2. `dmt_Board.createBoard()` 新建板，改名 `WishEDA Product V1`；
3. `sch_SourcePrimitiveComponent.add()` 按料号放 15 个符号；
4. `pcb_Document.importChanges(schematicUuid, true)` 把原理图元件导入 PCB；
5. `pcb_PrimitiveComponent.modify()` 把 15 个器件移到板内坐标；
6. `pcb_PrimitivePolyline.create()` 在层 11 画 2400 × 1600 板框；
7. `pcb_Drc.checkDetailed()` 跑 DRC；
8. `pcb_Document.save()` / `sch_Document.save()` 落盘；
9. `pcb_ManufactureData.get3DFile()` 导出 OBJ ZIP。

关键坐标与文件哈希都写进了 `reports/eda-placement.json`，不是只靠截图。

## 6. 验收

| 编号 | 验收项 | 状态 | 证据 |
|---|---|---|---|
| EDA-01 | 新建独立产品板，不动源工程 | 通过 | staging 副本；源工程未写入 |
| EDA-02 | 15 个选型按立创编号落成真实符号/封装 | 通过 | `reports/eda-placement.json` components |
| EDA-03 | 板框 60.96 × 40.64 mm | 通过 | 2400 × 1600 EDA 单位 |
| EDA-04 | 原理图/PCB 元件一致，Import Changes 消失 | 通过 | DRC 0 violations |
| EDA-05 | 真实 3D 可导出、可查看 | 通过 | `product-v1.zip` / OBJ / 截图 |
| EDA-06 | 网络连接与可投板 | V0.2 未通过；V0.3 已通过软件层面（11 网/140 段/DRC 0，未打样） | 无网络/铜箔/Gerber（V0.2）；V0.3 见连网布线文档 |
| EDA-07 | 证据链可独立核验 | 通过 | `wisheda eda-verify`：15 器件 / DRC pass / 文件字节数与 SHA256 全对 |

## 7. 下一步

0. 先跑 `node bin/wisheda.mjs eda-verify`；证据链不一致就停下，不要拿旧 DRC 结论继续。
1. 在 `Schematic4` 里按 11 条网表连引脚（或走网表导入），再做一次 `Import Changes`。
2. 在 PCB4 里布铜/铺铜/过孔，跑一次带网络的 DRC。
3. 导出 Gerber、钻孔、坐标文件，跑 `wisheda handoff`。
4. 只有这四步都过，才把 `productionReady` 从 `false` 改成 `true`。
