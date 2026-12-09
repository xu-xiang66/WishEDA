# WishEDA 智能环境节点 — 制造交付包

> 生成：2026-12-09T01:35:16.857Z  
> 包版本：`0.7.0`  
> 状态：**可人工提交打样（非量产放行）**  
> 生产放行：`false`  
> 人工提交打样：`true`  
> 自动下单：`false`（本工具不联网下单、不代付款）

## 先看结论

这个包把“设计意图、BOM、Gerber/坐标、3D 打印模型、装配说明、测试记录”放在一起，方便你在**人工复核后**上传嘉立创打样。

它**不是**量产放行包：没有实物上电、热、EMC、跌落、SMT 首件和拼板工艺复核。任何“能下单”都不等于“能直接卖”。

## 目录

- `design/product-state.json` — design
- `design/eda-placement.json` — design
- `design/EDA生产资料.md` — design
- `design/README.md` — design
- `jlc/Gerber.zip` — gerber
- `jlc/BOM.xlsx` — bom
- `jlc/CPL.xlsx` — cpl
- `jlc/IPC-D-356A.ipc` — ipc
- `jlc/BOM-JLC.csv` — bom-csv
- `jlc/CPL-JLC.csv` — cpl-csv
- `jlc/JLC-ORDER.md` — jlc
- `mechanical/enclosure.obj` — mechanical
- `mechanical/enclosure.mtl` — mechanical
- `mechanical/model-plan.json` — mechanical
- `mechanical/enclosure.stl` — mechanical
- `mechanical/print-settings.md` — mechanical
- `assembly/assembly-manual.md` — assembly
- `assembly/assembly-manual.html` — assembly
- `assembly/test-checklist.md` — assembly

- `design/eda-project/` — EDA 源工程快照（索引/原理图/PCB/面板；不要上传给嘉立创）


## 最短使用路径

1. 先读 `CHECKLIST.md`，确认你接受“样机打样，不是量产”。
2. 打开 `mechanical/enclosure.stl` 切片预览；先打一只试装，不要一次打一批。
3. 打开 `jlc/JLC-ORDER.md`，按里面的顺序上传 Gerber、BOM、坐标文件。
4. 在嘉立创下单页人工确认板厚、层数、阻焊/字符、SMT 面、器件库存和价格。
5. 确认无误后，运行 `wisheda package --verify <本目录>`，再按需记录人工确认。
6. 收货后按 `assembly/assembly-manual.md` 组装、上电、烧录、测试，把实测值写进 `assembly/test-checklist.md`。

## 阻断项

- 无阻断项（仍不等于量产放行）

## 警告

- 未做实物上电、热、EMC、跌落测试；不得写成量产放行。

## 证据边界

- Gerber/BOM/坐标/IPC：嘉立创 EDA 真实导出；Gerber/BOM/坐标/IPC 的 SHA256 与 reports/eda-placement.json 一致。
- DRC：DRC passed，违规 0，检查时间 2026-12-08T19:17:32+08:00。
- 3D：真实 EDA 3D 导出的外壳，已转换为 STL；未做实物装配/公差验证。
- 实物：未做实物上电、热、EMC、跌落测试；这是样机打样包，不是量产放行。

## 参考

- 嘉立创：PCB 制造信息与 Gerber/钻孔/网表要求：https://m.jlc.com/portal/server_guide_42918.html
- 嘉立创：SMT 下单需要 BOM + 坐标文件：https://m.jlc.com/portal/server_guide_19327.html
- 嘉立创：BOM/坐标常见问题（位号一致、坐标超板、拼板）：https://m.jlc.com/portal/q7i17103.html
- 3MF Consortium：3D 打印格式规范：https://3mf.io/spec/
