# WishEDA 架构说明

## 1. 分层

```text
┌─────────────────────────────────────────────┐
│ bin/wisheda.mjs                             │
│ doctor / inspect / audit / drc / eco / handoff / mcp-tools / ask / open / wish / package │
└───────────────┬─────────────────────────────┘
                │
┌───────────────▼─────────────────────────────┐
│ src/agent/loop.mjs                          │
│ 系统提示 → LLM → 工具调用 → 工具结果 → 收敛  │
└───────┬───────────────────────┬─────────────┘
        │                       │
┌───────▼─────────┐   ┌─────────▼─────────────┐
│ src/agent/llm   │   │ src/lceda/mcp-client  │
│ OpenAI 兼容 API │   │ MCP stdio JSON-RPC    │
└─────────────────┘   └─────────┬─────────────┘
                                │
                      ┌─────────▼─────────────┐
                      │ 嘉立创EDA专业版 CLI   │
                      │ --mcp stdio           │
                      └─────────┬─────────────┘
                                │
                      ┌─────────▼─────────────┐
                      │ 真实工程 + 编辑器 API │
                      └───────────────────────┘

离线兜底（不依赖模型/编辑器）：
src/lceda/project.mjs → src/rules/dfm.mjs → src/report/render.mjs
```

## 2. 两条路径

### 2.1 离线只读路径

输入：`.eprj3` 工程目录。

1. `project.mjs` 找到根索引 `*.eprj3`。
2. 递归扫描 `sch/*.esch2`、`pcb/*.epcb2`、`panel/*.epan2`。
3. 逐行解析记录：优先解析 JSON；兼容 `||` 分隔和行尾 `|`；坏行进入 warnings，不中断。
4. 元件按位号去重：
   - 原理图与 PCB 同名元件是正常现象，合并缺失字段，不报重复。
   - 同一文档类型内重复位号才进入 `duplicates`。
5. `dfm.mjs` 跑 DFM001–030，生成 findings。
6. `render.mjs` 输出固定章节报告，附证据与验收表。

这条路径不需要模型、不需要 EDA 安装，适合 CI 和演示兜底。

### 2.2 在线 Agent 路径

输入：一句愿望 + 工程目录 + 用户授权。

1. `LcedaCli.startMcp()` 启动 `lceda-pro --mcp stdio`。
2. `McpStdioClient` 完成 initialize，`tools/list` 拿到真实工具清单。实测只暴露 3 个元工具：`lceda-pro.help`、`lceda-pro.discover`、`lceda-pro.call`；编辑器 API 通过 `lceda-pro.call` 的 `invoke` 路径执行。
3. `prompts.mjs` 把工程摘要、技能包、安全规则拼成系统提示。
4. `loop.mjs` 调用 LLM；LLM 只能从工具清单里选。
5. 写工具名匹配时，没有 `--allow-write` 直接拒绝，不落到 MCP。
6. 每次工具调用写入 `reports/<工程>-trace.jsonl`，含参数、耗时、结果摘要。
7. LLM 不再调用工具时，输出最终结论。

### 2.3 真实 DRC 路径

`src/lceda/drc.mjs` 不经过 LLM，避免“模型说通过”代替真实检查：

1. 通过 `lceda-pro session list` 找到已打开目标工程的会话；找不到才 `open` 新会话。
2. 调 `invoke` 执行一段固定 JS：轮询 `dmt_Pcb.getAllPcbsInfo()`，打开并激活 PCB，`pcb_Drc.checkDetailed({})`。
3. 把 `state / totalCount / violations / checkedAt` 原样落盘到 `reports/<工程>-drc.json`。
4. `audit --drc` 把结构化 DRC 结果写进 Markdown 报告；`failed` 时结论直接写“不能宣称可打样”。

实测：真实工程 `WishEDA Smoke 20261208` 返回 `state: "failed"`、1 条 `Import Changes / Netlist Error`，说明 PCB 与原理图网表未同步。这是真实失败，不是展示用假数据。

### 2.4 真实 ECO 路径

`src/lceda/eco.mjs` 把“改一个参数”拆成可验证的四步：

1. 遍历原理图页，打开、激活、等待就绪。
2. 按位号找到器件，记录 `before`（完整属性对象）。
3. `sch_PrimitiveComponent.modify` 只改指定字段（当前支持 `Value`）。
4. `sch_PrimitiveComponent.get` 重新读回，记录 `after`；再检查 `LCSC Part Name`、`Description`、`Datasheet` 是否仍指向旧值，是则写入 `warnings`。

实测：C1 `Value` 2.2nF → 2.4nF 读回成功；但料号/描述/数据手册仍指向 1nF 旧料，所以结果里保留 3 条告警，不能对外说“已完成换料”。

### 2.5 交付核对路径

`src/handoff/check.mjs` 只读扫描工程目录，不调用模型：

1. 按扩展名找 Gerber/钻孔：`.gbr/.ger/.gtl/.gbl/.gts/.gbs/.gto/.gbo/.drl/.xln`。
2. 按文件名找 BOM（含 `bom/物料/用料` 的 CSV/XLSX）。
3. 按文件名找坐标文件（含 `坐标/pick/place/pos/cpn/centroid` 的 CSV/TXT）。
4. 从 BOM/坐标文本里抽取位号，与工程位号求交集；缺失给 HND005。
5. 缺 Gerber 给 HND001（blocker）；缺 BOM/坐标给 HND002/003（high）。

合成工程实跑：0 个 Gerber、0 个 BOM、0 个坐标，正确报 3 个缺项。真实产品板已由 `PCB_ManufactureData` 导出 Gerber/BOM/坐标/IPC，并通过 `handoff` 核对为齐套；这不等于可量产，`productionReady` 仍为 `false`。

### 2.6 产品选型与试制包路径

`src/product/build.mjs` 是不经过 LLM 的确定性流水线：

1. 读 `scene.json` 的板级 bounds 与 `model-plan.json` 的 wall/floor/height，得到内腔尺寸。
2. `catalog.mjs` 给出 15 个候选；`selected` 来自 UI 勾选、`--select` 或上次 `product-state.json`。
3. 计算 BOM、11 条网表、GPIO 表、每颗器件的 3D 包络（板中心 + 偏移，z=板顶+高/2）。
4. `firmware.mjs` 生成 MicroPython 骨架；`python firmware/sim/host_sim.py` 用假 `machine`/`time` 跑三场景，输出 `SIM_OK`。
5. `runChecks()` 跑 14 项：关键件、电源裕量、压差、传感器唯一、I2C 地址、GPIO、板面、3D 高度/净空、包络干涉、USB-C CC、BOM、固件引脚、5V 电流、软件仿真。
6. 全部 pass 才写 `manufacturing/01–05 + product-package.json`；否则按 `.generated.json` 清旧包，只写 `BLOCKED.md`。
7. 写回 `scene.product`，页面用 `renderProduct()` 显示复选框、检查列表、网表/GPIO 摘要，用 `addComponentEnvelopes()` 把包络加入 Three.js assembly。

**边界**：V1.2 的包络只是装配预检，不是 EDA 封装；真正写 `.eprj3` 的路径在 2.7/2.8。烟测工程 DRC 仍为 `failed`；产品板 `PCB4` 已连网/布铜/带网络 DRC 0，但未打样、未实物测试，`productionReady` 固定 `false`。

### 2.7 EDA 封装落位路径（V0.2）

`src/product/build.mjs` 不直接操作 EDA；落位由 `lceda-pro invoke` 驱动，结果写成 `reports/eda-placement.json` 再被产品态读取。

1. 复制源工程到 `.staging/WishEDA Product 20261208`，源工程只读。
2. 在副本新建 `WishEDA Product V1`：原理图 `Schematic4` / `P1`，PCB `PCB4`。
3. 用 `lib_Device.search` / `searchByProperties({supplierId})` 按立创编号反查 15 个系统库器件；`libraryUuid` 统一补 `0819f05c4eef4c71ace90d822a990e87`。
4. 原理图放 15 个同料号符号；`pcb_Document.importChanges(schematicUuid, true)` 导入 PCB，再移动器件到板内。
5. 板框 `['R',0,0,2400,1600,0,0]`，器件 y 取负值；`pcb_Drc.checkDetailed({})`。
6. `pcb_Document.save()` / `sch_Document.save()`；`get3DFile(...)` 导出 ZIP/OBJ/MTL。
7. `build.mjs` 的 `readEdaPlacement()` 把 `edaPlacement` 写进 `packageState`、`state`、`scene.product` 和 CLI 返回；UI 只显示证据和边界。

**已验证死路**：`lib_Device.batchSearchDevices` 返回 `result.lists is not an array`；不要重复。短 stub + net label 在 USB-C/ESP32 密集引脚触发 `PARAM_INVALID 网络名冲突`；`Board3` 已删除。`importChanges` 初始把器件放在 y≈-2660，必须移到负 y 板内。

**证据核验**：`wisheda eda-verify` 只读读取 `reports/eda-placement.json`，逐项核对 EDA-V01–V15：15 个器件、DRC `passed`/0、11 条网络、140 段铜箔/16 过孔、PCB/原理图/3D/Gerber/BOM/坐标/IPC 的字节数与 SHA256；任一不符即失败，不沿用旧 DRC 结论。它只证明“证据链一致”，不改变 `productionReady=false`。

### 2.8 原理图连网与 PCB 布线路径（V0.3）

连网/布线仍由 `lceda-pro invoke` 驱动，不经过 LLM 的“口头通过”。

1. `src/lceda/netwire.mjs` 读 `reports/sch-pins.json` 的真实引脚坐标/rotation，按网络生成 40 条 15 EDA 单位短桩，并做几何冲突预检。
2. 每条短桩用 `SCH_PrimitiveWire.create([x1,y1,x2,y2], net)` 写入 `Schematic4`；第二个参数直接给网络名，绕开 `createNetLabel` 在密集引脚的 `PARAM_INVALID 网络名冲突`。
3. `SCH_Netlist.getNetlist('Protel2')` 复读 11 条网络 / 40 端点；`sch_Document.save()` 落盘。
4. `pcb_Document.importChanges(schematicUuid, true)` 把网络导入 `PCB4`；带网络 DRC 初始报 40 个 `No Connection`，作为“网络已导入但无铜箔”的预期中间态。
5. `pcb_Document.startAutoRouting({layers:[1,2], cornerStyle:45, optimization:'COMPLETION'})` 作业模型首轮布线；完成后用并查集核对每条网络是否单岛。
6. 若某网络分岛，**不要**用 `existingPrimitiveMode:'remove'` 只重布该网络（会重复其它网络）；用 `undoLastCommandGroup()` 回滚，再用 `existingPrimitiveMode:'keep'` + `RoutingNets:['3V3']` 补布。
7. `pcb_Drc.checkDetailed({})` 跑带网络 DRC；`pcb_Document.save()`。
8. `PCB_ManufactureData.getGerberFile/getBomFile/getPickAndPlaceFile/getIpcD356AFile` 导出真实生产资料；`reports/eda-placement.json` 记录 `routing` / `manufacturing` 与哈希。
9. `handoff` 对真实导出包做位号核对：Gerber ZIP 解包识别、BOM/坐标 xlsx 读 `sharedStrings`；`reports/real-handoff.md` 记录 `Gerber 1 / BOM 2 / 坐标 1 / 齐套`。
10. `src/product/build.mjs` 的 `manufacturingFiles()` 生成 `viewer/manufacturing/05-EDA生产资料.md`，把路径、字节、哈希写进试制包。

**已验证结果**：11 条网络 / 40 端点 / 140 段铜箔 / 16 过孔；带网络 DRC `passed` / `totalCount=0`；Gerber ZIP 29,273 B、BOM 7,719 B、坐标 8,519 B、IPC 13,002 B。详见 `docs/WishEDA_原理图连网与PCB布线_v0.1.md`。

**边界**：DRC 0 是软件规则检查，不是电气/热/EMC 验证；未打样、未拼板工艺复核、未实物测试。3D ZIP/OBJ 不包含铜箔，不能拿来当铜箔证据。

### 2.9 开放式设计规划路径（v0.4）

`wisheda open` 是不依赖 EDA/LLM 的确定性规划器，负责“目标 → 计划”的前半段：

1. `src/open/library.mjs` 解析目标域：只开放低压 USB-C / 3.3V MCU 传感器/控制板；ESP32-S3、继电器、220V、电池充电、显示屏、射频/多板等未验证块直接拒绝，不静默 `noop`。
2. 规则解析目标里的主控/传感器/蜂鸣器/外壳/预算/数量；替代组（SHT30/AHT20/BMP280）只能选一个。
3. `src/open/planner.mjs` 生成 BOM、网表草案、GPIO 映射、8 项规划检查（关键块、BOM 结构、LDO 裕量、I2C 地址、网表端点唯一、GPIO、预算、外壳规划）和 9 步 EDA 执行计划。
4. 写 `design.json` / `design.md` / `bom.csv` / `checklist.md`；**不写 `.eprj3`、不生成原理图/PCB、不跑 DRC、不导出生产资料**。
5. 放行门固定：`planning` 可为 `pass/blocked`，`schematic/pcb/drc/manufacturing` 全部 `not-run`，`production` 为 `no-go`；只有后续 EDA 执行并读回证据后，才允许改这些门。

这条路径与 2.7/2.8 的真实 EDA 路径是上下游关系，不是替代关系。开放式设计的可行性证据、缺口和 P0–P5 路线见 `docs/WishEDA_开放式设计_v0.1.md`。

### 2.10 移动类目标系统级评估（v0.5）

`open` 在进入 `library.mjs` 的目标解析前，先调用 `src/open/assess.mjs` 做产品类识别：

1. 用确定性规则识别“自动跟随行李架/小车/载物平台”等移动机器人目标，避免被默认成温湿度计；
2. 命中后不再生成 BOM/网表/PCB，而是写 `assessment.json` / `assessment.md`；
3. 评估覆盖缺口子系统、风险门、冗余策略、干扰/场景测试矩阵、P0–P5 路线和需求问题；
4. 固定返回 `OUT_OF_VERIFIED_DOMAIN`、`canProduceNow=false`、`production=no-go`，不把评估当制造包；
5. 普通低压传感器目标仍走 2.9 的原规划器；只提电池但没有移动语境仍走原 `UNVERIFIED_BLOCK`。

这条路径解决的是“静默误分类”和“只会说未验证”两个新手问题，不是把移动平台伪装成已能生产。详见 `docs/WishEDA_移动跟随平台评估_v0.1.md`。

### 2.11 许愿式会话路径（v0.6）

`wisheda wish` 把 `open` 的一次性评估升级为可续跑的状态机。它仍是确定性规则/模板，不接大模型 API：

1. `src/open/classify.mjs` 先分类目标：`mobile-follow-cart`（0.95）、`low-voltage-mcu-sensor`（0.86）、`unknown`（0.24–0.42）。分类依据和不确定项写进会话，避免黑箱。
2. `src/open/wish.mjs` 建 `wisheda.wish.v1` 会话：按域生成 `W-01`～`W-05`、`C-01`～`C-06` 或 `G-01`～`G-05`，每题给 `defaultId`、`why`、`recommendation`。
3. 目标中已体现的约束标 `source=goal`，其余标 `source=default`；`--answer` 改答案时记录 `source=user`。非法答案返回 `INVALID_ANSWER`，不静默吞。
4. `planWish` 分三路：
   - 低压域：先拦 `W-01=battery`（`UNVERIFIED_POWER`），再用 enriched goal 调 `planOpenDesign`，写 `plan/design.json|md`、`bom.csv`、`checklist.md`；
   - 移动平台：调 `planOpenDesign` 拿 assessment，写 `plan/assessment.json|md`，不出 BOM；用户回答的 C-01～C-06 会写入 `assessment.wish.confirmedChoices`，但不会因此改变 `no-go` 结论；
   - 未知域：写 `plan/discovery.json|md`，列已验证/未验证能力，不选件、不出 BOM。
5. 门禁 `G0`～`G5`：目标/场景、架构/选件、设计计划、原理图/PCB、DRC/生产资料、台架/实物。G3–G5 永远是 `not-run`，不会因为“会话聊完”变成通过。
6. 计划后改答案：`planStale=true`；旧产物进 `supersededArtifacts`，不冒充当前设计。计划目录有跨阶段旧产物时返回 `OUT_DIR_HAS_STALE_ARTIFACTS`。
7. `wish.md` 是给人看的完整记录：目标、分类依据/不确定项、问题与默认值、决策、门禁、检查、产物、下一步、边界、参考。

边界：这是“许愿交互/状态/门禁”层，不是“任意产品自动出板”。没有真实原理图/PCB/DRC/台架证据时，G3–G5 仍不通过。详见 `docs/WishEDA_许愿式智能体_v0.1.md`。

### 2.12 制造交付包路径（v0.7）

`src/handoff/package.mjs` 只消费已验证/已生成的文件，不调用 EDA 写接口，也不联网下单：

1. `packageProduct({productDir,outDir,confirmSubmit})` 读 `viewer/product-state.json`、`reports/eda-placement.json`、`viewer/manufacturing/`、`viewer/enclosure.obj`、`viewer/model-plan.json`。
2. `xlsx.mjs` 读嘉立创 BOM/坐标 xlsx，统一成 `{designator, midX, midY, rotation, layer, supplierPart}`。
3. `artifacts.mjs` 做 OBJ→ASCII STL、STL 三角面计数、SHA256、试装外壳生成、敏感信息扫描。
4. `documents.mjs` 生成 README/CHECKLIST/JLC-ORDER/装配说明书/测试记录/打印设置/提交说明。
5. `packageWish({sessionDir,outDir,confirmSubmit})` 只允许 `stage=design-plan`；没有 EDA 时写 `provisional` STL + BOM，状态 `blocked`，不伪造 Gerber/坐标。
6. `checkHandoff` 检查 `PKG-01`～`PKG-13`；`verifyHandoffPackage` 检查 `VERIFY-01`～`VERIFY-05`。
7. `--confirm-submit` 只写 `submit/SUBMIT-INTENT.json`：`confirmedByUser=true`、`autoSubmitted=false`、`manualUploadRequired=true`，不调用嘉立创 API。

边界：`ready-for-prototype-order` 只代表可人工提交样机打样；`productionReady` 永远 false，直到有拼板/工艺复核、SMT 首件、实物上电/热/EMC/跌落证据。移动平台返回 `PACKAGE_DOMAIN_NOT_READY`。详见 `docs/WishEDA_制造交付包_v0.1.md`。

## 3. 工具与权限

写工具识别是“名字匹配 + 显式授权”的双保险：

```js
const WRITE_RE = /(write|set_|modify|delete|remove|create|place|move|rename|launch|click|type|drag|scroll|save|export|sync|batch)/i;
```

- 只读工具：`get_*`、`list_*`、`read_*`、`query_*`、`check_*`、`doctor` 等。
- 写工具：`set_*`、`modify_*`、`delete_*`、`create_*`、`place_*`、`save`、`export` 等。
- 拒绝时给模型一条工具结果，让模型向用户解释，而不是静默跳过。

这不是完美的权限系统，但能防止“模型自作主张改板”。真正的强约束应在 MCP 服务端再做一次 allowlist。

## 4. 证据链

每个结论至少要有一种证据：

| 结论 | 最低证据 |
|---|---|
| 工程有多少元件 | `.eprj3` 解析统计 + 文件路径 |
| 某器件缺封装 | 该器件记录 + 文件相对路径 |
| 改版成功 | before 值 + 写工具返回 + 读回值 |
| DRC 通过 | 本次 `pcb_Drc.checkDetailed` 原始返回 + `checkedAt` + 工程/PCB UUID；缓存结果必须标注 |
| 交付包齐全 | 文件存在 + 时间戳 + 位号对齐 |

没有证据的结论只能写成“未验证/待确认”。

## 5. 错误模型

| 场景 | 行为 |
|---|---|
| `lceda-pro` 不存在 | `doctor` 退出码 2，提示安装或设置 `LCEDA_BIN` |
| MCP 启动失败 | `mcp-tools` 退出码 2，提示先启动专业版 |
| 工程索引缺失 | `inspect` 仍返回文件统计，`indexError` 标注 |
| 记录坏行 | 进入 warnings，不中断解析 |
| LLM HTTP 错误 | 抛出状态码与响应片段，不重试到死 |
| 工具执行失败 | 作为工具结果回给模型，继续或收敛 |
| 达到最大步数 | `ok=false`，输出未收敛，退出码 4 |

## 6. 与赛事要求的对应

- **真实接入**：MCP stdio + CLI `invoke`，不是预设结果。
- **实际可用**：离线体检可直接跑；在线改版必须真实读回；许愿会话可续跑且改答案会 stale。
- **可复现**：合成 fixture + 81 个测试 + CI。
- **开源交付**：README、验收表、技能包、演示脚本。
- **连续记录**：`docs/devlog.md` 按日期追加，不一次性补写。

## 7. 已知限制

- 真实 DRC 依赖一个已加载工程的编辑器会话。CLI 新建的后台会话可能只有工程数据、没有可激活的标签页；`drc` 会优先复用 `session list` 中的同名会话，仍失败时需在专业版 GUI 打开工程后重试。
- `pcb_Drc.checkDetailed` 返回的 `violations` 已校准；但 `failedItems` 在本次实测为 0，不能把它当作“违规数”，应以 `totalCount` 与 `violations` 为准。
- `.eprj3` 记录格式为兼容解析，不是官方完整 schema；未知记录进入 warnings。
- ECO 当前只改 `Value`，不会自动替换 LCSC 料号/封装/数据手册；遇到料号变更必须人工确认，不能把“值改了”当成“料换了”。
- 写工具识别基于名称，真实 MCP 工具名需要在实机接入后校准。
- 模型端点默认本地，未验证；参赛演示前必须跑通一次真实调用。

## 8. 3D 方向

3D 协同建模另见 `docs/WishEDA_3D协同建模_v0.1.md`。V0 只读板视图与 V1.1 增量外壳已跑通，但仍不是 v0.1.0 参赛验收项。模块边界：

- `src/lceda/export3d.mjs`：真实 EDA 导出，只读，不 `save`。
- `src/viewer/obj.mjs`、`src/viewer/server.mjs`、`viewer/index.html`：OBJ/MTL 场景、X-Ray/剖视/爆炸、证据面板、原地增量更新。
- `src/cad/plan.mjs`：口语 → FeaturePlan / 增量补丁；当前规则解析，LLM 接入时只允许输出同构 JSON。
- `src/cad/kernel.mjs`：Manifold WASM 执行抽壳/圆柱/布尔，输出 OBJ + 体积/包围盒/三角形读回。
- `src/cad/apply.mjs`：读 `model-state.json` → 解析补丁 → 内核执行 → 写 OBJ/state/scene；失败不覆盖上一版。

核心结论：对话式参数化建模 + 3D 剖视/透视；LLM 只出 FeaturePlan，几何内核执行并校验；先只读 3D 板视图，再盒子/外壳特征，最后板壳干涉。V1.1 有参数状态/历史栈/撤销，但不是完整 B-rep 特征树，不能单独选中某个孔改坐标。




## 9. 新手引导与安装层（v0.8.0）

v0.8.0 在原有 CLI/Viewer 之上加了一层“新手入口”，不改底层 EDA 证据链：

- `src/viewer/setup.mjs`：provider 卡片、配置读写、脱敏状态、连接测试、问候生成。
- `src/viewer/guide-api.mjs`：许愿会话、设计计划、交付包、样板包、ZIP/文件下载、人工确认、新手事件日志。
- `src/viewer/server.mjs`：新增 `/api/setup/*`、`/api/wish/*`、`/api/showcase/*`、`/api/guide/event`；静态服务器拒绝 `/.wisheda`、`/work`。
- `viewer/onboarding.css` / `onboarding.js`：全屏 onboarding、打招呼、导览、左侧许愿面板、计划/交付/确认 UI。
- `installer/install.ps1` / `start-wisheda.ps1` / `stop-wisheda.ps1`：Windows 安装、启动、停止；需要 Node 20+。
- `scripts/build-portable.mjs`：生成 Source/Portable ZIP 与 SHA256 清单。
- `scripts/novice-ui-test.mjs`：Chrome CDP 真实点击/输入/截图，验证欢迎→API→导览→许愿→计划→交付→确认。

数据流：

```text
浏览器 onboarding
  → /api/setup/*（配置/测试/问候）
  → /api/wish/start|answer|plan|package
  → src/agent/wish-session.mjs（分类/计划/BOM）
  → src/viewer/delivery.mjs / showcase.mjs（交付包/样板）
  → /api/wish/download|file 或 /api/showcase/download|file
```

边界：

- 自定义目标只到设计计划 + 试装/阻断包；没有原理图/PCB/Gerber/坐标/DRC 时不伪造。
- 已验证样板来自仓库内真实制造文件与 `reports/eda-placement.json`；Portable 包不带 `.staging`，所以样板检查会多 1 个 `warn`（EDA 源快照），不影响 Gerber/BOM/坐标/STL。
- API Key 只写本机，服务端不回传明文，静态服务器拒绝访问。

## 10. 许愿画布（v0.9.0）

v0.9.0 不改后端会话/计划/交付协议，只在前端加“概念层”：

- `viewer/wish-concept.js`：纯数据层，`build()` 生成概念包络 parts/brief/envelope，`diff()` 生成 `+/-/~` 变化；支持 robot/sensor/lamp/audio/display/device。
- `viewer/index.html`：默认 `showWishBlank()`；`renderWishConcept()` 把 parts 画成方块/圆柱 blockout；`loadDemo()` 只在显式样板时加载 OBJ；`window.WishEDAView` 暴露给 onboarding。
- `viewer/onboarding.js`：`applyConcept()` 统一刷新中央与左栏；`renderQuestions()` 一次一题；选项只写入 `previewAnswers`，确认后才写 `answers`；`answerAndPlan()` 只在最后一题确认或显式“全部用推荐值”后调用。
- `scripts/novice-ui-test.mjs`：新增空白态、一次一题、选项预览、机器人目标断言。

数据流：

```text
用户目标
  → /api/wish/start（会话/问题）
  → WishEDAConcept.build（概念包络）
  → renderWishConcept（3D blockout + 解析卡 + diff）
  → 选项点击：previewAnswers → build → diff（不提交）
  → 确认：answers 落库 → 下一题
  → 最后一题：/api/wish/answer → /api/wish/plan → 计划/阻断
```

边界：

- 概念包络是前端示意，不是 CAD/B-rep，不导出 STEP/STL，不进入制造交付包。
- 机器人/移动平台仍只到系统评估；概念画布不能绕过后端门禁。
- 只有显式“看完整样板”才加载仓库内已验证产品；默认空白。
- 视觉层不改变 `/api/wish/*` 的阻断规则（如锂电池未验证、缺 Gerber/坐标/DRC）。
