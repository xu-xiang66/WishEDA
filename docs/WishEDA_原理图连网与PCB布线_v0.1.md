# WishEDA 原理图连网与 PCB 布线 v0.1

> 日期：2026-12-08
> 工程：`WishEDA Product V1`（staging 副本，不动源工程）
> 原理图：`Schematic4` / `P1`；PCB：`PCB4`
> 结论：**11 条网络 / 40 个端点 / 140 段铜箔 / 16 个过孔 / 带网络 DRC 0 违规**；Gerber/BOM/坐标/IPC 已真实导出。软件层面“构思 → 选型 → 落位 → 连网 → 布线 → 生产资料”闭环打通，但未打样、未做实物测试。

## 1. 起点与目标

起点是 v0.2 的“15 个真实器件落位”状态：15 个立创编号器件已按真实封装放到 `PCB4`，板框 60.96×40.64 mm，`pcb_Drc.checkDetailed({})` 返回 `passed` / 0。但这份 DRC 只覆盖封装、板框和原理图/PCB 元件一致性；原理图没有连线，PCB 没有网络和铜箔，不能叫“电路通过”。

本轮目标只有五个：

1. 在 `Schematic4` 里把 15 个器件的 40 个端点连成 11 条真实网络；
2. 用 `Import Changes` 把网络导入 `PCB4`；
3. 在 `PCB4` 布出真实铜箔和过孔，跑**带网络**的 DRC；
4. 从真实工程导出 Gerber、BOM、坐标、IPC-D-356A，并把哈希写进证据链；
5. 用 `handoff` 对真实导出包做位号核对，确认交付包齐套。

## 2. 网表设计

网表来自 `src/product/build.mjs` 的 `buildNetplan()`，按所选器件过滤后得到 11 条网络：

| 网络 | 端点 | 端点数 |
|---|---|---:|
| `GND` | `J1.GND`、`U1.1`、`C1.2`、`C2.2`、`C3.2`、`U2.GND`、`U3.8`、`SW1.2`、`R4.2`、`R5.2`、`Q1.2` | 11 |
| `VBUS` | `J1.VBUS`、`U1.3`、`C1.1` | 3 |
| `3V3` | `U1.2`、`U1.4`、`C2.1`、`C3.1`、`U2.3`、`U3.5`、`R1.1`、`R2.1`、`R3.1` | 8 |
| `USB_CC1` | `J1.CC1`、`R4.1` | 2 |
| `USB_CC2` | `J1.CC2`、`R5.1` | 2 |
| `I2C_SDA` | `U2.18`、`U3.1`、`R2.2` | 3 |
| `I2C_SCL` | `U2.19`、`U3.4`、`R3.2` | 3 |
| `BUTTON` | `SW1.1`、`U2.12` | 2 |
| `LED_CTRL` | `U2.6`、`Q1.1` | 2 |
| `LED_A` | `R1.2`、`D1.2` | 2 |
| `LED_K` | `D1.1`、`Q1.3` | 2 |
| **合计** | | **40** |

> 实际以 `reports/eda-placement.json` 的 `netlist.nets` 和 `reports/net-stub-array.json` 的 40 条短桩为准。

一个真实错误在连网前被抓到：`R1.2` 同时出现在 `GND` 和 `LED_A`，会把 LED 阳极经 1k 直接接地。已从 `buildNetplan()` 的 GND 数组删除，只保留在 `LED_A`，并新增 BOM-07 断言“所有网表端点全局唯一”。

## 3. 原理图连网：为什么用 15 单位短桩

### 3.1 死路一：短桩 + `createNetLabel`

最初方案是每个引脚拉一小段线，再在端点放网络标签。EDA 在密集引脚处返回：

```text
PARAM_INVALID 网络名冲突
```

原因是多个网络标签落在相近坐标/同一网络名解析域，EDA 拒绝创建。缩短/错开坐标没有稳定解决，放弃。

### 3.2 死路二：长线直接连

把同网络端点用长线直接连，几何上会穿过其它器件、焊盘和板框，DRC 会报大量间距/短路；而且长线在原理图里不可读。

### 3.3 采用方案：`SCH_PrimitiveWire.create([x1,y1,x2,y2], net)`

嘉立创 EDA 的 `SCH_PrimitiveWire.create` 支持第二个参数直接给网络名。这样不需要网络标签，也不依赖标签解析：

- 从每个引脚按 rotation 向外伸 **15 EDA 单位（150 mil）**；
- `0° → +x`、`90° → +y`、`180° → -x`、`270° → -y`；
- 每条线创建后读回 `net`，确认网络名正确；
- 40 条线全部 `ok:true`。

几何预检由 `src/lceda/netwire.mjs` 完成：`problems: []`、`conflicts: []`。写真实 `Schematic4` 前先删掉 3 条 VBUS 测试线，避免重复网络。

### 3.4 网表复读

用 `SCH_Netlist.getNetlist('Protel2')` 复读，得到：

```text
GND 11
VBUS 3
USB_CC1 2
USB_CC2 2
3V3 8
LED_CTRL 2
I2C_SDA 3
I2C_SCL 3
BUTTON 2
LED_A 2
LED_K 2
总 40
```

保存 `sch_Document.save()` 返回 `true`；`P1.esch2` 变为 **661,738 B / SHA256 `080E5AFB729C9FA2AEE00744832C8419B6066E5CFA52C2AFF9C78845C9EEC8EC`**。

## 4. Import Changes 与自动布线

### 4.1 导入

`pcb_Document.importChanges('9d01ff74fcffa2b2', true)` 返回 `true`。导入后带网络 DRC 立刻报 **40 个 `No Connection`**——每条网络的一个端点一颗，说明网络确实进来了，但还没有铜箔。

> 早期 `importChanges` 曾把器件放到 y≈-2660 的板外；本轮在已落位 PCB4 上导入，器件位置保持，未再出现板外问题。

### 4.2 首轮自动布线

用作业模型：

```js
pcb_Document.startAutoRouting({
  layers: [1, 2],
  cornerStyle: 45,
  optimization: 'COMPLETION'
})
```

约 2.5 分钟完成，得到 **136 段铜箔 / 16 个过孔**。按网络分布：`GND 45`、`VBUS 11`、`3V3 23`、`I2C_SDA 11`、`I2C_SCL 8`、`LED_CTRL 7`、`LED_A 6`、`LED_K 2`、`BUTTON 4`、`USB_CC1 10`、`USB_CC2 9`。

DRC 仍报 **2 个 `No Connection`**：`C2.1`（810.6,-1100）与 `C3.1`（972.4,-1100）。

### 4.3 3V3 被布成两个岛

用并查集按铜箔连通关系核对 `3V3`：

- 岛 A：`C3.1`、`R1.1`、`R2.1`、`R3.1`
- 岛 B：`C2.1`、`U1.2`、`U3.5`、`U2.3`

自动布线把 3V3 拆成两支，没有互连。

### 4.4 死路：`existingPrimitiveMode:'remove'` 只重布 3V3

尝试只删 3V3 旧铜再重布，结果把其它网络也重复布了一遍：

- 235 段铜箔 / 29 过孔；
- 107 个间距违规。

用 `pcb_Document.undoLastCommandGroup()` 完整回滚到 136 段 / 16 过孔。**这个模式不能用于“只补一条网络”**。

### 4.5 正确补布：`existingPrimitiveMode:'keep'`

```js
pcb_Document.startAutoRouting({
  RoutingNets: ['3V3'],
  existingPrimitiveMode: 'keep',
  layers: [1, 2],
  cornerStyle: 0,
  optimization: 1
})
```

只新增 **4 段 3V3 铜箔**，路径把 C3/R1/R2/R3 支路经 `(1055.7,-1070.6) → (1020.5,-1035.3) → (920.1,-1035.3)` 接到 C2/U3 支路，3V3 合成单岛。

### 4.6 最终结果

- **140 段铜箔 / 16 个过孔 / 11 条网络**
- 带网络 DRC：`state:"passed"`、`totalCount:0`、`violations:[]`，检查约 43 秒
- 保存 `PCB4.epcb2`：**539,127 B / SHA256 `E00B503E25AF6FEE258BF4DB9953A9E0AFC737B43E877A7E01A90686E91A5129`**

按网络铜箔段数：

| 网络 | 段数 |
|---|---:|
| GND | 45 |
| 3V3 | 27 |
| VBUS | 11 |
| I2C_SDA | 11 |
| USB_CC1 | 10 |
| USB_CC2 | 9 |
| I2C_SCL | 8 |
| LED_CTRL | 7 |
| LED_A | 6 |
| BUTTON | 4 |
| LED_K | 2 |
| **合计** | **140** |

## 5. 真实生产资料

全部由 `PCB_ManufactureData` 从同一个 `PCB4` 导出，落在 `viewer/manufacturing/`：

| 文件 | 字节 | SHA256 | 结构 |
|---|---:|---|---|
| `WishEDA_Product_V1_Gerber.zip` | 29,273 | `7F1B1E00D8DB5BE5B2D1EC5D01BD45C0EF8959F4CC4B1E0DFEA6FA0A23EBE17B` | 15 个条目：GTL/GBL/GTO/GBO/GTS/GBS/GTP/GKO/GDL/GDD、PTH/NPTH/Via 钻孔、飞针测试 JSON、下单必读 |
| `WishEDA_Product_V1_BOM.xlsx` | 7,719 | `B5753585D713F5B7485677F628A5D010EEAAA08439A8FD8FA6913B337F5E2F11` | 14 行（表头+13 行，同值器件合并），15 个位号全覆盖 |
| `WishEDA_Product_V1_坐标.xlsx` | 8,519 | `E9886723D6815D87EF5A1A1CFAF165D1DF462199B393D323FED3E29E9D746766` | 16 行（表头+15 器件），单位 mm |
| `WishEDA_Product_V1_IPC-D-356A.ipc` | 13,002 | `9DAB1AC31F90F5DA97AA9AADB4D5E453CBED70FC7D115884A61DE3CF1310DF60` | 电气测试网表 |

`viewer/manufacturing/05-EDA生产资料.md` 由构建器自动生成，列出上述路径、字节和哈希，避免文档与真实文件脱节。

## 5.1 真实交付包核对

`handoff` 原来只识别散装 `.gtl/.drl`、CSV BOM 和 CSV/TXT 坐标，对嘉立创实际导出的 **Gerber ZIP + BOM xlsx + 坐标 xlsx** 会误报缺件。已补：

- `.zip` 且文件名含 gerber/pcb/制板/嘉立创，并能解出 `.gtl/.gbl/.gts/.gbs/.gto/.gbo/.gbr/.ger/.drl/.xln` 任一条目 → 计为 Gerber/钻孔包；
- `.xlsx` BOM/坐标 → 从 `xl/sharedStrings.xml` + `xl/worksheets/*.xml` 读文本，再按 15 个位号匹配；
- 坐标文件支持 `.xlsx`。

实跑：

```bash
node bin/wisheda.mjs handoff ".staging/WishEDA Product 20261208" --dir viewer/manufacturing --out reports/real-handoff.md
```

结果：

```text
工程：WishEDA Smoke 20261208（staging 工程索引名，实际板 WishEDA Product V1）
交付：Gerber 1 / BOM 2 / 坐标 1
结论：齐套
```

15 个位号全部在 BOM 与坐标文件中匹配到；报告在 `reports/real-handoff.md`。这证明“导出包能被独立核对”，但不等于已下单、已打样或已做工艺复核。

## 5.2 试产候选放行清单

`reports/production-release.json` 由 `npm run release:manifest` 生成，记录：

- `release: "trial-production-candidate"`；
- `placement / netlist / routing / drc / manufacturing / handoff = true`；
- `ordered / panelizationReviewed / physicalTested = false`；
- `engineeringRelease = true`、`productionReady = false`、`orderPlaced = false`；
- 三条 blockers 与四个真实生产文件的字节/SHA256。

这就是“证据链足够后落产线”的边界：**落到可报价/可打样的试产候选包，不自动下单、不冒充量产放行**。要再往前一步，需要人工确认拼板、嘉立创工艺复核、打样费用和实物测试。

打包文件：`viewer/WishEDA_Product_V1_试制产线包.zip`，61,394 B，SHA256 `51C0E527229A44DCBD9DEEC8500C89A31A6115E04D349DF372E296780E83AC4F`，内含 `manufacturing/`、`production-release.json`、`real-handoff.md`、`eda-placement.json`。

## 6. 证据链

`reports/eda-placement.json` 新增三块：

- `netlist`：`connected=true`、`netCount=11`、`endpointCount=40`、11 条网络的端点数
- `routing`：`lines=140`、`vias=16`、`byNet` 11 项、`drcState=passed`、两轮 `passes`、`existingPrimitiveMode:'remove'` 回滚记录
- `manufacturing`：Gerber/BOM/坐标/IPC 的路径、字节、SHA256、条目数/行数

`wisheda eda-verify` 从 9 项扩展到 15 项：

| 编号 | 检查 |
|---|---|
| EDA-V01 | `stage=eda-placement` / `ok=true` |
| EDA-V02 | 15 个器件、唯一位号、立创编号+封装 |
| EDA-V03 | `drc.state=passed` / `totalCount=0` |
| EDA-V04 | 证据标记为已连网络 |
| EDA-V05 | staging 工程路径存在 |
| EDA-V06 | `PCB4.epcb2` 字节+哈希 |
| EDA-V07 | `P1.esch2` 字节+哈希 |
| EDA-V08 | 3D ZIP 字节+哈希 |
| EDA-V09 | OBJ 字节+哈希 |
| EDA-V10 | `routing.lines≥100`、`vias≥8`、11 网、`byNetSum==lines`、`drcState=passed` |
| EDA-V11 | Gerber 字节+哈希+`entries≥10` |
| EDA-V12 | BOM 字节+哈希+`sheetRows≥14` |
| EDA-V13 | 坐标字节+哈希+`sheetRows≥16` |
| EDA-V14 | IPC-D-356A 字节+哈希 |
| EDA-V15 | `engineeringRelease=true` 时 routing/manufacturing 全通过、`physicalTested=false`、`productionReady=false` |

实测 `npm test`：**42/42 通过**。其中 EDA-V10 用真实证据 fixture 校验哈希/条目；EDA-T02–T04 验证“文件被改/证据缺失/Gerber 缺失”必须失败；TC-09b 验证真实 Gerber ZIP + BOM/坐标 xlsx 能齐套核对。

## 7. 边界与不能宣称的内容

- 不能宣称“已经可以量产”：`productionReady=false`，三条阻断项是“未下单打样/未拼板工艺复核”“未做嘉立创工艺复核”“未做实物上电/热/EMC/跌落测试”。
- 不能宣称“3D 模型包含铜箔”：3D ZIP/OBJ 是落位阶段器件装配模型，铜箔不参与外观，不作为铜箔证据。
- 不能把烟测工程 `WishEDA Smoke 20261208` 的 `failed` 与产品板 `PCB4` 的 `passed` 混写。
- 不能声称“自动布线一次成功”：3V3 曾分成两岛，先回滚 `remove` 模式的 235 段/107 违规，再用 `keep` 模式补 4 段。
- 不能把“DRC 0”当作“电气功能正确”：DRC 只检查几何/连接规则，不验证电源完整性、信号完整性、热和 EMC。

## 8. 复现步骤

```bash
# 1. 证据链核验（15 项）
node bin/wisheda.mjs eda-verify

# 2. 全量测试（42 项）
npm test

# 3. 重建产品态与试制包
node bin/wisheda.mjs product --reset --out viewer

# 4. 真实交付包核对
node bin/wisheda.mjs handoff ".staging/WishEDA Product 20261208" --dir viewer/manufacturing --out reports/real-handoff.md
```

真实 EDA 操作依赖已打开的嘉立创 EDA 专业版 4.1.126 和 staging 工程；CLI 调用记录见 `docs/devlog.md` Step 18。

## 9. 官方 CLI/API 对照（2026-12-08 联网校准）

- 官方 CLI 文档明确：AI Agent 应优先用 `lceda-pro doc api` 查 API，不要凭记忆猜；每次 `invoke` 要检查顶层 `ok` 和 `value` 业务结果。本轮实际调用也是按这个口径做的。
- `PCB_Document.startAutoRouting()` 是作业模型，4.1.79 起提供；返回 `jobId`，用 `getAutoJobStatus` / `getAutoJobLog` / `cancelAutoJob` 查询或取消。我们的 EDA 4.1.126 满足版本要求。
- 官方建议追求速度时用 `optimization: 2`（`ULTRA_FAST`）；但极速引擎下 `RoutingNets` / `cornerStyle` / `layers` / `ignoreNets` **不生效**。所以“只补 3V3”不能用极速引擎，否则会变成全板重布；本轮用 `existingPrimitiveMode:'keep'` + `RoutingNets:['3V3']` 的非极速参数是正确选择。
- `existingPrimitiveMode` 官方枚举：`KEEP` 保留已有导线/过孔继续布，`REMOVE` 推倒重布。实测 `REMOVE` 只指定 3V3 时会把其它网络重复布成 235 段/107 违规，和枚举语义一致；`KEEP` 只新增 4 段。
- `PCB_ManufactureData.getGerberFile()` 默认与编辑器“一键导出”一致：板内真实使用层 + 钻孔层，返回 ZIP；本轮实际 ZIP 含 GTL/GBL/GTO/GBO/GTS/GBS/GTP/GKO/GDL/GDD、PTH/NPTH/Via 钻孔、飞针 JSON 和下单说明，共 15 条。
- 原理图侧也可用 `SCH_ManufactureData.getNetlistFile()` 导出网表文件；本轮用 `SCH_Netlist.getNetlist('Protel2')` 直接复读，二者可互相校验。

参考：

- <https://prodocs.lceda.cn/cn/api/guide/cli.html>
- <https://prodocs.lceda.cn/cn/api/reference/pro-api.pcb_document.startautorouting.html>
- <https://prodocs.easyeda.com/cn/api/reference/pro-api.ipcb_autoroutingprops.existingprimitivemode.html>
- <https://prodocs.lceda.cn/cn/api/reference/pro-api.pcb_manufacturedata.getgerberfile.html>
