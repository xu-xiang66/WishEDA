# WishEDA 开发记录

> 真实、连续记录。每次开发追加一条，不事后补写“完美过程”。
> 时区：Asia/Shanghai。
> 公开仓库只保留可复现证据与最终材料；过程中产生的内部操作说明、调试脚本与视频生成素材已移除，历史记录中的文件名仅作过程留痕。

## 2026-12-08

### 11:40–12:00 立项与骨架

- 赛事：嘉立创EDA「AI驱动硬件开发工具生态热身赛」，AI Agent 赛道。
- 决定独立目录 `WishEDA`，独立立项。
- 写 `docs/WishEDA_细节设计_v0.1.md`、`docs/实现台账.md`。
- 建 `package.json`、`.gitignore`、`.env.example`、`LICENSE`。

### 12:00–12:20 `.eprj3` 读取与 fixture

- 实现 `src/lceda/project.mjs`：文件发现、记录解析、元件去重、统计、warnings。
- 建合成工程 `test/fixtures/demo-board`：1 原理图 + 1 PCB，4 个唯一元件、8 条记录。
- 发现：原理图和 PCB 各有一条同名元件是正常现象，最初误报 4 条“重复位号”。
- 修正：同文档类型内重复才报；跨文档合并缺失字段。测试期望从 DFM010=4 改为 0。

### 12:20–12:35 规则、报告、CLI、MCP

- `src/rules/dfm.mjs`：DFM001–030。
- `src/report/render.mjs`：固定章节 + 证据表 + 验收表。
- `src/lceda/cli.mjs`：`doctor/open/invoke/startMcp`，支持 `binArgs` 假 CLI。
- `src/lceda/mcp-client.mjs`：MCP stdio，支持按行 JSON 和 Content-Length。
- 测试首次运行：DFM013 实际 2 条（R1/TP1），high 实际 1 条（只有 DFM012），断言写错；修正后 6/6。
- 生成 `reports/demo-report.md`：high 1（C1 缺封装）、medium 2（BOM 字段）。

### 12:35–12:55 CLI 入口与 Agent 循环

- 新建 `bin/wisheda.mjs`：`doctor/inspect/audit/mcp-tools/ask`。
- `inspect` 输出工程摘要与元件；`audit` 生成 Markdown 报告；`ask` 接 MCP + LLM。
- 新建 `src/agent/llm.mjs`：OpenAI 兼容 Chat Completions，支持 tools。
- 新建 `src/agent/loop.mjs`：工具清单 → LLM → 工具调用 → 结果回填 → 收敛；写工具默认拒绝。
- 新建 `src/agent/trace.mjs`：JSONL 轨迹，记录参数、耗时、结果摘要。
- 新建 `src/agent/prompts.mjs` 与 `src/skills/dfm.md`、`eco.md`、`handoff.md`。
- 新增 `test/agent-loop.test.mjs`：TC-06/06b/06c。
- `npm test`：9/9 通过，exit 0。

### 12:56 文档同步

- 新建 `README.md`、`docs/architecture.md`、`docs/acceptance.md`。
- 更新 `docs/实现台账.md`：Step 1–8 改为 done，补 9/9 证据。
- 新增 `.github/workflows/ci.yml`：Node 20/22 跑测试 + 离线 audit。

### 13:00–13:20 真实专业版安装与探活

- 从官方 CDN 下载 `lceda-pro-windows-x64-4.1.126.exe`，238,076,248 字节。
- SHA256 `37D7AAF239CDB4397309C20D21AEAA0D5E214973B941AA384FC35FC5883FCE36`，数字签名主体为深圳嘉立创科技集团股份有限公司。
- 静默安装到 `C:\Program Files\lceda-pro`，版本 `4.1.126.e878aa07`；安装程序未写入 PATH，改为 `.env` 的 `LCEDA_BIN`。
- `doctor` 首次 `connected:false`；`open --headless true` 启动会话后返回 `endpoint: JLCEDAProd96dc040`、`connected:true`。
- 发现专业版 MCP 只暴露 3 个元工具：`lceda-pro.help`、`lceda-pro.discover`、`lceda-pro.call`；编辑器 API 走 `invoke`。

### 13:10–13:25 真实工程与解析器修复

- 用 `dmt_Project.createProject` + `dmt_Board.createBoard` 新建 `WishEDA Smoke 20261208`。
- 放入 C1523（1nF 0402 电容，FH 风华），分配位号 C1。
- `inspect` 最初元件数为 0：真实 `.eprj3` 一行是“记录头 `||` 载荷”，旧解析只取第一段或最后一段。
- 修复 `parseRecord`：解析全部 `||` 分段并合并，ATTR 记录按 `parentId` 归并；真实工程 records 从 186 增到 361，components 从 0 变 1。
- `inspect` 输出：`C1 | ={Value} | 0402 | FH(风华) C1523`。
- 合成 fixture 曾被真实编辑器写入额外文件，统计从 1/1/0 变 2/2/1；清理后测试恢复。

### 13:20–13:35 真实 DRC 接入

- 新建 `src/lceda/drc.mjs`：`runDrc` 打开工程/复用会话，轮询 PCB，打开并激活，调 `eda.pcb_Drc.checkDetailed({})`。
- 新建 `bin/wisheda.mjs drc`：输出摘要、写 `reports/<工程>-drc.json`、失败退出码 5。
- 真实 DRC 返回：`state:"failed"`、`totalCount:1`、`failedItems:0`；违规 `Import Changes / Netlist Error`，说明 PCB 与原理图网表不同步。
- 新增报告 DRC 章节：`audit --drc` 会把真实结果写进 Markdown，并在结论里写“DRC failed，不能宣称可打样”。
- 新增 `test/drc.test.mjs`（TC-07/07b）；`npm test` 11/11 通过。
- 坑：`dmt_Project.waitForReady(undefined, 60000)` 在新会话会返回 false，改为不传参；CLI `invoke` 默认 60 秒，需显式 `--timeout`；新建后台会话可能没有可激活标签页，`drc` 改为优先复用同名会话。

### 13:35–13:50 真实 ECO 读回

- 新建 `src/lceda/eco.mjs`：按位号遍历原理图页，`sch_PrimitiveComponent.modify` 改 `otherProperty.Value`，再 `get` 读回。
- 新建 `bin/wisheda.mjs eco`：必须显式 `--allow-write`，否则退出码 3；结果写 `reports/<工程>-eco.json`。
- 真实结果：C1 `Value` 2.2nF → 2.4nF，`changed=true`，读回 2.4nF。
- 发现：只改 `Value` 不会同步 `LCSC Part Name`、`Description`、`Datasheet`；三者仍指向 1nF 旧料，已作为 3 条告警写入 JSON，不宣称“换料完成”。
- 改版后 DRC 仍为 `failed`，仍是 `Import Changes`，说明网表同步问题未解决；ECO 不能只看单测，要看读回和 DRC。
- 新增 `test/eco.test.mjs`（TC-08）；此时 `npm test` 12/12 通过。

### 13:50–14:05 交付核对

- 新建 `src/handoff/check.mjs`：扫描 Gerber/钻孔、BOM、坐标文件；按工程位号做交集，缺项给 HND001–005。
- 新建 `bin/wisheda.mjs handoff`：无文件时退出码 5，生成 `reports/demo-handoff.md`。
- 合成工程实跑：Gerber 0 / BOM 0 / 坐标 0，3 个缺项（HND001 blocker、HND002/003 high）。
- 新增 `test/handoff.test.mjs`（TC-09）；`npm test` 13/13 通过。
- 限制：BOM/坐标只做文本位号交集，不解析真实 Excel 合并单元格；真实工程还没有导出交付包，不能宣称“交付核对通过”。

### 13:40–14:00 3D 协同建模方向

- 用户提出：Agent 按许愿式口语逐步生成/修改 3D，界面可透视看内部。
- 定名：对话式参数化建模（Conversational Parametric CAD）+ 3D 剖视/透视；不是多人协同 CAD。
- 写 `docs/WishEDA_3D协同建模_v0.1.md`：FeaturePlan、几何内核、校验、3D 视图、V0–V2 路线、3D-01–08 验收。
- 选型结论：PCB 板级 3D 先用 Three.js 只读视图 + 剖切/透明；机械件原型用 Manifold/three-bvh-csg；要 STEP/工程精度再上 OCCT/build123d。
- 明确不做：LLM 直接吐网格、多人实时协同、自由曲面；不把设计稿写成“已实现”。
- 核查真实 `PCB1.epcb2`：只有 `DOCHEAD`/`META`，没有板框几何；V0 的板框/层叠必须走嘉立创EDA API，不能拿文本解析冒充 3D。

### 14:05 Git 本地提交

- `git init -b main`，首个 commit `ad27b3e`：48 个文件，含真实 DRC/ECO/报告证据。
- 第二个 commit `3643008`：加入 ECO 读回、交付核对、13/13 测试与文档同步。
- 尚未推送 GitHub：本机没有 `gh`，也没有配置远程仓库/凭据；不伪造公开链接。

### 14:10–15:10 V0 3D 查看器：从“加载中”到真实渲染

- 现象：页面停在“正在加载 3D 场景”，`metaProject` 为“读取中…”，无 canvas，`bootError` 为空。
- 排查：模块本身能执行（最小 `module-test.html` 的 `window.__module='yes'` 成立），但 `import('/vendor/three.module.js')` 报 `Failed to fetch dynamically imported module`。
- 根因：`three@0.187.0` 的 `three.module.js` 顶部 `import { ... } from './three.core.js'`，而 `viewer/vendor/` 只复制了 `three.module.js`，漏了 `three.core.js`。模块解析失败时页面不会进入 `load()`，所以所有元数据都停在初始值。
- 修复：复制 `node_modules/three/build/three.core.js` 到 `viewer/vendor/three.core.js`；新增 `test/viewer.test.mjs` 的 3D-05，专门断言分体模块存在，防止再漏。
- 修复后：`metaProject=WishEDA Smoke 20261208`，`loading:none`，`canvas:true`，`bootError:""`。
- 证据：`screenshot-live.png` 首次渲染；后续 `screenshot-assembly.png` 为板+外壳实体。

### 15:10–15:50 V0 证据链与参数化外壳 V1

- `src/viewer/obj.mjs` 增加 SHA256、`materialFaces`、`g/o` 组解析；`scene.json` 记录 ZIP/OBJ/MTL 哈希与字节数。
- `bin/wisheda.mjs 3d --from-zip` 增加 `--project`/`--pcb`/`--layers`，解决 `--from-zip` 时来源写成 `"board"` 的问题；重新生成后 `source.project=WishEDA Smoke 20261208`、`pcb=PCB1`、`copperLayers=2`。
- 安装 `manifold-3d@3.5.5`，新增 `src/cad/plan.mjs`（规则解析 FeaturePlan）与 `src/cad/kernel.mjs`（Manifold 抽壳/支撑柱/散热孔/矩形接口 → OBJ）。
- 新增 `bin/wisheda.mjs model "<许愿>"`：读真实 `scene.json` 的板级包围盒，生成 `enclosure.obj`、`enclosure.mtl`、`model-plan.json`，并把 `scene.models` 更新为板+外壳两模型。
- 实跑：外壳 66.93 × 46.61 × 18 mm，体积 13,189.99 mm³，2,180 三角形，genus 5；`model-plan.json` 记录 OBJ SHA256。
- `viewer/index.html` 支持 `scene.models` 多模型：板+外壳同屏，X-Ray 时外壳更透明，爆炸时外壳上移、板留原位；证据面板显示 ZIP/哈希/材质组。
- `src/viewer/server.mjs` 增加 `POST /api/model`，`wisheda viewer` 注入 `applyWish`；在 3D 页面输入“壁厚2mm/4个M3支撑柱/5个散热孔/开个USB口”会真的重算并写盘，然后页面重载。实测同一句话生成 127,011 B OBJ、13,189.99 mm³。
- 新增 `test/cad.test.mjs`（CAD-01–06）、`test/viewer.test.mjs` 的建模接口用例；`npm test` 25/25 通过。
- 限制：V0 真实导出仍来自临时会话（真实 `PCB1.epcb2` 无板框/器件），没有 `save()`；V1 规则解析不接 LLM，没有特征树回滚、圆角/螺纹/STEP。（V1.1 已补参数状态/历史栈/撤销，见 15:50 段；仍不是完整 B-rep 特征树。）

### 15:50–16:40 V1.1：一句一句许愿，不是一次性生成

- 用户明确：要“一句一句话许愿式跟进”，把脑子里的想法逐步具现出来；不是一次说一大堆参数、一次性完成。
- `src/cad/plan.mjs` 重构为 `parseWishPatch()`：第一次从默认参数开始；后续以 `model-state.json` 的 `current.params` 为基准，只改这句话明确提到的字段，未提到的保留。
- 新增增量语法：`壁厚改成/加厚`、`间隙`、`底板厚`、`高/高度/加高到/加高N`、`N个支撑柱/多加/少N个`、`N个散热孔/多加/少N个/孔径`、`开/去掉USB口`、`撤销/重新开始/就这样`。
- 新增 `src/cad/apply.mjs` 状态机：`model-state.json` 保存 `current.params`、`history`（每步 before/after、stats、OBJ SHA256）、`events`、`revision`；建模失败不覆盖上一版。
- `model-plan.json` 继续保存当前 FeaturePlan + 最近历史摘要；`scene.json` 增加 `modelPlan.history`、`modelState`，页面证据面板显示“第几步 / rev / 最近许愿”。
- `viewer/index.html` 改为**原地重载场景**（不再 `location.reload()`）：清旧 assembly、重新加载 OBJ/MTL、保留对话日志；输入框/快捷 chip 改为“先做第一版 → 改壁厚 → 加高 → 加孔 → 撤销”。
- 修复 `fitCamera` 在高度 24 时相机太远、模型被雾吞掉的问题：`d` 从 `z*8` 改为 `max(x,y,z*3,40)`。
- 新增浏览器端验收：在页面提交一句许愿，断言前后步骤、日志、尺寸、canvas；新增 CAD-07–10 测试。
- 实测：`壁厚改成2.5`（第1步，wall 2→2.5）→ `加高到24`（第2步，height 18→24）→ `多加2个散热孔`（第3步，5→7）→ `撤销`（回到第2步，7→5）；每步壁厚/孔数/接口口按预期保留。
- 页面实测：`before=第2步 rev4` → `after=第3步 rev5`，`canvas:true`、`loading:none`、`boot:""`，日志保留；截图 `viewer/screenshot-incremental.png`（317,863 B）。
- 当前外壳：68.13 × 47.81 × 24 mm，壁厚 2.6，5 个散热孔，体积 19,086.1 mm³，2,180 三角形；`enclosure.obj` 127,004 B，SHA256 `452c59e9…`。
- `npm test` 29/29 通过（原 25 + CAD-07–10）。
- 限制：这是“参数状态 + 历史栈”，不是完整 B-rep 特征树；不能单独选中某个孔改坐标；仍是规则解析，没有接 LLM。

### 16:40–18:10 V1.2：选型勾选 → 3D 包络 → 固件 → 试制包

- 用户要求：提出主体后，Agent 推荐仓库里的元器件/线路，旁边列出候选供人打勾；勾选结果加入三维设计，同时软件层同步写入，全部检查自洽后分段提交加工清单/规格参数/设计。
- 新增 `src/product/catalog.mjs`：15 个候选（USB-C、AMS1117、ESP32-C3、SHT30/AHT20/BMP280、AO3400、LED、阻容、按键、可选蜂鸣器），每条带封装、尺寸、价格、理由、替代组。
- 新增 `src/product/build.mjs`：选型 → BOM → 11 条网表 → 3D 包络 → 14 项检查 → 产线包门禁；失败时清掉旧加工清单，只写 `BLOCKED.md`。
- 新增 `src/product/firmware.mjs`：生成 `config.py` / `main.py` / `sht30.py` / `host_sim.py` / `scenario.json`；固件 `decide_led(temp, button_pressed)` 与主机仿真共用同一套逻辑。
- `viewer/index.html` 新增“元件选型 / BOM”卡片：15 个复选框、推荐/关键/替代标签、理由、价格、检查列表、网表/GPIO 摘要；“保存勾选”调 `POST /api/product`，成功后原地重载 3D。
- 3D 场景新增 12 个半透明器件包络（橙电源/蓝主控/绿传感/黄输出/紫输入/灰阻容），跟随 assembly 居中、X-Ray、剖视、爆炸。
- 实测：默认 12 类 / 15 个器件 / BOM ¥18.30；14/14 自洽检查；固件仿真 `SIM_OK`，三场景 LED `[0,1,0]`；试制包 6 个文件。缺关键件（只留 USB/LDO/MCU）→ 11/14，通过 `BLOCKED.md` 阻断且旧 BOM 被清。
- 新增 `test/product.test.mjs`（BOM-01–04）与 `test/viewer.test.mjs` 的 3D-07；`npm test` **34/34**。
- 页面实测：BOM 15 个复选框、12 个勾选、`网表 11 条`、`3D 包络 12 个`；点击保存后日志“选型已写入…14/14…试制包已生成”；截图 `viewer/screenshot-bom.png`。
- 量产边界：真实 EDA DRC 仍为 `failed`（Import Changes / Netlist Error），选型尚未逐颗写入 `.eprj3`，未做实物测试；`productionReady=false`，`productionBlockers` 三项明确列出。这一版是**原型试制包**，不是可直接投板/量产。

### 待补（不写成已完成）

- 真实工程导出 Gerber/BOM/坐标后跑一次交付核对。
- 处理 `Import Changes` 后重跑 DRC，验证能否 `passed`。
- 把“只改 Value”升级为“换料号/换封装”的完整 ECO 语义，或明确限制为“参数值变更 + 人工换料确认”。
- 模型端点真实跑通 `ask`。
- GitHub 仓库初始化与推送。
- 演示视频录制。



### 17:00–17:25 V0.2：把 15 个选型真的放进 EDA，DRC 从 failed 到 pass

- 目标：不再停在“3D 包络/BOM 仿真”，把 V1.2 的 15 个选型落成真实 `.eprj3` 原理图符号/PCB 封装，再跑真实 DRC。
- 安全边界：先复制真实工程到 `.staging/WishEDA Product 20261208`；所有写入只落在副本，源工程不动。
- 新建 `WishEDA Product V1`：原理图 `Schematic4` / 页 `P1`，PCB `PCB4`；板框 `['R',0,0,2400,1600,0,0]` = 60.96 × 40.64 mm。
- 立创编号反查：USB-C `C9900026744`、AMS1117 `C2891839`、ESP32-C3 `C5290152`、SHT30 `C77361`、6×6×5 按键 `C2691649`、10uF `C15850`、1uF `C15849`、1k `C21190`、4.7k `C23162`、5.1k `C23186`、AO3400 `C30094725`、红色 LED `C9900005314`。
- 第一次尝试：直接在 PCB 上 `pcb_PrimitiveComponent.create()` 放 15 个封装，DRC 报 `Import Changes / Netlist Error`；原因是 PCB 有 15 个元件、原理图 0 个。结论：不能绕过原理图，必须让两边元件一致。
- 第二次：在 `Schematic4` 放 15 个符号，再 `pcb_Document.importChanges(schematicUuid,true)` 导入 PCB；DRC 仍报 `Import Changes`，因为 PCB 手工元件的 Unique ID 与原理图不一致。改为“先导入、再移动”，Import Changes 消失。
- 第三次：DRC 通过但 3D 包围盒 y=76.65 mm，板框和器件分居两侧；原因是 PCB 的 Y 轴方向与板框 `R` 多边形方向相反。把 15 个器件 y 坐标整体减 1600 mil，3D 包围盒回到 60.93 × 40.61 × 6.70 mm，DRC 仍 `passed`。
- 最终：`pcb_Drc.checkDetailed()` → `state: passed`，`totalCount: 0`；`pcb_Document.save()` / `sch_Document.save()` 落盘；`pcb/PCB4.epcb2` 493,161 B，`sch/Schematic4/P1.esch2` 616,796 B。
- 3D：`get3DFile('wisheda-product-v1','obj',['Component Model','Via','Silkscreen','Wire In Signal Layer'],'Outfit',true)` → ZIP 686,865 B；OBJ 2,215,002 B / 12,195 顶点 / 21,586 面 / 13,956 法线；截图 `viewer/screenshot-product-v1.png`。
- 产品态接入：`src/product/build.mjs` 读 `reports/eda-placement.json`，`product-state.json` / `scene.json` 增加 `edaPlacement`；UI 显示“PCB4 · DRC pass · 15 个；但网络/铜箔未连”。`productionBlockers` 改成三条真话，`productionReady` 仍为 `false`。
- 新增 BOM-05/06；`npm test` **39/39**。BOM-06 专门锁住“没有 EDA 证据时不能冒充落位”：门禁必须写“未完成”。
- 同步修掉 `manufacturing/04-检查与仿真.md` 的旧口径：不再写“真实 EDA DRC 仍为 failed / 尚未逐颗落位”，改为从 `productionBlockers` 生成当前三条真话。
- 边界：原理图未连线、PCB 无网络/铜箔；DRC pass 只证明封装落位/板框/元件一致，不代表电路或可投板。没有 Gerber/钻孔/坐标，没有实物测试。
- 证据核验：新增 `src/lceda/placement.mjs` 与 `wisheda eda-verify`，只读核对 15 个器件、DRC pass、PCB/原理图/3D 文件字节数与 SHA256；文件被改动或证据缺失直接失败。新增 EDA-V10–12，`npm test` **39/39**。
- 真实核验输出：`EDA-V01…V09 PASS`；结论“证据链一致；量产门禁仍为 false，不能据此投板”。这不是新 DRC，只是防止旧证据被复用。

### 19:00–19:30 V0.3：真实连网、铜箔与生产资料

- 目标：把“15 个器件落位 + DRC pass”推进到“真实网络 + 真实铜箔 + 带网络 DRC + Gerber/BOM/坐标/IPC”，不再停在封装级。
- 原理图连网：放弃“短桩 + createNetLabel”（密集引脚触发 `PARAM_INVALID 网络名冲突`），改用 `SCH_PrimitiveWire.create([x1,y1,x2,y2], net)`，每个引脚按 rotation 向外伸 15 EDA 单位（150 mil）。40 条短桩读取回读全部 `ok:true`。
- 网表复读：`SCH_Netlist.getNetlist('Protel2')` 得到 11 条网络 / 40 端点：GND 11、VBUS 3、USB_CC1 2、USB_CC2 2、3V3 8、LED_CTRL 2、I2C_SDA 3、I2C_SCL 3、BUTTON 2、LED_A 2、LED_K 2。
- 抓到真实网表错误：`R1.2` 原来同时在 `GND` 和 `LED_A`，会把 LED 阳极经 1k 接地。已从 `buildNetplan()` 的 GND 删掉，保留在 `LED_A`，新增 BOM-07 断言所有端点全局唯一。
- Import Changes：`pcb_Document.importChanges('9d01ff74fcffa2b2', true)` 返回 true；带网络 DRC 立刻报 40 个 `No Connection`（每条网络一个端点），证明网络导入成功但无铜箔。
- 首轮自动布线：`startAutoRouting({layers:[1,2], cornerStyle:45, optimization:'COMPLETION'})`，约 2.5 分钟，得到 136 段铜箔 / 16 过孔；DRC 仍报 2 个 No Connection：C2.1、C3.1。
- 3V3 分岛：并查集核对发现 3V3 分成两岛（C3/R1/R2/R3 与 C2/U1/U3/U2），自动布线没有把两支接起来。
- 回滚记录：先试 `existingPrimitiveMode:'remove'` 只重布 3V3，结果把其它网络重复成 235 段 / 29 过孔 / 107 个间距违规；`undoLastCommandGroup()` 完整回滚到 136 段 / 16 过孔。结论：该模式不能用来“只补一条网络”。
- 正确补布：`existingPrimitiveMode:'keep'` + `RoutingNets:['3V3']`，只新增 4 段 3V3 铜箔，经 `(1055.7,-1070.6) → (1020.5,-1035.3) → (920.1,-1035.3)` 把两支接成单岛。
- 最终：140 段铜箔 / 16 过孔 / 11 条网络；带网络 DRC `state:"passed"`、`totalCount:0`、`violations:[]`（约 43 秒）。`PCB4.epcb2` 539,127 B / SHA256 `E00B503E25AF6FEE258BF4DB9953A9E0AFC737B43E877A7E01A90686E91A5129`；`P1.esch2` 661,738 B / SHA256 `080E5AFB729C9FA2AEE00744832C8419B6066E5CFA52C2AFF9C78845C9EEC8EC`。
- 真实生产资料：Gerber ZIP 29,273 B（15 条目）、BOM xlsx 7,719 B（14 行）、坐标 xlsx 8,519 B（16 行）、IPC-D-356A 13,002 B；全部从同一 `PCB4` 导出，哈希见 `reports/eda-placement.json`。
- 证据链扩展：`reports/eda-placement.json` 新增 `routing` / `manufacturing`；`src/lceda/placement.mjs` 增加 EDA-V10–V15；`viewer/manufacturing/05-EDA生产资料.md` 由构建器自动生成。
- 测试修复：EDA-V10 fixture 的 Gerber entries 从 4 项补到 15 项；BOM-05 对应新动态门禁“原理图未连线、PCB 无网络/铜箔”。`npm test` **41/41 通过**。
- 产品态：`node bin/wisheda.mjs product --reset --out viewer` 重建后，量产门禁写“连网+铜箔+带网络 DRC pass；Gerber/BOM/坐标/IPC 已生成，但未打样/未工艺复核；未做实物测试”，`productionReady=false`。
- 边界：软件层面闭环已打通；未下单打样、未做拼板/嘉立创工艺复核、未做实物上电/热/EMC/跌落测试。3D ZIP/OBJ 仍是落位阶段装配模型，铜箔不参与外观。

### 19:35–19:50 V0.3b：真实交付包 handoff

- 发现 `handoff` 只识别散装 Gerber、CSV BOM 和 CSV/TXT 坐标；嘉立创实际导出是 `Gerber.zip` + BOM `.xlsx` + 坐标 `.xlsx`，会被误报缺件。
- 修复 `src/handoff/check.mjs`：Gerber ZIP 解包识别 `.gtl/.gbl/.gts/.gbs/.gto/.gbo/.gbr/.ger/.drl/.xln`；BOM/坐标 xlsx 从 `xl/sharedStrings.xml` + `xl/worksheets/*.xml` 读文本；坐标扩展支持 `.xlsx`。
- 新增 TC-09b：构造 Gerber ZIP + BOM/坐标 xlsx，断言 15 个位号全匹配、结论齐套。
- 实跑：`node bin/wisheda.mjs handoff ".staging/WishEDA Product 20261208" --dir viewer/manufacturing --out reports/real-handoff.md` → `Gerber 1 / BOM 2 / 坐标 1`，结论“齐套”，15 个位号全匹配。
- `npm test` **42/42 通过**。
- 试产候选清单：新增 `scripts/release-manifest.mjs`，读产品态与 `real-handoff.md`，生成 `reports/production-release.json`：placement/netlist/routing/drc/manufacturing/handoff 全 true，`ordered`/`panelizationReviewed`/`physicalTested` 全 false，`productionReady=false`。
- 边界：`handoff` 齐套只证明文件存在且位号能对上，不代表已下单、已打样、已做嘉立创工艺复核或实物测试；不自动下单。

### 2026-12-09 00:51–01:00 真实模型接入与验收修复

- 用真实模型 `本地临时 OpenAI 兼容模型` 跑通只读 Agent：模型按指令调用一次 `lceda-pro.call`，对 `PCB4` 执行 `pcb_Drc.checkDetailed({})`，返回 `ok=true / steps=2 / passed / totalCount=0`。
- 脱敏轨迹保存到 `docs/evidence/model-run-20261209.jsonl`；说明见 `docs/model-verification.md`。
- 修复 README 复现链：补 `npm ci`，补 3 个最小案例与预期结果；测试结果从旧的 42/42 改为 45/45。
- 删除 README、`.env.example` 中的临时本地端点字样；仓库扫描无 API Key、无临时端点。
- 补视频发布说明 `viewer/WishEDA_Demo_发布说明.md`，README 与视频说明均保留统一话题。
- 边界：这次模型测试是只读 DRC，不改变 `productionReady=false`，未打样、未做实物测试。

### 2026-12-09 06:30–07:00 鲁棒性回归：连接误报、MCP 崩溃、许愿静默

- 评估先跑：`npm test` 45/45；Windows 真机 `doctor` 连接 4.1.126、`PCB4` 真实 DRC `passed / 0`、`eda-verify` 15/15、`handoff` 齐套；同时复现三个问题：
  - CLI 不存在时 `doctor` 同时输出 `ok:false` 和 `connected:true`。
  - 无 EDA 时 `mcp-tools` / `ask` 抛未捕获 `spawn ENOENT`。
  - `model` 对“移动 USB 口 / 加圆角”返回 `ok:true` 但 `action:noop`，且 `warnings` 丢失。
- 修复 `src/lceda/cli.mjs`：`connected` 必须同时满足 CLI 执行成功、JSON 存在、`value.connected === true`；新增 TC-05c。
- 修复 `src/lceda/mcp-client.mjs`：监听子进程 `error`，拒绝 pending 请求并清理；`start()` 初始化超时受 `timeoutMs` 约束；新增 TC-04b。
- 修复 `src/cad/apply.mjs`：`noop` 返回保留 `warnings`；修复 `src/cad/plan.mjs`：带“左移/右移/移到”的口修许愿不再被当成“新建 USB 口”；新增 CAD-11 / CAD-12。
- 修复 `bin/wisheda.mjs`：`3d --out` 到新目录时自动补 `index.html` 和 `vendor/`，查看器不再首页 404。
- 修复后 `npm test` **49/49 通过**；Windows 真机复跑 `doctor` / `drc` / `eda-verify` / `handoff` 均通过。
- 边界：staging 副本内部索引名仍是 `WishEDA Smoke 20261208`，板名是 `WishEDA Product V1`；这是同一个 staging 工程的源名/板名，不是第二个产品。

### 2026-12-09 07:10 Release 附件补传

- 补传 `WishEDA_Demo_v0.3.0.mp4`（7,541,668 B）到 `v0.3.0` Release；README 里的演示视频链接不再 404，实测 HTTP 200 / 可下载。
- `WishEDA_v0.3.0.zip` 仍是旧源码包，本轮未替换；`main` 已包含 49/49 测试与本次鲁棒性修复。没有把旧 tag 强行指向新代码，避免版本语义混乱。

### 2026-12-09 07:30 v0.3.1 发布前复盘与版本准备

- 新增 `docs/retrospective-v0.3.1.md`：复盘连接误报、MCP 崩溃、noop 静默、3D 新目录缺资源四类问题；结论为“可以发补丁版，不宣称任意产品/量产就绪”。
- 版本号提升到 `0.3.1`；README 与视频发布说明的 Release 链接改为 `v0.3.1`。
- 发布前复跑：`npm test` 49/49；真机 `doctor` connected true；`PCB4` DRC `passed / 0`；`eda-verify` EDA-V01–V15 全 PASS；`handoff` Gerber 1 / BOM 2 / 坐标 1。
- 发布门禁：源码包从当前提交生成，排除 `.env`、`node_modules`、`.git`；敏感信息扫描；tag 与 Release 资产发布后复核。

### 2026-12-09 07:40–08:30 v0.4.0 开放式设计规划器（MVP）

- 先做资料检索与能力边界评估，不直接改代码：官方嘉立创EDA API/CLI 能覆盖原理图放件、连网、PCB 导入变更、自动布线、DRC 与制造文件导出；但 `autoRouting()` 是 BETA，内部 900 秒硬上限，长任务需 `startAutoRouting()` 作业模型。SKiDL、PCBSchemaGen、IoTGen、SchGen 的共同结论是“LLM 提议 + 确定性表示/约束校验 + 分阶段人工确认”，不是一次性吐 PCB。
- 新增 `src/open/library.mjs`：目标域、已验证块库、替代组、未验证候选；ESP32-S3、继电器、220V、电池充电、显示屏、射频/多板均明确拒绝并给下一步。
- 新增 `src/open/planner.mjs`：目标→规格→候选→选件→BOM→网表草案→8 项规划检查→9 步 EDA 执行计划→放行门；只写 `design.json` / `design.md` / `bom.csv` / `checklist.md`，不写 `.eprj3`、不生成原理图/PCB、不跑 DRC。
- 新增 CLI `wisheda open "<目标>" [--out designs/xxx] [--select id1,id2] [--json]`；默认 ESP32-C3 + SHT30，12 行 BOM / 15 个器件 / ¥18.30；`--select aht20` 替换为 ¥14.00；未验证/高压/未知件/替代组冲突/超预算均明确失败或阻断。
- 修复旧路径的“电路级愿望静默 noop”风险：open 规划器不再静默把 ESP32-S3 改回 C3，也不再对“加两路继电器”返回空 warnings 的成功。
- 新增 `test/open.test.mjs` 9 个用例：默认计划、AHT20 替换、S3 拒绝、继电器拒绝、蜂鸣器拒绝、220V 拒绝、未知件、替代组冲突、预算门。另修 `product` 侧蜂鸣器安全门：选中 `buzzer-5v` 直接拒绝生成产线包，新增 BOM-08。
- 新增 `docs/WishEDA_开放式设计_v0.1.md`：可行性证据、分层架构、v0.4 实际落地、复现命令、未做到什么、P0–P5 下一阶段；新增 `docs/retrospective-v0.4.0.md` 发布前复盘。
- 复跑：`npm test` **59/59 通过**；`wisheda open` 默认计划 `planningReady=true`，`schematic/pcb/drc/manufacturing=not-run`、`production=no-go`；ESP32-S3 / 继电器 / 蜂鸣器 / 220V 均退出码 2。
- 版本号提升到 `0.4.0`；README/验收表/CLI 帮助同步；v0.3.1 的历史复盘保留不改。
- 边界：v0.4.0 是“目标→计划”的 MVP，不是“目标→已生成 PCB”；没有第二个真实产品，没有 open 驱动的原理图/PCB/DRC/生产资料，不能宣称任意产品/量产就绪。

### 2026-12-09 08:10–08:40 v0.5.0 移动类目标系统级评估

- 用“自动跟随行李架（换轮子 + 电池/控制模块 + 避障 + 遥控 + 悬空障碍 + 冗余干扰）”实跑 v0.4 `open`：目标被误判成温湿度计，只报电池 `UNVERIFIED_BLOCK`；这是静默误分类，不是能力不足这么简单。
- 新增 `src/open/assess.mjs`：确定性识别 `mobile-follow-cart`；命中后输出 `assessment.json` / `assessment.md`，不生成 BOM/网表/PCB；固定 `OUT_OF_VERIFIED_DOMAIN`、`canProduceNow=false`、`production=no-go`。
- 评估内容：7 个缺失子系统、8 条风险（悬空/跟随丢失/单侧驱动/电池/遥控/人机共融为 blocker）、6 条冗余策略、T-01–T-10 测试矩阵、P0–P5 路线、5 个需求问题。
- 新增 `test/assess.test.mjs` 6 个用例：移动目标识别、缺口/风险矩阵、空目录评估、普通温湿度目标不误吞、纯电池仍走原拒绝、旧 BOM 目录拒绝混用。
- 新增 `docs/WishEDA_移动跟随平台评估_v0.1.md`、`docs/retrospective-v0.5.0.md`、`docs/examples/follow-cart-assessment/`。
- 复跑：`npm test` **65/65 通过**；CLI 实跑退出码 2，输出目录只有 `assessment.json` / `assessment.md`，没有 `design.json` / `bom.csv`。
- 边界：v0.5.0 是“移动类目标评估/缺口门”，不是产品生产验证通过；没有真实移动平台、台架、UWB/3D 深度/电机/BMS 验证，也没有 open 驱动的 EDA。

### 2026-12-09 09:00–10:30 v0.6.0 许愿式会话（MVP）

- 先评估再改代码：v0.5 的 `open` 已能识别移动平台，但仍是一次性调用；用户改选件/预算要重跑，默认值不可见，旧计划不会因改答案失效。外部方案（pcbGPT/ChatEDA/PCBSchemaGen/IoTGen）共同点是“任务分解 + 分阶段确认 + 结构化校验”，不是一次性吐 PCB，因此本版只做会话状态层，不接大模型 API。
- 新增 `src/open/classify.mjs`：移动平台 0.95、低压已验证域 0.86、混合域 0.42、纯风险域 0.36、未分类 0.24；分类依据/不确定项写进会话。
- 新增 `src/open/wish.mjs`：`wisheda.wish.v1` 会话、`wisheda.wish-discovery.v1` 发现报告、低电压 W-01–W-05、移动 C-01–C-06、未知域 G-01–G-05；每题有默认值/原因/推荐；决策区分 `goal/default/user`。
- 三路计划：低压域出 `design.json`/`design.md`/`bom.csv`/`checklist.md`；移动平台只出 `assessment.json`/`assessment.md`；未知域只出 `discovery.json`/`discovery.md`。
- 门禁 G0–G5：G3 原理图/PCB、G4 DRC/生产资料、G5 台架/实物恒为 `not-run`；检查 WISH-01–05 覆盖分类可解释、假设可见、产物边界、决策可追溯、EDA 诚实门。
- stale：计划后改答案 `planStale=true`，旧产物进 `supersededArtifacts`；同目录重复 start 返回 `SESSION_EXISTS`；跨阶段旧产物返回 `OUT_DIR_HAS_STALE_ARTIFACTS`；移动平台旧 BOM 返回 `OUT_DIR_HAS_STALE_DESIGN`。
- CLI：新增 `wisheda wish`，支持 `--answer`、`--answers`、`--defaults`、`--plan`、`--json`；退出码 0/2/5。
- 测试：新增 `test/wish.test.mjs` 10 个用例，`npm test` **75/75 通过**。
- 实跑：低电压 AHT20 + 预算 50 → BOM 12 行 / 15 器件 / ¥14，`planningReady=true`；移动平台 7 个缺失子系统、`no-go`、退出码 2、只出 assessment；未知域只出 discovery。
- 文档：新增 `docs/WishEDA_许愿式智能体_v0.1.md`、`docs/retrospective-v0.6.0.md`、`docs/examples/wish-low-voltage/`、`docs/examples/wish-mobile/`；README/验收表/架构/开放式设计文档同步。
- 复查修复：`wish.md` 的覆盖示例改为通用 `--answer <编号>=<候选 id>`，不再对移动会话误用 W-02；移动评估写入 `wish.confirmedChoices`，C-01/C-02 等选择可见但不改变 `no-go`。
- 发布前复核旧 EDA 证据：`wisheda eda-verify` 15/15 PASS，`physicalTested=false`；记录在 `reports/v0.6.0-eda-verify.txt`，不写成 v0.6 新生成 PCB/DRC/Gerber。
- 边界：v0.6.0 是“许愿会话/计划/评估/发现层”，不是“任意产品自动出板”；没有 v0.6 新 PCB/DRC/Gerber，没有真实移动平台/台架测试，没有接大模型 API。

### 2026-12-09 10:40–12:20 v0.7.0 制造交付包

- 先复盘 v0.6 边界：`wish --plan` 只到设计计划/系统评估，用户仍拿不到 STL、BOM-JLC/CPL-JLC、Gerber 齐套包、装配说明和人工确认门。v0.7 只补“设计后→打样前”这一段，不改 EDA 生成能力，也不接大模型 API。
- 新增 `src/handoff/xlsx.mjs`：极简 XLSX 读取器，读共享字符串和第一个工作表，把嘉立创 BOM/坐标 xlsx 转成可校验对象；支持 `Designator`、`Mid X`、`Mid Y`、`Rotation`、`Layer`、`Supplier Part`。
- 新增 `src/handoff/artifacts.mjs`：文件记录/SHA256、OBJ→ASCII STL（n-gon 扇形三角化/负索引/按三角形重算法线）、STL 三角面计数、试装外壳、敏感信息扫描。
- 新增 `src/handoff/documents.mjs`：README/CHECKLIST/JLC-ORDER/assembly-manual.md|html/test-checklist/print-settings/SUBMIT-INTENT/JLC-UPLOAD。
- 新增 `src/handoff/package.mjs`：`wisheda.handoff.v1`，支持 `source=product` 与 `source=wish-plan`；检查 PKG-01～PKG-13；校验 VERIFY-01～VERIFY-05；生成 manifest/verification。
- `src/cad/kernel.mjs` 新增 `meshToStl`/`writeStl`，`writeEnclosure` 支持自定义 `baseName`，`meshToObj` 支持材质名；`src/handoff/check.mjs` 的 `POS_HINT` 增加 `cpl`，修复 CPL.xlsx 被误判“没有坐标”。
- `src/open/wish.mjs` 升到 0.7.0，新增 `packageWish`：只有 `stage=design-plan` 才允许打包；移动平台/发现报告返回 `PACKAGE_DOMAIN_NOT_READY`。
- `bin/wisheda.mjs` 新增 `package`、`wish --package`、`--confirm-submit`、`--verify`、`--no-eda-source`；帮助文本升到 0.7.0。
- 新增 `test/handoff-package.test.mjs` 6 个用例：参考产品齐套包、校验器篡改检测、人工确认门、许愿低电压阻断、移动平台拒绝、敏感信息扫描。
- 实跑参考产品：`status=ready-for-prototype-order`，15 位号，LCSC 15/15，BOM 12 行，CPL 15 行，STL 2180 面，44 个记录文件，11 pass / 0 fail / 2 not-run；`PKG-10` 实物测试、`PKG-11` 拼板/工艺复核 not-run，阻断量产不阻断样机。
- 实跑人工确认：`--confirm-submit` 后 `status=confirmed-manual-submit`、`confirmedByUser=true`、`autoSubmitted=false`、`manualUploadRequired=true`；再次 `--verify` 仍 PASS。
- 实跑许愿低电压：`status=blocked`，15 位号，LCSC 0/15，试装 STL 2180 面，7 pass / 2 fail / 4 not-run；缺 Gerber/钻孔、BOM/坐标、DRC、真实板框，`JLC-ORDER.md` 明确“不能提交打样”。
- 实跑移动平台：`wish --plan` 只出 assessment；`packageWish` 返回 `PACKAGE_DOMAIN_NOT_READY`，不创建 handoff 目录。
- 敏感信息：包内扫描 `临时本地密钥模式`、`本地临时端点模式`、Bearer、私钥等未命中；`design/eda-placement.json` 的 `sourceProject` 替换为 `[已隐去本机路径]`。
- 文档：新增 `docs/WishEDA_制造交付包_v0.1.md`、`docs/retrospective-v0.7.0.md`；README/验收表/架构/台账同步到 0.7.0。
- 测试：`npm test` **81/81 通过**（49 原有 + 9 open + 1 蜂鸣器 + 6 assess + 10 wish + 6 handoff-package）。
- 边界：没有自动生成原理图/PCB；参考产品仍用 v0.3 的真实 Gerber/BOM/坐标/IPC；没有拼板/工艺复核/实物测试；许愿域只有试装包；移动平台仍不能做实物；只输出 ASCII STL，未做 3MF/STEP。


### 2026-12-09 13:00–16:30 v0.8.0 新手引导与安装包

- 定位：不改底层 EDA 证据链，只补“新手第一次打开产品”的入口、引导、安装与交付可见性。
- 新增 `src/viewer/setup.mjs`：6 家 provider（火山方舟/豆包、阿里云百炼、智谱、DeepSeek、OpenAI、本地 OpenAI 兼容），`getKeyUrl`/Base URL/推荐模型；配置写 `viewer/.wisheda/config.json`（0600）；`publicSetup` 只回脱敏 key；`/api/setup/test` 把网络/401/404/超时翻译成中文新手提示。
- 新增 `src/viewer/guide-api.mjs`：`startGuideWish`/`answerGuideWish`/`planGuideWish`/`packageGuideWish`/`packageShowcase`/`sessionSnapshot`；ZIP/文件下载；`appendGuideEvent` 写 `viewer/work/novice-events.jsonl`；会话 ID 支持中文并拒绝 `..`。
- 修改 `src/viewer/server.mjs`：新增 `/api/setup/status|test|save|greeting`、`/api/wish/start|session|answer|plan|package|download|file`、`/api/showcase/package|download|file`、`/api/guide/event`；静态服务器拒绝 `/.wisheda`、`/work`。
- 新增 `viewer/onboarding.css` / `viewer/onboarding.js`：欢迎页、API 页、打招呼弹窗、60 秒三步导览、左侧许愿面板、设计计划、交付包、完整样板、阻断项、人工确认；字号 10–12px；侧栏可滚动。
- 修改 `viewer/index.html`：引入 onboarding.css/js、`data:` favicon。
- 新增 `installer/install.ps1`：检查 Node 20+、复制到桌面、内置依赖跳过 npm、创建 `WishEDA.lnk`；`start-wisheda.ps1` 隐藏启动 viewer 并打开浏览器；`stop-wisheda.ps1`、`启动WishEDA.cmd`、`README-安装.md`。
- 新增 `scripts/build-portable.mjs`：`WishEDA_v0.8.0_Source.zip` / `Portable.zip`；排除 `.git/.staging/.cache/node_modules/dist/reports/work/.wisheda/.github/.env/.mp4`；保留 `viewer/manufacturing/*.zip` 与 `reports/eda-placement.json`；Portable 只带 `fflate`/`manifold-3d`。
- 新增 `scripts/novice-ui-test.mjs`：Chrome CDP 真实点击/输入/截图；支持 `WISHEDA_URL`、`WISHEDA_CLEAN_ROOT`、`WISHEDA_UI_OUT`、`CDP_PORT`。
- 实测发现并修：点“生成交付包”把 click event 当 `confirmSubmit=true`；三个样板按钮同类问题；中文会话 ID 被拒；构建全局排除 `.zip` 导致 Gerber 丢失；安装 `/XF *.zip` 再次漏 Gerber；安装排除 `reports` 导致 EDA 证据缺失；API 报错 `fetch failed`；导览卡片遮挡；计划统计 0；favicon 404。
- 仓库版真实 Chrome：欢迎→API（本地 11434 未启动，中文报错）→跳过→打招呼→导览→低电压温湿度计→5 问题→计划（12 行/15 件/¥18.30；7 通过/0 失败/1 待执行）→blocked 包（7/2/4）→完整样板（`ready-for-prototype-order`，11/0/2）→人工确认（`confirmedByUser=true`、`autoSubmitted=false`）；`hardErrors=[]`，3D canvas=true，13 张截图。
- 安装版：Portable 解压→`install.ps1`→桌面 `WishEDA`；`/health` 200；完整流程 `ready-for-prototype-order`，10 通过/0 失败/2 未跑/1 警告（EDA 源快照不随便携包）；人工确认正确。
- 测试：新增 `test/onboarding.test.mjs` 3 个（SETUP-01 脱敏、SETUP-02 跳过、SETUP-03 静态拒绝），`npm test` **84/84 通过**。
- 文档：新增 `docs/onboarding-v0.8.0.md`、`docs/retrospective-v0.8.0.md`；README/验收表/架构/台账同步到 0.8.0。
- 边界：任意目标仍不能自动出 PCB/Gerber；自定义低电压目标只到设计计划 + 试装/阻断包；安装包需要 Node 20+；未对 6 家 provider 逐一做真实付费调用；未打样/未实物测试。

### 2026-12-09 17:00–19:10 v0.9.0 许愿画布

- 定位：不改后端会话/计划/交付协议；把“新手入口”改成空白画布 + 首版概念包络 + 逐题确认 + 热更新 diff。
- 新增 `viewer/wish-concept.js`：六类产品概念包络；`build()` 返回 envelope/parts/brief；`diff()` 输出 `+/-/~`；电源优先级电池→外部 DC→USB；机器人按载重/场景放大包络并加避障件。
- 修改 `viewer/index.html`：默认 `showWishBlank()`；`renderWishConcept()` blockout + 标签；`loadDemo()`/`?demo=1` 才加载 OBJ；`window.WishEDAView`；`[hidden]` 强制隐藏；`fitCamera()` 动态雾平面；大包络标签放大/抬高。
- 修改 `viewer/onboarding.js`：`applyConcept()` 统一刷新；一次一题；选项只预览；确认才写答案；上一题；全部推荐值；确认后保留几何变化；左栏进度同步。
- 修改 `src/viewer/setup.mjs`：问候文案改为空白工作台/概念包络/逐题确认。
- 修改 `scripts/novice-ui-test.mjs`：空白、一次一题、选项预览、机器人目标断言；支持 `WISHEDA_LOG_PREFIX`；18 张截图。
- 版本：`package.json`/`package-lock.json`/`WISH_VERSION` = `0.9.0`；Portable/Source 构建 v0.9.0。
- 仓库版真实 Chrome：空白 `empty=true`；第一题 `qCount=1`；`+ DC 输入`；计划 12 行/15 件/¥18.30；blocked 包 7/2/4；样板 11/0/2；人工确认正确；机器人 11 模块 / 220×180×210 mm；`hardErrors=[]`。
- 安装版：Portable 解压→`install.ps1`→桌面 `WishEDA`；`/health` 200；同一脚本 18 张截图；样板 10 通过/0 失败/2 未跑/1 警告（EDA 源快照不随便携包）。
- 实测发现并修：启动自动 `load()`；空白遮罩 CSS 覆盖 hidden；label 二次触发导致 diff 被覆盖；大包络被雾吞掉；机器人标签几像素；左栏进度不同步；USB-C/外部 5V 已知项矛盾；问候文案旧；计划完成状态仍显示“待确认”。
- 测试：`npm test` **84/84 通过**。
- 文档：新增 `docs/onboarding-v0.9.0.md`、`docs/retrospective-v0.9.0.md`；README/验收表/架构/台账/安装说明同步到 0.9.0。
- 边界：概念包络不是 CAD/STL/可制造结构；机器人只到系统评估；自定义目标缺 Gerber/坐标/DRC 仍 blocked；不自动下单；安装包仍需要 Node 20+。

### 2026-12-09 v0.11.0 专业工具优先

- 定位：WishEDA 不再自己从零实现 EDA/PCB/3D 几何；只做意图、选型、约束、交接和证据核对，真实工程交给嘉立创EDA专业版。
- 新增 `src/viewer/pro-tools.mjs`：`proStatus` / `proOpen` / `proDrc` / `proAgent` / `preflightSession`；路径白名单覆盖 viewer、`.staging`、`Documents/LCEDA-Pro/projects`。
- 修改 `src/viewer/server.mjs`：新增 `/api/tools/status|open|drc|agent`。
- 修改 `src/viewer/wish-agent.mjs`：新增 `detectProfessionalIntent`；专业意图直接返回 handoff，不再强迫模型给 `components`；没接模型也能先检查专业工具。
- 新增 `src/skills/eda.md`：嘉立创EDA 4.1.126 已验证配方（列 PCB、打开文档、等待就绪、`pcb_Drc.checkDetailed({})`）。
- 修改 `src/agent/prompts.mjs`：默认技能加入 `eda`，硬规则改为“专业工具优先、常见任务一步到位、无 DRC/读回不许说通过”。
- 修改 `viewer/onboarding.js/css`：专业工具徽章、交接卡、工程下拉框、检查/打开/Agent/真实 DRC 按钮。
- 修复：`findSessionForProject` 优先 alive；`runDrc` 不复用 closed 会话；工程发现顺序改为 viewer → `.staging` → Documents；DRC 从对话中提取 `PCB4`。
- 实测：嘉立创EDA专业版 4.1.126；真实 Chrome 输入“不要画了，直接用嘉立创EDA专业版检查 PCB4 的真实 DRC” → `llmUsed=false` → 专业工具卡 → 点击真实 DRC → `DRC：passed，0 条`；点击“让 Agent 调专业工具” → MCP 2 步完成同一 DRC。
- 测试：`npm test` **87/87 通过**（新增 `test/pro-intent.test.mjs` 3 个）。
- 文档：新增 `docs/professional-tools-v0.11.0.md`、`docs/retrospective-v0.11.0.md`；README 同步。
- 边界：3D 仍为概念预览；DRC 通过不等于可量产；工程 Agent 默认只读，写操作需 `confirm=true`；不自动下单；未打样/未实物测试。

### 2026-12-09 v0.12.0 真实板级 3D 与 Agent 接管

- 定位：不再用程序化盒子冒充元件；PCB 3D 直接取嘉立创EDA专业版 `get3DFile(obj)`，Agent 实际读元件、跑 DRC、导 3D、出问题清单。
- 新增 `src/viewer/pro-render.mjs`：`proRender` 执行 `session.list/openProject` → `pcb_PrimitiveComponent.getAll()` → `pcb_Drc.checkDetailed` → `pcb_ManufactureData.get3DFile(obj)` → 解包/统计/生成 scene；输出 `fidelity` 覆盖率与 findings。
- 修改 `src/lceda/export3d.mjs`：增加 `pcb` 参数；只复用 alive session；closed 重新打开工程。`bin/wisheda.mjs 3d --pcb` 透传。
- 修改 `src/viewer/server.mjs`：新增 `POST /api/tools/pcbs`、`POST /api/tools/render`。
- 修改 `viewer/onboarding.js/css`：新增工程 + PCB 双下拉（切换工程自动重读 PCB）、目标含 `PCB4` 自动选中、手动可改；“真实 3D / Agent 检查”按钮，展示元件数、3D 覆盖率、结构保真、DRC、顶点/面/材质与问题清单；结果自动滚动到可见位置。
- 修复：MTL `setPath('/')` 导致主 Viewer 下元件全白 → `setPath('./')`，scene/OBJ 相对路径；doctor 假阴性 → `proStatus` 同时看 `session list`。
- 实测：PCB4 15 个元件、15/15 3D 模型、DRC `passed / 0 条`、13,482 顶点 / 23,601 面 / 19 材质、包围盒 60.93×40.61×6.75 mm；`/api/tools/render` 与 UI 按钮均通过。
- 测试：`npm test` **90/90 通过**（新增 `test/pro-render.test.mjs` 3 个结构保真测试；真实链路另用截图与 JSON 证据复核）。
- 文档：新增 `docs/real-board-v0.12.0.md`、`docs/retrospective-v0.12.0.md`、`docs/assets/v0.12.0/`；README 同步。
- 边界：结构覆盖率 100%，但没有逐元件外观相似度评分；材质是 EDA MTL，不是 PBR；Agent 只读，不自动改板/下单；未打样/未实物测试。

### 2026-12-09 v0.13.0 受控试移：写副本、移动、DRC、回滚

- 定位：Agent 从只读推进到受控写。只改 `.staging` 副本，真实移动一个元件、保存、跑 DRC，再回滚并复跑 DRC；源工程不动。
- 新增 `src/viewer/pro-write.mjs`：`MIL_PER_MM`、`MAX_MOVE_MM=5`、`normalizeMove()`、`probeMove()`；副本命名 `WishEDA Agent Write <UTC时间戳>`；移动/回滚都用 `setState_X/Y → done() → save() → getAll() 读回 → DRC`；失败也回滚。
- 修改 `src/viewer/server.mjs`：新增 `POST /api/tools/write-probe`，成功 200 / 失败 422。
- 修改 `bin/wisheda.mjs`：新增 `write-probe` 命令、帮助行、`writeProbe()`。
- 修改 `viewer/onboarding.js/css`：专业工具卡新增位号/Δx/Δy 输入与“受控试移（只写副本，自动回滚）”按钮；展示坐标 before→moved→restored、三阶段 DRC、副本路径、findings。
- 实测 CLI：C1 `700,-1100` → `739.3700787401575,-1100` → 回滚 `700,-1100`；DRC `passed/0` → `failed/4`（2 Safe Spacing + 2 No Connection）→ `passed/0`；`ok:true`、`verdict:found-layout-risk`。
- 实测 UI：真实 Chrome 点击受控试移，结果与 CLI 一致；截图 `reports/v0.13.0-write-probe/03-pro-probe.png`。
- 测试：`npm test` **96/96 通过**（新增 `test/pro-write.test.mjs` 6 个参数边界测试）。
- 文档：新增 `docs/write-probe-v0.13.0.md`、`docs/retrospective-v0.13.0.md`；README 同步。
- 边界：单件、单轴 ≤5 mm、必须 `confirm=true`、必须指定 PCB；不是通用自动改板；副本/会话会累积；`moveCode` 冷启动就绪保护不完整；未打样/未实物测试。

### 2026-12-09 v0.14.0 许愿对话里的受控试移提案

- 定位：把 v0.13 的受控试移从专业工具卡接进许愿对话。用户说“把 C1 往右挪 1mm 看看会不会碰线，PCB4”，Agent 先给未执行提案，确认后才写副本。
- 新增 `src/viewer/write-intent.mjs`：`detectWriteProbeIntent` 规则解析位号/方向/mm/dx/dy；排除 `PCB4`、`ESP32` 等非位号；`buildWriteProbeResponse` 返回 `writeProposal`，不调模型，过滤 `WishEDA Agent Write *` 旧副本，优先 `product/产品` 工程。
- 修改 `src/viewer/wish-agent.mjs`：写意图优先于专业工具意图；没接模型也能生成提案；返回 `writeProposal` 而不是 `handoff`。
- 修改 `viewer/onboarding.js/css`：新增“受控试移提案”卡，状态“未执行”；位号/Δx/Δy 可编辑，工程/PCB 下拉；确认后才调 `/api/tools/write-probe`；确认后隐藏表单与按钮，结果卡显示摘要/DRC/坐标/源工程未动，副本与问题收进 `<details>`。
- 修改 `src/viewer/pro-write.mjs`：`moveCode` 增加 `dmt_Project.waitForReady()` + 40 次 PCB 轮询；按 `base.pcb.name` 定位板；`probeMove` 增加基线 DRC 门禁，基线非 `passed` 直接 `blocked`，不移动。
- 新增 `scripts/write-proposal-ui-test.mjs`：真实 Chrome 发送一句话 → 断言“未执行” → 点击确认 → 等待 DRC 结果 → 校验源工程 SHA256 前后一致。
- 实测：默认工程 `WishEDA Product 20261208`、PCB4、C1/1mm；提案 `llmUsed:false`；确认后 DRC `passed/0 → failed/4 → passed/0`；坐标 `700,-1100 → 739.4,-1100 → 700,-1100`；源 `.eprj3` SHA256 `f2f5ea5f…` 前后一致。
- 修复：方向正则 `/上/` 误匹配“跑一下 DRC” → 改 `/往上|向上|上移|朝上/`；默认工程选到 `WishEDA Agent Write` 旧副本 → 加过滤与 product 优先；结果卡被窄侧栏裁掉 → 确认后收起表单/按钮 + details。
- 测试：`npm test` **106/106 通过**（新增 `test/write-intent.test.mjs` 10 个）。
- 文档：新增 `docs/write-proposal-v0.14.0.md`、`docs/retrospective-v0.14.0.md`、`docs/assets/v0.14.0/`；README 同步。
- 边界：单件、≤5 mm、只写副本；不是通用自动改板；基线门禁未做负路径 UI 实测；副本/会话仍累积；未打样/未实物测试。

### 2026-12-09 v0.15.0 专业工具卡上下文进入许愿对话

- 定位：v0.14 的试移提案仍靠正则猜工程；v0.15 把用户在专业工具卡里选中的工程/PCB 带入下一句自然语言。
- 修改 `viewer/onboarding.js`：`state` 新增 `proProjectFile` / `proPcb`；工程、PCB 下拉变化时写入；`sendAgentMessage` 的 `/api/wish/chat` 请求增加 `context`。
- 修改 `src/viewer/wish-agent.mjs`：`chatWish(..., { context })` 透传给写意图。
- 修改 `src/viewer/write-intent.mjs`：新增 `normPath()`；`chooseProject` 按“上下文精确匹配 → 话里点名 → product/产品 → 第一个”；`readPcb` 按“话里点名 → 上下文”；提案增加 `contextUsed`。
- 修复加载竞态：`loadPcbs()` 原来用 `pcbLoading` 布尔锁，用户切工程时第二次加载被丢弃，第一次默认工程响应把 state 写回 Product；改为 `pcbLoadSeq` 请求序号，只有最后一次响应写 DOM/state。提案卡同样处理。
- 修复工程下拉被副本挤占：`discoverProjects()` 跳过 `^WishEDA (Agent Write|Write Test)\b`；复跑时 12 个下拉从 9 个 Agent 副本 + 3 个真实工程，变为 Context / Product / Smoke 三个真实工程。
- UI：提案卡显示“沿用专业工具卡：工程 + PCB”，让用户在确认前看到上下文来源。
- 新增 `scripts/context-ui-test.mjs`：非默认工程 + PCB1 只出提案，断言沿用后取消；`scripts/context-write-ui-test.mjs`：非默认工程 + PCB4 真正确认执行，校验 DRC 与源工程 SHA256。
- 实测：`WishEDA Context 20261209` / PCB4 / C1，C1 `700 → 739.4 → 700 mil`，DRC `passed/0 → failed/4 → passed/0`，源工程 SHA256 `f2f5ea5f…` 前后一致；上下文标记“工程 + PCB”。
- 测试：`npm test` **109/109 通过**（新增 `WRITEINT-11/12`、`PRO-04`）。
- 文档：新增 `docs/write-context-v0.15.0.md`、`docs/retrospective-v0.15.0.md`、`docs/assets/v0.15.0/`；README 同步。
- 边界：上下文仅页面会话级；单件、≤5 mm、只写副本；基线负路径仍未实测；副本/会话仍累积；未打样/未实物测试。

### 2026-12-11 v0.16.0 反思账本与工具策略

- 定位：把“预测—观察—误差—策略更新”落进 Agent 循环，不再只讨论 AGI 公式。
- 新增 `src/agent/reflection.mjs`：`ReflectionLedger` JSONL、`ToolPolicy` Laplace/UCB、`summarizeReflection` 的 Brier skill/反思率/已验证调用每秒/拒绝计数/校准桶。
- 修改 `src/agent/loop.mjs`：调用前取 `predictedP`，调用后写 `observed/costMs/brier`；成功、失败、拒绝、未知工具都入账，只有执行调用更新策略。
- 修改 `src/agent/prompts.mjs`：系统提示注入同一工程最多 8 行工具先验。
- 修改 `src/viewer/pro-tools.mjs`、`bin/wisheda.mjs`：工程 Agent 与 `ask` 自动建 `.wisheda/reflection/*.jsonl` + `.wisheda/tool-policy.json`；新增 `wisheda reflection` 子命令。
- 修改 `viewer/onboarding.js`：工程 Agent 结果末尾显示反思摘要。
- 修复：`observed` 数值 1/0 被布尔过滤导致 samples=0；`readReflection` 误读目录里的 trace.jsonl；所有 invoke 塌成同一动作 → 从 `input.code` 取最后一个 `eda.*` 方法。
- 实测：真实嘉立创EDA 4.1.126 / headless 会话 / `WishEDA Smoke 20261208` PCB4，`pcb_Drc.checkDetailed` 返回 `passed/0`，耗时 5322ms；账本 1 条；源工程 SHA256 `f2f5ea5f…` 前后一致。
- 模拟样例：5 次调用，反思率 1，`brierSkill=-0.667`（策略从 0.5 起步、样本小，保留负值不粉饰）。
- 测试：`npm test` **113/113 通过**（新增 TC-06d、REFL-01/02/03）。
- 文档：新增 `docs/reflection-v0.16.0.md`、`docs/retrospective-v0.16.0.md`；README、START-HERE、devlog 同步。
- 边界：真实 EDA 只跑 1 次只读 DRC；无模型 API，未跑真实 LLM 自主循环；write-probe 尚未入账；UCB 尚未用于提示重排；未打样/未实物测试。

### 2026-12-11 v0.17.0 写操作反思：受控试移进账本

- 定位：v0.16 只覆盖单次工具调用；v0.17 把受控试移 `write-probe` 作为高层动作 `write-probe:<PCB>:move` 接进同一套预测—观察—误差—策略更新闭环。
- 新增 `src/agent/write-reflection.mjs`：`writeProbeAction(pcb)`、`recordWriteProbeReflection()`；动作按工程 + PCB 分桶；`observed=1` 表示“试移安全执行并回滚”，布局风险单独记 `designRisk` / `drcMoved`；基线阻塞、写门禁拒绝只入账不计成功率。
- 修改 `src/agent/reflection.mjs`：新增 `projectScopedKey()`；摘要新增 `blocked` 计数。
- 修改 `src/viewer/pro-write.mjs`：新增 `probeMoveWithReflection()`，试移前后对源 `.eprj3` 做 SHA256；源工程变化强制 `ok=false`、`observed=0`，按失败入账。
- 修改 `src/viewer/server.mjs`、`bin/wisheda.mjs`：`/api/tools/write-probe` 与 `wisheda write-probe` 统一走新 wrapper；返回 `reflection`、`reflectionLedger`、`predictedP`、`sourceUnchanged`。
- 修改 `viewer/onboarding.js`：试移结果卡显示反思样本/Brier/反思率、账本路径和源工程 SHA256 前 12 位。
- 新增 `test/write-reflection.test.mjs`：`WREFL-01..04` 覆盖试移成功但 DRC 风险、基线阻塞、源工程 SHA 变化、按 PCB 分桶。
- 真实实测：嘉立创EDA专业版 4.1.126 / headless / `WishEDA Smoke 20261208` PCB4 / C1 右移 1mm。三次均 `DRC passed/0 → failed/4（2 Safe Spacing + 2 No Connection）→ passed/0`，源工程 SHA256 `f2f5ea5f…` 前后一致；`predictedP` 连续 `0.5 → 0.6667 → 0.75`，耗时 `46520 / 39886 / 37020 ms`，汇总 `3/3，平均 41142ms，Brier=0.1412`。第三次走 Viewer API，证明 UI/CLI 同一账本链路。
- 测试：`npm test` **117/117 通过**。
- 文档：新增 `docs/write-reflection-v0.17.0.md`、`docs/retrospective-v0.17.0.md`、`docs/assets/v0.17.0/`（两次 CLI + 一次 Viewer API 原始账本与策略快照）；README、START-HERE、安装说明同步。
- 边界：只实测单件、单轴 1mm；真实回滚失败/基线阻塞路径仍只有单测；未跑真实 LLM 自主触发；未打样/未实物测试；不宣称通用自动改板或量产。
