# WishEDA（许愿EDA）

用自然语言/目标驱动嘉立创EDA专业版，做**目标规划、工程体检、可控改版、交付核对**的硬件工程 Agent。

> 参赛项目：嘉立创EDA「AI驱动硬件开发工具生态热身赛」· AI Agent 赛道。
> 本仓库为赛事期间新立项项目，独立于其他项目文档。
>
> `#嘉立创EDA AI生态热身赛`
>
> 当前版本：`0.17.0`（2026-12-11 写操作反思：受控试移 `write-probe` 进入同一账本，预测动作能否安全完成，实际回滚/DRC/源工程 SHA256 入账，工具先验连续更新）。

## 先看演示

- **新手安装包（v0.17.0）**：`WishEDA_v0.17.0_Portable.zip` → 解压 → 右键 `installer/install.ps1` → 使用 PowerShell 运行 → 桌面 `WishEDA` 快捷方式。详细步骤见 `installer/README-安装.md`。发布资产 SHA256 见 GitHub Release 的 `release-v0.17.0.json` / Release Notes。
- 演示视频：[GitHub Release 附件](https://github.com/xu-xiang66/WishEDA/releases/download/v0.3.1/WishEDA_Demo_v0.3.1.mp4)（1920×1080，2 分 45 秒，中文旁白；**v0.3.1 录制；v0.4–v0.8 尚未重录视频**；发布说明与统一话题见 `viewer/WishEDA_Demo_发布说明.md`）
- 3D / BOM 预览：`viewer/screenshot-bom.png`

![WishEDA BOM + 3D 包络](viewer/screenshot-bom.png)

## 它解决什么问题

硬件工程师在打样前经常要重复做三件事：

1. 检查工程里有没有缺封装、缺 BOM 字段、重复位号、无测试点等低级问题。
2. 改一个电阻/电容参数，然后读回、跑 DRC，确认没有改坏。
3. 核对 BOM、坐标、Gerber 是否齐全、位号是否对得上。

WishEDA 把这三件事做成一个“先读工程、再动手、最后交证据”的 Agent：

- **默认只读**：不加 `--allow-write`，只能读工程、跑检查、出报告。
- **写操作显式放行**：改版必须用户明确授权。
- **结论必须有证据**：文件、工具返回、DRC 结果、读回值，缺一不可。
- **不假装成功**：工具报错、CLI 未启动、DRC 未运行，都会如实标注。

## 当前状态（2026-12-11）

已完成并通过离线测试：

- `.eprj3` 文件夹工程只读解析（原理图 / PCB / 面板、元件去重、统计、告警）。
- DFM/BOM 规则 DFM001–030，含缺封装、缺 BOM 字段、重复位号、无测试点等。
- Markdown 体检报告：问题总览、逐项证据、真实 DRC 章节、参赛验收表。
- 嘉立创EDA CLI 适配：`doctor` / `open` / `invoke` / `--mcp stdio`。
- MCP stdio 客户端：initialize / tools/list / tools/call / 超时 / 子进程退出。
- Agent 循环：只读工具自动执行，写工具默认拒绝，显式放行后执行。
- 技能包：DFM 体检、ECO 改版、交付核对。
- 真实接入：官方嘉立创EDA专业版 4.1.126 已安装，`doctor` 返回 `connected: true`；真实工程可读到 C1（0402 / FH 风华 / C1523）；烟测工程真实 DRC 跑出 `failed`（`Import Changes`），产品板 `PCB4` 另做 15 器件落位后 DRC `passed`（见下）。
- 真实 ECO：`eco` 已能把 C1 的 `Value` 从 2.2nF 改到 2.4nF 并读回；同时检测到 LCSC 料号/描述/数据手册仍指向旧值，作为告警保留，不假装换料成功。
- 交付核对：`handoff` 扫描 Gerber/钻孔、BOM、坐标文件，按工程位号找缺项；合成工程无交付包时正确报 3 个缺项。已支持嘉立创真实导出包（Gerber ZIP + BOM/坐标 xlsx），实跑 `reports/real-handoff.md`：Gerber 1 / BOM 2 / 坐标 1，15 个位号全匹配，结论齐套。
- 试产候选放行清单：`reports/production-release.json` 记录 placement/netlist/routing/drc/manufacturing/handoff 全 true，`ordered=false`、`panelizationReviewed=false`、`physicalTested=false`、`productionReady=false`；证据链落成可报价/可打样候选，但不自动下单。
- 试产候选包：`viewer/WishEDA_Product_V1_试制产线包.zip`，61,394 B，SHA256 `51C0E527…`，内含 `manufacturing/`、放行清单、交付核对和 EDA 证据。
- EDA 实封装落位：staging 副本新建 `WishEDA Product V1` / `Schematic4` / `PCB4`，15 个立创编号器件，板框 60.96×40.64 mm，真实 DRC `passed` / 0 violations；3D ZIP 686,865 B，OBJ 12,195 顶点 / 21,586 面；见 `reports/eda-placement.json`。
- 原理图连网 + PCB 铜箔：40 条带网络名短桩，`Protel2` 网表 11 条网络 / 40 端点；`Import Changes` 后两轮自动布线，140 段铜箔 / 16 过孔；带网络 DRC `passed` / 0 violations。
- 真实生产资料：Gerber ZIP 29,273 B（15 条目）、BOM xlsx 7,719 B（14 行）、坐标 xlsx 8,519 B（16 行）、IPC-D-356A 13,002 B；落在 `viewer/manufacturing/`。
- EDA 证据核验：`wisheda eda-verify` 只读复核 EDA-V01–V15：15 个器件、DRC `passed`、11 条网络、140 段铜箔、Gerber/BOM/坐标/IPC 与 PCB/原理图/3D 的字节数和 SHA256；文件被改动或证据缺失都会失败。设计与边界见 `docs/WishEDA_证据链核验_v0.1.md`。
- **开放式设计规划器（v0.4.0）**：`wisheda open "<目标>"` 把目标变成规格、候选、用户选件、BOM、网表草案、规划检查和 EDA 执行计划；默认 ESP32-C3 + SHT30，12 行 BOM / 15 个器件 / ¥18.30；支持 `--select aht20` 等已验证替代件。ESP32-S3、继电器、蜂鸣器、220V、电池充电、显示屏等未验证块会明确拒绝，不再静默 `noop`。它只产出计划，不写 `.eprj3`、不生成原理图/PCB、不跑 DRC；见 `docs/WishEDA_开放式设计_v0.1.md`。
- **移动类目标系统级评估（v0.5.0）**：`open` 现在会先识别“自动跟随行李架/小车/载物平台”这类移动机器人目标，不再把“电池+轮子+避障”误判成温湿度计。它不会硬凑 BOM，而是输出 `assessment.json` / `assessment.md`：缺口子系统、悬空障碍风险、冗余策略、干扰测试矩阵和 P0–P5 路线；见 `docs/WishEDA_移动跟随平台评估_v0.1.md`。
- **许愿式会话（v0.6.0）**：`wisheda wish` 把一次性 `open` 升级为可续跑会话：先分类目标/置信度，给出建议默认值和决策记录，再按域进入设计计划、系统评估或发现报告。改答案会把旧计划标记 `stale`；移动平台和未知域只出评估/发现，不生成 BOM/PCB；见 `docs/WishEDA_许愿式智能体_v0.1.md`。
- **制造交付包（v0.7.0）**：`wisheda package --product viewer` 把已验证产品打成可人工提交打样的交付包：真实 3D 外壳转 STL、BOM-JLC/CPL-JLC、Gerber/BOM/坐标/IPC 拷贝、装配说明书、测试记录、打印设置和 `manifest.json` 哈希清单。`--confirm-submit` 只写人工确认记录，**不联网下单/不代付款**；移动平台仍拒绝打包，只保留系统评估；见 `docs/WishEDA_制造交付包_v0.1.md`。
- **新手引导与安装包（v0.8.0）**：`WishEDA_v0.8.0_Portable.zip` 解压后运行 `installer/install.ps1`，安装到桌面并生成快捷方式。首次打开是欢迎页 → API 选填（6 家入口，可跳过）→ 主界面打招呼 → 60 秒导览 → “你想做什么物件” → 问题卡/推荐值 → 设计计划 → 制造交付包 → 人工确认。API Key 只存本机 `viewer/.wisheda/config.json`，服务端拒绝静态访问；自定义目标缺 EDA 证据时明确 `blocked`，只有已验证样板能到 `ready-for-prototype-order`。实测记录见 `docs/onboarding-v0.8.0.md`、`reports/v0.8.0-novice-ui-log.json`、`reports/v0.8.0-installed-ui-final/`。
- **许愿画布（v0.9.0）**：主界面初始为空白工作台；说目标后才出现“概念包络”，一次只问一题，选项先热更新、点“确认”才写入；左下实时显示 `+ 新增 / - 移除 / ~ 尺寸或包络变化`。完整样板必须显式点“看完整样板”，否则不加载。概念包络明确标注“非可制造结构”，不冒充 CAD/STL/PCB；机器人/跟随平台只出概念与系统评估，不生成 BOM/PCB/交付包。实测记录见 `docs/onboarding-v0.9.0.md`、`reports/v0.9.0-novice-ui-log.json`、`reports/v0.9.0-installed-ui-final/`。
- **新手卡点修复（v0.9.1）**：真实桌面走查发现两处新手会卡住：样板人工确认后“做我自己的目标”被挤到可视区下方；阻断包只能先“回看计划”才能找到完整样板。现在左栏顶部固定“从头开始”，阻断包直接给“看能打样的完整样板”。仓库版与桌面安装版均跑完 18 步真实 Chrome 流程，新增断言通过；见 `docs/onboarding-v0.9.1.md`、`reports/v0.9.1-installed-ui/`。
- **逐句对话建模（v0.10.0）**：中间默认空白，不再预置整机；用户每说一句，前端 POST `/api/wish/chat` 真实调用本机 OpenAI 兼容模型，返回结构化场景并热更新 3D 元件、外壳与 PCB 排版。新增 `viewer/wish-visual.js` 程序化元件（PCB/ESP32-C3/SHT30/OLED/USB-C/电池/轮/电机/扇叶/外壳等）和右上角 2D PCB 面板；`inferPcb` 在模型漏掉 PCB 时按元件位置自动排版并画正交走线。实测覆盖温湿度计与桌面小风扇两类产品，3 条连续对话均通过；见 `docs/onboarding-v0.10.0.md`、`reports/v0.10.0-agent-chat/`、`reports/v0.10.0-agent-fan/`。
- **专业工具优先（v0.11.0）**：不再自己从零实现 EDA。许愿对话识别“嘉立创 / 专业版 / 原理图 / 封装 / DRC / Gerber / 打样 / 开板 / 生产文件”等真实工程意图后，直接返回 handoff，不强迫模型生成整机 JSON，也不要求先接模型；UI 出现专业工具卡和工程下拉框，可检查 `lceda-pro doctor`、打开所选 `.eprj3`、让工程 Agent 通过 MCP 调专业工具、跑真实 DRC。工程 Agent 默认只读，写操作必须 `confirm=true`；真实结果必须带 sessionId、PCB、DRC 明细，缺证据不许说通过。实测：嘉立创EDA专业版 4.1.126，`PCB4` 真实 DRC `passed / 0 条`；真实 Chrome 点击“真实 DRC”与“让 Agent 调专业工具”均返回同一结果；工程 Agent 2 步完成。见 `docs/professional-tools-v0.11.0.md`、`docs/retrospective-v0.11.0.md`、`reports/v0.11.0-pro-ui/`。
- **真实板级 3D + Agent 接管（v0.12.0）**：`proRender` 真实执行 `pcb_PrimitiveComponent.getAll()` → `pcb_Drc.checkDetailed` → `pcb_ManufactureData.get3DFile(obj)`，PCB4 实测 15 个元件、3D 模型 15/15、DRC `passed / 0 条`、13,482 顶点 / 23,601 面 / 19 材质、包围盒 60.93×40.61×6.75 mm。结构覆盖率 100%（3D 模型/封装/BOM/网络各 15/15），板框/坐标/丝印/走线来自 EDA 实际工程；材质是 EDA MTL，不是照片级 PBR。新增 `/api/tools/render`、`/api/tools/pcbs`、UI 工程/PCB 双下拉与“真实 3D / Agent 检查”。修掉 MTL 绝对路径导致的主服务白模、closed session 复用、多 PCB 导错板、doctor 假阴性、长结果被裁掉。见 `docs/real-board-v0.12.0.md`、`docs/retrospective-v0.12.0.md`、`docs/assets/v0.12.0/`。
- **受控试移 + 写后 DRC + 自动回滚（v0.13.0）**：`probeMove` 把工程复制到 `.staging/WishEDA Agent Write <时间戳>`，真实执行 `pcb_PrimitiveComponent.setState_X/Y` → `done()` → `pcb_Document.save()` → `pcb_Drc.checkDetailed`，再回滚到原坐标并复跑 DRC。PCB4 / C1 实测：`700,-1100 mil` → `739.37,-1100` → 回滚 `700,-1100`；DRC `passed/0` → `failed/4`（2 条 Safe Spacing + 2 条 No Connection）→ `passed/0`；源工程未被修改。新增 `POST /api/tools/write-probe`、UI“受控试移（只写副本，自动回滚）”按钮和 `wisheda write-probe`。边界：单件、单轴 ≤5 mm、必须 `confirm=true`、必须指定 PCB；不是通用自动改板，也不会自动下单。见 `docs/write-probe-v0.13.0.md`、`docs/retrospective-v0.13.0.md`、`reports/v0.13.0-write-probe/`。
- **许愿对话里的受控试移提案（v0.14.0）**：`detectWriteProbeIntent` 不调模型，从“把 C1 往右挪 1mm 看看会不会碰线，PCB4”解析出位号、方向、毫米数和板；`chatWish` 返回 `writeProposal`，UI 显示“未执行”的确认卡，只有点“确认试移（只写副本）”才调 `/api/tools/write-probe`。实测：默认工程 `WishEDA Product 20261208`、参数 C1/1mm/PCB4；确认后 DRC `passed/0 → failed/4 → passed/0`，源 `.eprj3` SHA256 前后一致。新增 `src/viewer/write-intent.mjs`、`scripts/write-proposal-ui-test.mjs`；`probeMove` 增加基线 DRC 门禁和 `moveCode` 冷启动就绪保护。边界：单件、≤5mm、只写副本、不是通用自动改板；基线门禁负路径未做完整 UI 实测。见 `docs/write-proposal-v0.14.0.md`、`docs/retrospective-v0.14.0.md`、`docs/assets/v0.14.0/`。
- **专业工具卡上下文进入对话（v0.15.0）**：专业工具卡里选中的工程/PCB 写入 `state.proProjectFile` / `state.proPcb`，随 `/api/wish/chat` 的 `context` 传给写意图；`chooseProject` 按“上下文精确匹配 → 话里点名 → product/产品 → 第一个”选择，`readPcb` 按“话里点名 → 上下文”选择。提案卡显示“沿用专业工具卡：工程 + PCB”。修掉 `loadPcbs()` 布尔锁导致的工程加载竞态（下拉显示 Smoke、state 仍是 Product），改为请求序号，只让最后一次响应写状态；`discoverProjects()` 跳过 `WishEDA Agent Write *` / `WishEDA Write Test *`，不再让 Agent 副本把真实工程挤出 12 个下拉上限。实测：非默认工程 `WishEDA Context 20261209` + `PCB4`，C1 试移 `700 → 739.4 → 700 mil`，DRC `passed/0 → failed/4 → passed/0`，源工程 SHA256 前后一致。新增 `scripts/context-ui-test.mjs`、`scripts/context-write-ui-test.mjs`、`WRITEINT-11/12`；`npm test` 109/109。边界：上下文仅页面会话级、单件 ≤5mm、只写副本；基线负路径仍未实测。见 `docs/write-context-v0.15.0.md`、`docs/retrospective-v0.15.0.md`、`docs/assets/v0.15.0/`。
- **反思账本与工具策略（v0.16.0）**：Agent 循环在每次工具调用前记 `predictedP`，调用后记 `observed`、`costMs`、`brier`、`error`；成功、失败、写门禁拒绝、未知工具都进 JSONL，只有真正执行的调用更新工具先验。`ToolPolicy` 用 Laplace `(success+1)/(calls+2)` 估计成功率，用 UCB 给未尝试动作更高探索分，并把同一工程最多 8 行先验注入系统提示。新增 `wisheda reflection`，输出 Brier skill、反思率、已验证调用/秒、拒绝次数、校准桶和按动作统计。真实嘉立创EDA 4.1.126 / headless / `WishEDA Smoke 20261208` PCB4 跑 `pcb_Drc.checkDetailed`：`passed/0`、5322ms，账本 1 条，源工程 SHA256 前后一致。新增 `TC-06d`、`REFL-01/02/03`；`npm test` 113/113。边界：真实 EDA 只跑 1 次只读 DRC；无模型 API，未跑真实 LLM 自主循环；write-probe 尚未入账；UCB 尚未用于提示重排。见 `docs/reflection-v0.16.0.md`、`docs/retrospective-v0.16.0.md`、`docs/assets/v0.16.0/evidence.json`。
- **写操作反思（v0.17.0）**：`write-probe` 不再只返回一个布尔结果，而是作为高层动作 `write-probe:<PCB>:move` 进入反思账本。`probeMoveWithReflection` 在试移前后对源 `.eprj3` 做 SHA256，执行移动 → DRC → 回滚 → 复跑 DRC，记录 `predictedP`、`observed`、`costMs`、`brier`、`designRisk`、`drcBefore/drcMoved/drcRestored`、`sourceUnchanged`。语义拆开：`observed=1` 只表示动作安全完成并回滚，不代表布局合格；试移后 DRC 4 条单独记 `designRisk=true`。真实嘉立创EDA 4.1.126 / `PCB4` / C1 右移 1mm 三次：`passed/0 → failed/4 → passed/0`，源工程 SHA256 不变，`predictedP` 连续 `0.5 → 0.6667 → 0.75`；第三次走 Viewer API，证明 UI/CLI 同一链路。新增 `WREFL-01..04`；`npm test` 117/117。边界：只实测单件单轴；真实回滚失败/基线阻塞路径仍只有单测；无真实 LLM 自主触发。见 `docs/write-reflection-v0.17.0.md`、`docs/retrospective-v0.17.0.md`、`docs/assets/v0.17.0/evidence.json`。
- 测试：`npm test`，**117/117 通过**（v0.17.0 新增写试移账本 4 个用例）。
- 2026-12-09 鲁棒性修复：`doctor` 在 CLI 不存在时不再误报 `connected:true`；`mcp-tools` / `ask` 在 CLI 缺失时明确失败，不再抛未捕获 `spawn ENOENT`；不支持的许愿返回 `noop + warning`，不再静默成功；`3d --out` 到新目录会自动补 `index.html` / `vendor`，查看器可直接打开。
- 已知命名边界：staging 副本的内部索引名仍是源工程 `WishEDA Smoke 20261208`，板名是 `WishEDA Product V1`；`inspect` / `handoff` 显示源工程名，`eda-verify` 显示板名，这不是两个工程。
- v0.3.1 发布前复盘与门禁：`docs/retrospective-v0.3.1.md`（定位为鲁棒性修复补丁，不宣称任意产品/量产就绪）。
- v0.4.0 发布前复盘与门禁：`docs/retrospective-v0.4.0.md`（定位为开放式设计规划器 MVP，不宣称自动出板/任意产品/量产就绪）。
- v0.5.0 发布前复盘与门禁：`docs/retrospective-v0.5.0.md`（定位为移动类目标系统级评估，不宣称产品生产验证通过/可制造）。
- v0.6.0 发布前复盘与门禁：`docs/retrospective-v0.6.0.md`（定位为许愿式会话 MVP，不宣称自由对话直出任意产品）。
- v0.7.0 发布前复盘与门禁：`docs/retrospective-v0.7.0.md`（定位为制造交付包，不宣称量产放行；参考产品可人工打样，许愿域仍阻断）。
- v0.8.0 发布前复盘与门禁：`docs/retrospective-v0.8.0.md`（定位为新手入口/安装包；不宣称任意目标自动出板、不宣称量产；安装包仍需要 Node 20+）。
- v0.9.0 发布前复盘与门禁：`docs/retrospective-v0.9.0.md`（定位为许愿画布；概念包络不是 CAD/STL/可制造结构；机器人只到系统评估；不自动下单）。
- v0.9.1 发布前复盘与门禁：`docs/retrospective-v0.9.1.md`（定位为新手卡点补丁；不宣称任意目标可量产；安装仍需 Node 20+）。
- v0.10.0 发布前复盘与门禁：`docs/retrospective-v0.10.0.md`（定位为对话式视觉仿真；元件为程序化近似，不是照片级/真实 CAD；PCB 面板不是 Gerber；不宣称任意产品可制造）。
- v0.11.0 发布前复盘与门禁：`docs/retrospective-v0.11.0.md`（定位为专业工具优先；WishEDA 做意图/选型/交接，真实 EDA 由嘉立创EDA专业版执行；3D 仍为概念预览；DRC 通过不等于可量产；不自动下单）。
- v0.12.0 发布前复盘与门禁：`docs/retrospective-v0.12.0.md`（定位为真实板级 3D + Agent 只读接管；结构覆盖率 100%，但没有逐元件外观相似度评分；材质非 PBR；不放开自动改板/下单）。
- v0.13.0 发布前复盘与门禁：`docs/retrospective-v0.13.0.md`（定位为受控写探针；只改副本、单件 ≤5 mm、必须回滚并复跑 DRC；实测暴露 4 条真实 DRC 风险；不是通用自动改板，不自动下单）。
- v0.14.0 发布前复盘与门禁：`docs/retrospective-v0.14.0.md`（定位为对话到确认卡；规则解析不调模型；源工程 SHA256 前后一致；基线门禁未做负路径 UI 实测；仍是单件试移，不是通用自动改板）。
- v0.15.0 发布前复盘与门禁：`docs/retrospective-v0.15.0.md`（定位为专业工具卡上下文贯通；非默认工程实测确认/DRC/回滚；修掉加载竞态；上下文仅页面会话级；基线负路径仍未实测）。
- v0.16.0 发布前复盘与门禁：`docs/retrospective-v0.16.0.md`（定位为反思账本与工具策略；真实 EDA DRC 入账且源工程未改；Brier skill 允许为负；未跑真实 LLM 自主循环；write-probe 未入账；不宣称 AGI 总分）。
- v0.17.0 发布前复盘与门禁：`docs/retrospective-v0.17.0.md`（定位为写操作反思；真实三次试移成功入账、源工程 SHA 不变、先验连续更新；试移后 DRC 风险与动作成功分开；真实回滚失败/基线阻塞仍未实测；不宣称通用自动改板/量产）。

真实接入记录（可复现）：

```text
lceda-pro doctor
  endpoint: JLCEDAProd96dc040
  connected: true
  bridgeVersion: 4.1.126.e878aa07

node bin/wisheda.mjs inspect "C:\path\to\user\Documents\LCEDA-Pro\projects\WishEDA Smoke 20261208" --pcb PCB1
  C1 | ={Value} | 0402 | FH(风华) C1523

node bin/wisheda.mjs drc "C:\path\to\user\Documents\LCEDA-Pro\projects\WishEDA Smoke 20261208" --pcb PCB1
  DRC：failed，1 条；首条：Import Changes

node bin/wisheda.mjs eco "C:\path\to\user\Documents\LCEDA-Pro\projects\WishEDA Smoke 20261208" --ref C1 --value 2.4nF --allow-write
  ECO：C1.Value 2.2nF → 2.4nF（changed=true）
  - 警告：LCSC Part Name 与当前 Value(2.4nF) 不一致，需人工确认是否换料号

node bin/wisheda.mjs write-probe ".staging\WishEDA Product 20261208" --pcb PCB4 --ref C1 --dx 1 --dy 0 --confirm
  受控试移 C1 1mm/0mm：移动后 DRC failed（4 条），已回滚，回滚后 DRC passed（0 条）。原工程未动。

node bin/wisheda.mjs eda-verify
  EDA-V01 … EDA-V15：PASS
  结论：证据链一致；量产门禁仍为 false，不能据此投板。
```

注意：烟测工程 `WishEDA Smoke 20261208` 的真实 DRC 仍是 **failed**（`Import Changes`），不写成“通过”。产品板 `PCB4` 的 `passed` 覆盖 15 个实封装、60.96×40.64 mm 板框、11 条网络、140 段铜箔和 16 个过孔；复现命令为 `node bin/wisheda.mjs drc ".staging/WishEDA Product 20261208" --pcb PCB4`。但仍未打样、未做拼板/嘉立创工艺复核、未做实物上电/热/EMC/跌落测试，不能写成“可量产”。v0.6/v0.7 发布前都只对旧证据做了 `eda-verify` 复核（15/15 PASS，`physicalTested=false`），没有新 PCB/DRC/Gerber；v0.7 新增的是打包/校验，不是重新出板。`reports/v0.6.0-eda-verify.txt`、`reports/v0.7.0-handoff-product.txt`。

## 开放式设计与许愿会话（v0.4–v0.7）

`open` 是“目标 → 计划”的前半段，不是“目标 → 已生成 PCB”。它把用户的话拆成可检查的规格，给出已验证候选，让用户选件，并输出 BOM、网表草案、规则检查和 EDA 执行计划。

```powershell
# 默认 ESP32-C3 + SHT30；12 行 BOM / 15 个器件 / ¥18.30
node bin/wisheda.mjs open "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out designs/balcony

# 用户改选降本传感器：同组替换，BOM 降到 ¥14.00
node bin/wisheda.mjs open "温湿度计" --select aht20 --out designs/aht20

# 未验证块会明确拒绝，退出码 2
node bin/wisheda.mjs open "把主控换成 ESP32-S3，加两路继电器" --json
```

输出 4 个文件：

- `design.json`：机器可读的规格、选择、BOM、网表、检查、放行门、EDA 计划；
- `design.md`：给人看的设计计划；
- `bom.csv`：BOM 估算；
- `checklist.md`：进入 EDA 前的选件确认清单。

**边界**：`schematic / pcb / drc / manufacturing` 全部为 `not-run`；`production` 为 `no-go`。它不会伪造 DRC、Gerber 或“已出板”。为什么这样切、官方 API 能做什么、下一阶段怎么补，见 `docs/WishEDA_开放式设计_v0.1.md`。

### 移动类目标：先评估，不硬凑 BOM（v0.5.0）

“自动跟随行李架”这类目标不是一块控制板：它还包括轮组、驱动、电池/BMS、跟随定位、悬空障碍感知、遥控急停和功能安全。`open` 现在会先识别这类目标，输出：

```powershell
node bin/wisheda.mjs open "自动跟随行李架，不需要设计行李箱，只需要替换轮子，往里面添加控制模块电池，再加一个自动避障跟踪功能（注意检查悬空障碍规避风险能力），能做到自动跟随行人手里这个遥控器钥匙（能控制前后左右远近）的能力，注意冗余设计验证各种干扰能否实现，走哪里就跟到哪里" --out docs/examples/follow-cart-assessment
```

输出 `assessment.json` / `assessment.md`，不是 `design.json` / `bom.csv`：

- 缺口子系统：机械、驱动/制动、电池/BMS、跟随、避障/悬空、遥控/急停、功能安全；
- 风险门：悬空障碍漏检、跟随多径、单侧驱动失效、电池滥用、遥控干扰、人机共融；
- 冗余策略：双通道急停、异质传感器互证、看门狗、失效制动、电源保护链、黑匣子；
- 测试矩阵：制动/急停、单侧失效、跟随丢失、桌沿/横梁/细线/玻璃、台阶/坡道、WiFi/UWB 干扰、电池滥用；
- P0–P5 路线：先做安全门和台架，再谈 EDA。

退出码 `2` 是预期：这是 `OUT_OF_VERIFIED_DOMAIN` 评估，不是可制造包。详见 `docs/WishEDA_移动跟随平台评估_v0.1.md` 和 `docs/examples/follow-cart-assessment/`。

### 许愿式会话：目标 → 决策 → 计划/评估/发现（v0.6.0）

`wish` 不是“自由聊天”，而是把许愿拆成可续跑的状态机：分类、建议默认值、决策记录、门禁和产物。它解决的是“用户说一句话，Agent 到底听懂了什么、还缺什么、下一步该做什么”。

```powershell
# 新建会话：只给建议，不先生成 BOM
node bin/wisheda.mjs wish "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out wish-sessions/balcony

# 改选件/预算：记录为用户决策；旧计划会被标记 stale
node bin/wisheda.mjs wish --session wish-sessions/balcony --answer W-02=aht20 --answer W-04=50

# 生成设计计划（低电压已验证域）
node bin/wisheda.mjs wish --session wish-sessions/balcony --plan

# 移动平台：只生成系统评估，不生成 BOM/PCB
node bin/wisheda.mjs wish "<自动跟随行李架目标>" --out wish-sessions/follow-cart
node bin/wisheda.mjs wish --session wish-sessions/follow-cart --answer C-01=50kg --answer C-02=airport --plan
```

输出：

- 会话目录：`wish.json`（机器可读）、`wish.md`（给人看，含分类依据/问题/决策/门禁）；
- 低电压域：`plan/design.json`、`plan/design.md`、`plan/bom.csv`、`plan/checklist.md`；
- 移动平台：`plan/assessment.json`、`plan/assessment.md`；
- 未知域：`plan/discovery.json`、`plan/discovery.md`，明确“不选件、不画板”。

关键边界：会话可以继续，但 G3 原理图/PCB、G4 DRC/生产资料、G5 台架/实物永远是 `not-run`，除非有真实证据。改答案后旧计划会变成 `stale`，不会继续冒充当前结果。详见 `docs/WishEDA_许愿式智能体_v0.1.md`。

### 制造交付包：从设计到“可人工提交打样”（v0.7.0）

`package` 不是“自动下单”，而是把已有真实证据整理成一个可复核、可上传、可追溯的包。它解决的是“设计完了，到底该给工厂哪些文件、怎么装配、怎么防止把样机当量产”的问题。

```powershell
# 已验证参考产品：真实 Gerber/BOM/坐标/IPC + 真实 3D 外壳 STL + 装配说明书
node bin/wisheda.mjs package --product viewer --out handoff/product-v1

# 先校验完整性和哈希；不通过不改文件
node bin/wisheda.mjs package --verify handoff/product-v1

# 用户人工确认：只写 submit/SUBMIT-INTENT.json，不联网下单/不付款
node bin/wisheda.mjs package --product viewer --out handoff/product-v1 --confirm-submit

# 许愿低电压设计：可以出 BOM + 试装 STL + 装配草案，但没有 Gerber/坐标时明确 blocked
node bin/wisheda.mjs wish --session wish-sessions/balcony --package --out handoff/balcony
```

交付包包含：

- `mechanical/enclosure.stl`：真实 EDA 3D 外壳转 STL；许愿域是 `provisional` 试装件，会明确标注“不是最终板框”。
- `jlc/Gerber.zip`、`BOM.xlsx`、`CPL.xlsx`、`IPC-D-356A.ipc`：嘉立创生产文件；另有 `BOM-JLC.csv` / `CPL-JLC.csv` 人读版。
- `jlc/JLC-ORDER.md`：上传顺序、板框/层数/板厚、SMT 位号/LCSC 匹配、下单前检查。
- `assembly/assembly-manual.md|html`：来料检查、焊接/贴片、上电、烧录、功能测试、装壳、测试记录。
- `assembly/test-checklist.md`：空白实测表；未填写不等于通过。
- `design/`：产品状态、EDA 证据（本机路径已隐去）、staging 源工程快照。
- `manifest.json` / `verification.json`：文件 SHA256、检查项、阻断项、`productionReady=false`、`autoSubmitted=false`。

**状态语义**：

- `ready-for-prototype-order`：文件齐套、BOM/坐标 15/15 位号一致、DRC 0、STL 可切片、无密钥；**只代表可以人工提交样机打样**。
- `blocked`：缺 Gerber/坐标/DRC/机械模型，或包内有密钥/哈希不一致；不会生成 `confirmed-manual-submit`。
- `productionReady=false`：未下单、未拼板、未做嘉立创工艺复核、未做 SMT 首件/实物上电/热/EMC/跌落；任何“可打样”都不等于“可量产”。

移动平台（自动跟随行李架）仍然**不能打包**：它没有 P0 台架、没有已验证的电机/BMS/UWB/深度传感器块，也没有真实 PCB/DRC。`package` 会返回 `PACKAGE_DOMAIN_NOT_READY`，只保留系统评估。详见 `docs/WishEDA_制造交付包_v0.1.md`；人读文档摘录见 `docs/examples/handoff-product/INDEX.md`。

## 模型接入实测（2026-12-09）

AI Agent 赛道已用真实模型跑通一次只读 Agent 任务，不是 mock：

- 模型：本地临时 OpenAI 兼容模型（具体部署名不写入仓库）。
- 接入：OpenAI 兼容 Chat Completions；临时接入地址和 API Key 未写入仓库。
- 运行：真实调用 `lceda-pro.call`，对 `PCB4` 执行 `pcb_Drc.checkDetailed({})`。
- 结果：`ok=true`、`steps=2`、`PCB4`、`state=passed`、`totalCount=0`。
- 记录：`docs/model-verification.md`；脱敏轨迹 `docs/evidence/model-run-20261209.jsonl`。

复现时把模型端点、密钥和工程路径换成自己的；具体命令与预期结果见 `docs/model-verification.md`。

## 3D 方向（V0 已实现，V1.1 增量许愿已跑通）

你提到的“和 Agent 一句一句聊，3D 界面一步步长出立体，还能透视看内部”，准确叫 **对话式参数化建模（Conversational Parametric CAD）+ 3D 剖视/透视**；“协同建模”只在“人机协同”这一层成立，不是多人实时协同 CAD。

方案与实装记录写在 `docs/WishEDA_3D协同建模_v0.1.md`。

已跑通：

- 真实 EDA 3D 导出：`get3DFile` → ZIP → OBJ/MTL；v0.12.0 的 PCB4 实测 13,482 顶点 / 23,601 面 / 19 个材质组，包围盒 60.93 × 40.61 × 6.75 mm，15/15 元件有 3D 模型；板框、坐标、丝印、走线均来自实际工程。
- Three.js 只读查看器：X-Ray、X/Y/Z 剖视、爆炸、复位/自动旋转/适应窗口/俯视、许愿式视图指令。
- 许愿式外壳原型：中文口语 → FeaturePlan → Manifold WASM 抽壳/支撑柱/散热孔/接口口 → OBJ；板 + 外壳同屏。
- **一句一句增量许愿**：第二句只改这句话提到的参数，上一句没说到的保留；`model-state.json` 保存参数状态/历史栈，支持“撤销 / 重新开始 / 就这样”。页面原地更新，不整页刷新，对话记录不丢。
- 证据链：`scene.json` 带 ZIP/OBJ/MTL SHA256，`model-plan.json` 带体积/包围盒/三角形/OBJ SHA256，`model-state.json` 带每步 before/after 与历史。

命令：

```powershell
# 真实工程导出（需要 EDA 里已有板框/器件；否则用 --from-zip）
node bin/wisheda.mjs 3d "C:\path\to\project" --out viewer
node bin/wisheda.mjs 3d --from-zip viewer/board.zip --project "真实工程名" --pcb PCB1 --layers 2

# 本地查看器
node bin/wisheda.mjs viewer --port 4173
# 页面输入框也支持许愿式建模：说“壁厚2mm、4个M3支撑柱、5个3mm散热孔”，走 POST /api/model

# 许愿式外壳（读 viewer/scene.json 的真实板级包围盒）
node bin/wisheda.mjs model "做一个壁厚2mm的外壳，留1mm间隙，4个M3支撑柱，前面开5个3mm散热孔，开个USB口"

# 接着上一句改：只改壁厚，其他参数保留
node bin/wisheda.mjs model "壁厚改成2.5"
node bin/wisheda.mjs model "加高到24"
node bin/wisheda.mjs model "多加2个散热孔"
node bin/wisheda.mjs model "撤销"
```

当前限制：真实 3D 依赖工程里已有真实元件、封装和 3D 模型；缺模型的元件会显式告警，不会偷偷用占位盒子冒充。OBJ 是三角网格，不是 B-rep；圆角/螺纹/STEP 未实现；材质是 EDA MTL，不是照片级 PBR；DRC 通过不等于可量产。3D 已纳入 v0.3.0 演示，v0.12.0 起可用于真实板级结构核对，但仍不改变量产门禁。

## V1.2：选型勾选 → 3D 包络 → 固件 → 试制包

提出主体后，页面侧栏会给出 15 个电子元件候选（USB-C、AMS1117、ESP32-C3、SHT30/AHT20/BMP280、MOSFET、LED、阻容、按键、可选蜂鸣器），每条带封装、尺寸、价格和选型理由。蜂鸣器当前没有 GPIO 驱动/三极管/续流，`product` 构建会明确拒绝，不能生成常响的 BZ1 产线包。人打勾保存后，代码会同步：

- **3D 包络**：12 个半透明器件盒加入板/壳场景，跟随 X-Ray、剖视、爆炸。
- **BOM 与网表**：12 行 BOM、11 条网表、GPIO 分配、电源预算。
- **固件**：`viewer/firmware/` 生成 ESP32-C3 MicroPython 骨架，并在主机跑三场景仿真。
- **14 项自洽检查**：关键件、电源裕量、压差、传感器唯一、I2C 地址、GPIO、板面、3D 高度/净空、干涉、USB-C CC、BOM、固件引脚、5V 电流、软件仿真。
- **分段试制包**：全过才写 `manufacturing/01–05`；任一项失败只写 `BLOCKED.md`，并清掉旧加工清单。

```powershell
# 推荐选型重建
node bin/wisheda.mjs product --out viewer --reset

# 指定勾选（缺关键件会阻断）
node bin/wisheda.mjs product --out viewer --select usb-c-16p,ams1117-3.3,esp32-c3-mini

# 查看器里勾选并保存
node bin/wisheda.mjs viewer --port 4173

# 只读核验 EDA 落位证据链（不调用 EDA，不改工程）
node bin/wisheda.mjs eda-verify

# 生成试产候选放行清单（不自动下单）
npm run release:manifest
```

实测：默认 12 类 / 15 个器件 / BOM ¥18.30；14/14 检查通过；固件 `SIM_OK`，三场景 LED `[0,1,0]`；截图 `viewer/screenshot-bom.png`。

**边界**：`productionReady=false`。V1.2 的器件包络不是 EDA 封装；V0.3 已把 15 个选型写入 staging 的 `.eprj3`，连成 11 条网络、布出 140 段铜箔 / 16 过孔、带网络 DRC 0，并导出 Gerber/BOM/坐标/IPC；但未打样、未做拼板/嘉立创工艺复核、未做实物上电/热/EMC/跌落测试。烟测工程 DRC 仍为 `failed`。这一版是**软件层面闭环的原型**，不是可直接量产件。详见 `docs/WishEDA_原理图连网与PCB布线_v0.1.md`、`docs/WishEDA_EDA封装落位_v0.1.md`。

## 快速开始

要求：Node.js >= 20。

```bash
git clone <本仓库地址>
cd WishEDA
npm ci
npm test
```

### 最小可运行案例

以下三个案例都不需要嘉立创EDA，装完依赖即可复现。

**案例 1：全量自动化测试**

```bash
npm ci
npm test
```

预期：`tests 81 / pass 81 / fail 0`。

**案例 2：离线工程体检**

```bash
node bin/wisheda.mjs audit test/fixtures/demo-board
```

预期输出：

```text
工程：DemoBoard
问题：blocker 0 / high 1 / medium 2 / low 0
```

**案例 3：EDA 证据链核验**

```bash
node bin/wisheda.mjs eda-verify
```

预期：`EDA-V01–V15` 全部 `PASS`，并输出“证据链一致；量产门禁仍为 false，不能据此投板”。

安装嘉立创EDA专业版后：

```bash
# 1. 确认 CLI 可用
node bin/wisheda.mjs doctor

# 2. 查看 MCP 工具清单
node bin/wisheda.mjs mcp-tools

# 3. 真实 DRC（需要专业版已打开工程；多 PCB 工程必须指定 --pcb）
node bin/wisheda.mjs drc "D:/path/to/YourBoard" --pcb PCB1 --out reports/your-board-drc.json

# 4. 显式授权 ECO：改一个值并读回
node bin/wisheda.mjs eco "D:/path/to/YourBoard" --ref C1 --value 2.4nF --allow-write

# 5. 交付核对
node bin/wisheda.mjs handoff "D:/path/to/YourBoard" --out reports/your-board-handoff.md

# 6. 自然语言体检（只读）
node bin/wisheda.mjs ask "帮我做打样前体检，重点看缺封装和 BOM" \
  --project "D:/path/to/YourBoard" \
  --out reports/your-board.md

# 7. 显式授权改版（Agent 路径）
node bin/wisheda.mjs ask "把 LED1 的限流电阻从 1k 改成 330R，改完读回并跑 DRC" \
  --project "D:/path/to/YourBoard" \
  --allow-write
```

## 配置

复制 `.env.example` 为 `.env`：

```ini
LCEDA_BIN=lceda-pro
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
AGENT_MAX_STEPS=12
AGENT_ALLOW_WRITE=0
```

- `LCEDA_BIN`：嘉立创EDA CLI 可执行文件；默认 `lceda-pro`。
- `OPENAI_BASE_URL` / `OPENAI_API_KEY` / `OPENAI_MODEL`：任意 OpenAI 兼容 Chat Completions 服务；本地模型地址和模型名按实际部署填写，不要把密钥提交到仓库。
- `AGENT_ALLOW_WRITE=1` 等价于每次都加 `--allow-write`；不建议默认打开。

## 架构

```text
目标（一句愿望）
  ↓
开放式设计规划（src/open）
  ├─ 目标解析 / 已验证块候选 / 用户选件
  ├─ BOM + 网表草案 + 规划检查
  └─ design.json / design.md / bom.csv / checklist.md（plan-only）
  ↓
EDA 工程（已有工程或后续编译器生成）
  ↓
Agent 循环（src/agent）
  ├─ 系统提示 + 技能包（DFM / ECO / 交付）
  ├─ LLM（OpenAI 兼容）
  └─ MCP 工具（嘉立创EDA CLI --mcp stdio）
        ├─ 读工程 / 读图页 / 读 PCB
        ├─ DRC / DFM
        └─ 写属性 / 保存（仅 --allow-write）
  ↓
离线兜底
  ├─ .eprj3 只读解析（src/lceda/project.mjs）
  ├─ DFM 规则（src/rules/dfm.mjs）
  └─ 报告（src/report/render.mjs）
```

设计原则：

- **离线也能用**：没有装 EDA、没有模型，也能读 `.eprj3` 出体检报告。
- **在线才动手**：真实 DRC、改属性、导出，必须通过 CLI/MCP。
- **证据链**：每个结论都能追到文件、行号、工具调用或 DRC 原始返回。
- **默认只读**：写工具名匹配（write/set/modify/delete/create/place/...）时，没有授权直接拒绝。

## 测试

```bash
npm test
```

| 用例 | 覆盖 |
|---|---|
| TC-01 | `.eprj3` 读取、元件去重、统计 |
| TC-01b | 裸 JSON、双竖线分隔、坏行兼容 |
| TC-02 | DFM012/013/020/010 规则与误报 |
| TC-03 | 报告章节、证据、验收表、确定性 |
| TC-04 | MCP initialize/list/call/未知工具 |
| TC-04b | MCP 命令不存在：明确失败，不抛未捕获 ENOENT |
| TC-05 | CLI doctor/open/invoke 契约 |
| TC-05c | doctor 在 CLI 不存在时不得误报 connected |
| TC-06 | Agent 只读工具循环 |
| TC-06b | 写工具默认拒绝 |
| TC-06c | 写工具显式放行 |
| TC-07 | 真实 DRC 适配（假 CLI） |
| TC-07b | 工程目录解析到 `.eprj3` 索引 |
| TC-08 | ECO 改值、读回、元数据告警（假 CLI） |
| TC-09 | 交付核对：缺 Gerber/BOM/坐标时给阻断项 |
| TC-09b | 真实 Gerber ZIP + BOM/坐标 xlsx 位号齐套 |
| BOM-01–08 | 选型/缺件阻断/替代料/缺主控/EDA 证据/无证据不冒充落位/网表端点唯一/蜂鸣器无驱动拒绝 |
| EDA-V10–V15 | 连网+铜箔+Gerber/BOM/坐标/IPC 证据链；篡改/缺失即失败 |
| CAD-01–12 | 许愿解析、Manifold 抽壳、OBJ、增量参数、撤销、noop warning、移动口位不新建 |
| 3D-01–07 | ZIP/OBJ/scene 证据、静态服务器、建模接口、选型接口 |
| OPEN-01–09 | 目标→计划、AHT20 替换、S3/继电器/蜂鸣器/220V 拒绝、未知件、替代组冲突、预算门 |
| ASSESS-01–06 | 移动跟随目标识别、缺口/风险/测试矩阵、空目录评估、普通目标不误吞、纯电池仍走原拒绝、旧 BOM 目录拒绝混用 |
| WISH-01–10 | 许愿会话创建、AHT20 多轮回答、移动平台评估、未知域发现、电池门、会话不覆盖、非法答案、计划 stale、移动安全答案、旧计划过期 |

最近一次结果：`tests 81 / pass 81 / fail 0`。

## 目标验收表

| 赛事要求 | WishEDA 的对应实现 | 证据 |
|---|---|---|
| 原创开发 | 赛事期间新立项，独立仓库、独立文档 | 本 README、`docs/devlog.md` |
| 真实接入 | CLI 适配 + MCP stdio + `.eprj3` 解析 | `src/lceda/cli.mjs`、`src/lceda/mcp-client.mjs` |
| 实际可用 | 目标→计划、体检 / 改版 / 交付、许愿会话五个场景（open/wish 仅计划/评估，不写 EDA） | `src/open/`、`src/skills/*.md`、`bin/wisheda.mjs` |
| 开放式设计 | 目标解析、已验证块候选、用户选件、BOM/网表/检查/EDA 计划；未验证块显式拒绝；移动类目标先做系统级缺口评估 | `src/open/`、`docs/WishEDA_开放式设计_v0.1.md`、`docs/WishEDA_移动跟随平台评估_v0.1.md`、OPEN-01–09、ASSESS-01–06 |
| 许愿式会话 | 目标分类/置信度、建议默认值、决策记录、stale 门禁、计划/评估/发现三路产物 | `src/open/wish.mjs`、`docs/WishEDA_许愿式智能体_v0.1.md`、WISH-01–10 |
| 可复现 | 合成 fixture + 81 个自动化测试 | `test/`、`npm test` |
| 开源交付 | 中文 README、验收表、测试 | 本文件、`docs/acceptance.md` |
| 完整演示 | 2 分 45 秒中文演示视频，含真实终端输出与 Gerber/3D 画面 | `viewer/WishEDA_Demo.mp4` |
| 连续开发记录 | 按日期记录真实开发过程 | `docs/devlog.md` |

## 安全边界

- 不直接改写 `.eprj3` 文件；写操作走嘉立创EDA API。
- 不在未授权时执行任何写工具。
- 不把“未检查”写成“通过”；DRC 缓存结果必须标注。
- 不把合成 fixture 的结果当成真实工程结果。

## 目录

```text
bin/wisheda.mjs             CLI 入口
src/config.mjs              环境配置
src/lceda/project.mjs       .eprj3 只读解析
src/lceda/cli.mjs           嘉立创EDA CLI 适配
src/lceda/drc.mjs           真实 DRC 适配
src/lceda/eco.mjs           真实 ECO 改值/读回
src/lceda/netwire.mjs       原理图短桩/网表规划与几何校验
src/lceda/placement.mjs     EDA 证据链核验（EDA-V01–V15）
src/product/                选型/BOM/网表/固件/试制包
src/open/                   目标→选件→设计计划→EDA 执行计划（plan-only）
src/cad/                    许愿式参数化外壳
src/viewer/                 3D OBJ/场景/静态服务器
src/handoff/check.mjs       交付核对
src/lceda/mcp-client.mjs    MCP stdio 客户端
src/rules/dfm.mjs           DFM/BOM 规则
src/report/render.mjs       Markdown 报告
src/agent/                  LLM、Agent 循环、轨迹、提示词
src/skills/                 DFM / ECO / 交付技能包
test/                       自动化测试与合成 fixture
docs/                       细节设计、台账、验收、演示、开发记录
```

## 许可

MIT。合成 fixture 为自建数据，不含第三方工程文件。





