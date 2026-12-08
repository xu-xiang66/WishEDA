# WishEDA 3D 协同建模方案 v0.1

> 版本注记（2026-12-08 后续）：本文是 V0–V1.2 的设计/实装快照；文中“真实 DRC 仍是 failed”指烟测工程当时状态。后续 V0.2 已在 staging 产品板 `PCB4` 完成 15 个实封装落位，DRC `passed`；V0.3 又完成 11 条网络 / 140 段铜箔 / 16 过孔 / 带网络 DRC 0，并导出 Gerber/BOM/坐标/IPC。最新边界见 `docs/WishEDA_原理图连网与PCB布线_v0.1.md`。

> 状态：**V0 已实现；V1.1 增量许愿已跑通，V1.2 选型/包络/试制包已跑通（规则解析 + Manifold 内核 + 参数状态/历史栈）**。本文仍保留“设计意图”和“实装记录”两部分，不把没做的写成已做。
> 适用：WishEDA v0.2 方向探索；当前 v0.3.0 已把 3D 纳入演示，不改变“未打样、未实物测试”的量产门禁。

## 1. 先定名：这叫什么

你说的“和 Agent 一句一句聊，3D 界面一步步长出立体，还能透视看内部”，更准确的叫法不是“协同建模”，而是：

| 叫法 | 是否准确 | 说明 |
|---|---|---|
| **对话式参数化建模**（Conversational Parametric CAD） | 最准确 | 语言 → 特征操作 → 参数化模型；每一步可编辑、可回退 |
| **Text-to-CAD / ChatCAD** | 准确，偏产品名 | 文本生成 CAD；重点在“生成的是可编辑特征”，不是网格 |
| **人机协同建模** | 可以 | 一个人 + 一个 Agent 共同改同一个模型；不是多人协同 |
| **协同建模**（Collaborative CAD / MUCAD） | 不准确 | 学术上指多个用户同时编辑同一 CAD 文件；你这里只有一个人和 Agent |
| **3D 剖视图 / Section View** | 准确 | 用剖切平面看内部结构；Altium 的 PCB 3D 就叫 Section View |
| **X-Ray / 透视视图** | 准确，偏可视化 | 半透明看内部，不切开模型 |
| **爆炸视图 / Exploded View** | 准确 | 零件沿装配方向拉开，看层级关系 |

所以对外可以说：**WishEDA 的“许愿式建模”= 对话式参数化建模 + 3D 剖视/透视查看**。  
“协同建模”可以作为宣传语，但技术上要写“人机协同”，避免和多人实时协同 CAD 混淆。

## 2. 能不能自洽？能，但前提是“语言不直接生成网格”

不自洽的做法：

```text
用户一句话 → LLM 直接吐一个 mesh/STL → 看着像，但尺寸、特征、装配关系全丢了
```

这种只能叫“生成一个形状”，不能叫“建模”。改一个孔位就牵一发动全身，无法回退，也无法验证。

自洽的做法：

```text
用户口语
  → 意图解析（要改什么、改成多少、单位是什么）
  → FeaturePlan（类型化操作：拉伸/切除/抽壳/倒角/移动/剖切）
  → 几何内核执行（OCCT / Manifold / 嘉立创EDA API）
  → 几何校验（尺寸、体积、水密、间隙、单位）
  → 3D 视图更新
  → 读回模型状态，给用户 before/after 证据
```

关键原则：

1. **LLM 只做规划和参数提取，不直接当几何内核。**
2. 每次修改都落到 **特征树**，保留历史和参数，能改能撤。
3. 每次修改都有 **before/after + 校验结果**；没有读回就不说“已修改”。
4. 模糊指令先追问，不猜。例如“把外壳做薄一点”要问“薄到几毫米”。
5. 3D 视图和模型状态共用同一份数据，不能“渲染一套、模型另一套”。

这套思路和 Zoo 的 Zookeeper、VibeCAD、CAD-Factory 的“规划→执行→校验→渲染→编辑”循环一致，不是我们拍脑袋。

## 3. 架构

```text
┌──────────────────────────────────────────────┐
│ 对话层（WishEDA Agent）                       │
│  - 口语意图解析                               │
│  - 追问缺失尺寸/单位                          │
│  - 生成 FeaturePlan JSON                      │
└──────────────────┬───────────────────────────┘
                   │ FeaturePlan
┌──────────────────▼───────────────────────────┐
│ 特征执行层（确定性）                          │
│  - 参数校验（单位、范围、约束）               │
│  - 调用几何内核：OCCT / build123d / Manifold  │
│  - 或调用嘉立创EDA API（PCB 场景）            │
└──────────────────┬───────────────────────────┘
                   │ model state + feature tree
┌──────────────────▼───────────────────────────┐
│ 校验层                                        │
│  - 尺寸/体积/包围盒                            │
│  - 水密/法向/自交                              │
│  - 间隙/干涉/壁厚                              │
│  - 与上一次版本的 diff                         │
└──────────────────┬───────────────────────────┘
                   │ validated state
┌──────────────────▼───────────────────────────┐
│ 3D 视图层（Three.js）                         │
│  - 轨道旋转/缩放/平移                          │
│  - 半透明 X-Ray                               │
│  - 剖切平面 Section View                      │
│  - 爆炸视图                                   │
│  - 特征树/参数面板                             │
└──────────────────────────────────────────────┘
```

### 3.1 FeaturePlan 示例

```json
{
  "version": 1,
  "unit": "mm",
  "base": { "type": "box", "length": 100, "width": 60, "height": 20 },
  "features": [
    { "id": "f1", "op": "shell", "thickness": 2, "openFaces": ["top"] },
    { "id": "f2", "op": "hole", "diameter": 20, "through": true, "at": [50, 30, 0] },
    { "id": "f3", "op": "fillet", "radius": 3, "edges": "vertical" }
  ],
  "view": { "mode": "section", "plane": "y", "offset": 30, "xray": 0.35 }
}
```

Agent 每次只输出“变更补丁”，不是整段代码：

```json
{ "op": "update", "target": "base.height", "value": 30, "reason": "用户说加高到 30" }
```

### 3.2 几何内核选型

| 方案 | 优点 | 缺点 | 适用 |
|---|---|---|---|
| **OCCT + build123d** | 真正的 B-rep、STEP、工程精度、特征运算完整 | Python 依赖重、部署体积大 | 机械件、外壳、要交付 STEP |
| **Manifold / three-bvh-csg** | WASM/JS、轻、浏览器可跑、适合 MVP | 偏网格布尔，不是完整 B-rep | 快速原型、展示、3D 打印预览 |
| **嘉立创EDA 3D 预览** | 与 PCB 真实数据一致 | 目前主要是预览/截图，不是任意建模内核 | PCB 板级 3D 查看 |

对 WishEDA 的建议：

- **PCB 板级 3D**：先用 Three.js 做“只读 3D 板视图”，数据来自板框、层叠、器件封装/模型；剖切看内层，透明看器件下方。
- **机械外壳/结构件**：v0.2 再引入 build123d 或 Manifold；不要一上来做完整 CAD。
- **不要让 LLM 输出 STEP 二进制或网格**；只让它输出 FeaturePlan。

## 4. 3D 视图要有什么

最小可用视图：

1. 轨道旋转、缩放、平移。
2. 半透明滑杆：0 = 实体，1 = 全透明；保留轮廓线，避免“透明到看不见”。
3. 剖切：X/Y/Z 三个平面，可拖动偏移；显示剖面（cap）或只裁剪。
4. 爆炸：按 Z 或装配方向拉开，滑杆控制距离。
5. 特征树：每个特征可选中、临时隐藏、改参数。
6. 选中联动：点 3D 里的孔/板/器件，Agent 能解释“这是哪个特征、什么尺寸”。
7. 证据条：显示当前模型版本、单位、体积、包围盒、最后一次校验结果。

“透视看内部”要分两种：

- **X-Ray**：模型半透明，内部器件仍可见；适合看器件是否干涉。
- **Section View**：真的切开，看到板层/腔体/孔道；适合看内部结构。

不要只做一个“透明度 0.5”就宣称“能看内部”，那只是透视，不是剖切。

## 5. 和 WishEDA 现有能力的衔接

当前 v0.1.0 已有：

- `.eprj3` 只读解析（工程/原理图/PCB 文档、器件、位号）；板框/层叠需要 EDA API，文本文件本身没有。
- 真实 DRC / ECO 读回 / 交付核对。
- 证据链：文件、工具返回、before/after、报告。

3D 方向分三期，避免 scope 爆炸：

### V0：只读 3D 板视图（最优先）

- 输入：真实 `.eprj3` 工程元数据 + 嘉立创EDA API 读取板框/层叠/器件。不能只靠 `.epcb2` 文本：当前真实 `PCB1.epcb2` 只有 `DOCHEAD`/`META`，没有板框几何。
- 输出：`viewer/scene.json` + 本地 3D 页面。
- 内容：板框、层叠、器件包围盒/简化模型、位号。
- 交互：旋转、缩放、X-Ray、Z 向剖切。
- 验收：能指出 C1 在板上的位置；剖切后能看到内层；不修改工程。

### V1：对话式外壳特征（原型）

- 输入：“做一个 100×60×20 的外壳，壁厚 2，顶部开一个直径 20 的孔”。
- 输出：FeaturePlan → Manifold/build123d → 3D 视图 + 参数面板。
- 验收：改高度到 30，孔和壁厚保持；读回体积/包围盒；无效参数报错。
- 这一期只做盒子/抽壳/孔/倒角，不做自由曲面。

### V2：板壳协同

- 目标：外壳根据 PCB 板框和器件高度自动让位；改板/改壳后检查干涉。
- 验收：器件最高点、板边距、螺柱位置、间隙；生成干涉清单。
- 这一期才真正叫“板壳协同”，不是“多人协同”。

## 6. 验收用例（先写，后实现）

| 编号 | 输入 | 期望 |
|---|---|---|
| 3D-01 | “做一个 100×60×20 的盒子” | 生成 box，单位 mm，包围盒 100/60/20 |
| 3D-02 | “壁厚 2，上面开口” | 抽壳，壁厚 2，顶面开口；体积减少且水密 |
| 3D-03 | “顶部加一个直径 20 的通孔” | 孔贯穿；读回孔半径 10；模型仍水密 |
| 3D-04 | “加高到 30” | 只改高度，孔位置/壁厚不变；before/after 有记录 |
| 3D-05 | “做薄一点” | 追问“薄到几毫米”，不擅自改 |
| 3D-06 | “剖开看内部” | 剖切平面生效；可拖动；不修改模型 |
| 3D-07 | “外壳透明” | 透明度变化；轮廓保留；不是剖切 |
| 3D-08 | “把孔移到板边 5mm” | 位置更新；边距校验；不越界 |

## 7. 风险与不做的事

风险：

- **几何内核重**：OCCT/build123d 部署体积大；先 Manifold 做原型，工程交付再上 OCCT。
- **LLM 参数幻觉**：必须用 schema 校验 + 追问；数值越界直接拒绝。
- **单位混乱**：所有 FeaturePlan 强制 `unit: "mm"`；导入 STEP 时显式换算。
- **3D 性能**：器件模型太多时用 LOD/包围盒；不要一上来加载全部高模。
- **“看起来对”不等于“几何对”**：必须做水密、体积、间隙校验；不能只靠截图。

不做：

- 不做多人实时协同编辑（MUCAD）。
- 不做自由曲面/有机形状生成。
- 不让 LLM 直接生成最终网格并宣称“可制造”。
- 不在 v0.1.0 竞赛版本里塞 3D 功能，避免影响现有 DRC/ECO/交付验收。

## 8. 实装记录（2026-12-08）

### 8.1 V0：真实 EDA 3D 导出 + Three.js 只读查看

已完成：

- `src/lceda/export3d.mjs`：等待工程树 → 打开 PCB → `pcb_ManufactureData.get3DFile('wisheda-board','obj',['Component Model','Via','Silkscreen','Wire In Signal Layer'],'Outfit',true)` → `sys_FileSystem.saveFileToFileSystem` 落 ZIP。
- `src/viewer/obj.mjs`：ZIP 解包、OBJ 统计（顶点/面/材质面数/包围盒）、`scene.json`、SHA256 证据。
- `src/viewer/server.mjs`：本地静态查看器，`/health`、MIME、404、越界拒绝。
- `viewer/index.html`：Three.js 场景、X-Ray、X/Y/Z 剖视、爆炸、复位/自动旋转/适应窗口/俯视、许愿式视图指令、证据面板。
- `bin/wisheda.mjs`：`3d` 与 `viewer` 命令；`3d --from-zip` 支持补项目名/PCB 名/铜层数与证据哈希。

真实证据（不是合成 fixture）：

- 工程：`WishEDA Smoke 20261208`，PCB1，铜层 2。
- 导出 ZIP：`viewer/board.zip`，30,864 B；OBJ：`viewer/wisheda-board.obj`，90,589 B；MTL 425 B。
- OBJ 统计：421 顶点 / 727 面 / 773 法线 / 5 个材质组；包围盒 60.9347 × 40.6147 × 2.2 mm。
- `scene.json` 已带 `source.project`、`source.pcb.name`、`copperLayers`、ZIP/OBJ/MTL SHA256 与字节数。
- 页面实测：`loading:none`、`canvas:true`、`bootError:""`、2 个模型 / 6 个网格加载成功。
- 截图：`viewer/screenshot-assembly.png`（板+外壳实体）、`viewer/screenshot-assembly-xray.png`（X-Ray 55% + 剖视 Y 12% + 爆炸 55%）。
- 汇总证据：`reports/3d-evidence.json`（ZIP/OBJ 哈希、页面状态、外壳体积/三角形、增量历史、测试 29/29）。

必须记住的限制：

- `wisheda 3d <真实工程>` 直接重跑仍可能得到空 OBJ：真实 `PCB1.epcb2` 里没有板框/器件，当前有效 ZIP 来自临时 EDA 会话“画板框 + 放 C1 → 导出 → 不 save”。
- `pcb_Document.save()` 已证实会把当前激活文档保存错；V0 没有再做任何 `save()`。后续写回必须先激活 PCB 标签页、确认文档类型、保存后读 `.epcb2` 并核验 size/mtime/docType。
- 真实 DRC 仍是 `failed`（`Import Changes / Netlist Error`），3D 查看通过不代表 DRC 通过。

### 8.2 V1.1：一句一句许愿（增量解析 + 状态回退）

已跑通的链路：

```text
“壁厚2mm、留1mm间隙、4个M3支撑柱、5个3mm散热孔、开个USB口”
  → src/cad/plan.mjs parseWish() 生成 FeaturePlan
  → src/cad/kernel.mjs buildEnclosure() 用 Manifold WASM 执行抽壳/圆柱/布尔
  → meshToObj() 输出 OBJ + MTL
  → model-plan.json 记录参数、体积、包围盒、三角形、OBJ SHA256
  → viewer 读取 scene.models，板 + 外壳同屏
```

同一条路径也开在查看器里：3D 页面输入一句建模话 → `POST /api/model` → `applyWish()` → 写盘 → 页面**原地重载场景**（不整页刷新，对话记录不丢）。UI 里不是 LLM 在画 mesh，仍是规则解析 + 确定性内核。

V1.1 的关键变化不是“能生成”，而是“能接着上一句改”：

```text
第一句：做个壁厚2mm的外壳，留1mm间隙，高20mm，4个M3支撑柱，5个3mm散热孔，开个USB口
第二句：壁厚改成2.5          → 只改 wall；height/standoff/vents/port 全部保留
第三句：加高到24             → 只改 height；wall 2.5、5 个散热孔、USB 口保留
第四句：多加2个散热孔        → vents.count 5 → 7；其他保留
第五句：撤销                 → 回到第四句之前，散热孔回到 5；不是回默认值
```

状态与证据：

- `viewer/model-state.json`：当前 `params`、`history`（每步 `paramsBefore/paramsAfter`、`statsBefore/statsAfter`、OBJ SHA256/字节数）、`events`、`revision`。
- `viewer/model-plan.json`：当前 FeaturePlan、体积/包围盒、OBJ 哈希、最近历史摘要。
- `scene.json` 的 `modelPlan` / `modelState`：页面证据面板显示第几步、当前摘要、最近许愿。
- 每次建模都先在内核里读回三角形/体积，再写 OBJ/state；失败不覆盖上一版。
- 支持 `撤销 / 重新开始 / 就这样`；`重新开始` 回默认参数，`就这样` 只标记定稿，不改几何。
- 只认“这句话明确提到的参数”；没说到的保留。例如只说“加高到24”，不会把壁厚/孔数重置。

实测（真实板级包围盒 60.9347 × 40.6147 × 2.2 mm）：

- 第一句外壳 66.93 × 46.61 × 18 mm；体积 13,189.99 mm³；2,180 三角形；1,082 顶点；genus 5。
- 第二句“壁厚改成2.5”后 67.93 × 47.61 × 18 mm；体积 15,220.33 mm³；其他参数不变。
- 第三句“加高到24”后 67.93 × 47.61 × 24 mm；体积 18,536.81 mm³；壁厚仍 2.5。
- 第四句“多加2个散热孔”后 7 个孔；第五句“撤销”回到 5 个孔、体积 18,536.81 mm³。
- 页面实测：`before=第2步 rev4` → `after=第3步 rev5`，`canvas:true`、`loading:none`、`boot:""`；日志保留上一句，证明不是整页刷新。
- 截图：`viewer/screenshot-incremental.png`。

当前只支持：

- 盒子类外壳、顶部开口抽壳、4 个（可配 0–12）支撑柱、前/后/侧面一排圆孔、前/后矩形接口口。
- 增量语法：`壁厚改成/加厚`、`间隙`、`底板厚`、`高/高度/加高到/加高N`、`N个支撑柱/多加/少N个`、`N个散热孔/多加/少N个/孔径`、`开/去掉USB口`、`撤销/重新开始/就这样`。
- 规则解析器只认常见中文数量/尺寸表达；不认“做薄一点”“看起来更工业风”这类模糊话，会提示需要具体毫米数，不会假装理解。
- 没有圆角/倒角、卡扣、螺纹、自由曲面、STEP 输出；这些在文档里明确标为未实现。
- 没有接 LLM；`FeaturePlan` 是将来 LLM 的唯一输出格式，LLM 不允许直接吐 mesh。
- “特征树”目前是**参数状态 + 历史栈**，不是带每根边/每个面 ID 的完整 B-rep 特征树；能按步骤回退，不能单独选中某个孔改坐标。

### 8.3 验收状态

| 编号 | 状态 | 证据 |
|---|---|---|
| 3D-01 真实 EDA 3D 导出 | 通过（临时会话） | `viewer/board.zip`、`scene.json` 哈希 |
| 3D-02 Three.js 只读查看 | 通过 | `canvas:true`、`loading:none`、双模型截图 |
| 3D-03 X-Ray / 剖视 / 爆炸 | 通过 | `screenshot-assembly-xray.png` |
| 3D-04 许愿式外壳 FeaturePlan | 通过（规则版） | `model-plan.json` |
| 3D-05 Manifold 抽壳/支撑柱/孔 | 通过 | 体积/包围盒/三角形读回，当时 `npm test` 34/34；当前全量 42/42 |
| 3D-06 板壳同屏/透视看内部 + 页面建模接口 | 通过（V1.1 原型） | 2 模型 / 6 网格；`POST /api/model`；原地更新 |
| 3D-07 模糊话追问 | 部分实现 | “薄一点”会提示给毫米数；没有多轮澄清状态机 |
| 3D-08 改参数后保留孔/壁厚 | 通过 | CAD-07/08：第二句只改壁厚，其他参数保留；撤销回到上一版 |
| 3D-09 一句一句增量许愿 | 通过 | `model-state.json` 历史栈；CLI/页面实测 3 步 + 撤销；`screenshot-incremental.png` |
| 3D-10 器件包络进入同一场景 | 通过（V1.2） | 12 个半透明盒；`scene.product.components=12`；`screenshot-bom.png` |

### 8.4 V1.2：从外壳继续长到“可装配的产品”

外壳不是终点。V1.2 在同一个 Three.js assembly 里加入器件包络：

- 坐标：`position` 是 PCB 原始坐标；x/y 为板中心 + 偏移，z = 板顶 + 器件高/2。
- 尺寸：`size=[宽,深,高]`，单位 mm；盒子是**装配包络**，不是真实封装 3D。
- 颜色：电源橙、主控蓝、传感绿、输出黄、输入紫、阻容灰。
- 交互：包络跟随板/壳居中、X-Ray、剖视、爆炸；页面左侧 BOM 勾选后原地重载，不丢日志。
- 校验：14 项里包含 3D 高度/净空（CHK-08）和板内包络/干涉（CHK-09）；包络越界或重叠会阻断产线包。
- 边界：包络用于装配预检；真实焊盘/丝印/STEP 仍以 EDA 工程为准，尚未逐颗写入 `.eprj3`。

详见 `docs/WishEDA_产品化选型与试制包_v0.1.md`。

## 9. 结论

- 你描述的体验，准确叫 **对话式参数化建模 + 3D 剖视/透视**；“协同建模”只对“人机协同”这一层成立，不是多人协同。
- 能自洽，但前提是 **FeaturePlan + 几何内核 + 校验 + 读回**，不是 LLM 直接吐模型。
- 对 WishEDA，先做 **只读 3D 板视图**，再做 **盒子/外壳特征**，最后做 **板壳干涉**；不要跳过证据链。
- 当前状态：**V0 已实现，V1.1 增量许愿已跑通，V1.2 选型/包络/试制包已跑通**。V0 的真实导出仍依赖临时会话准备板框/器件；V1.1 仍是规则解析，不是 LLM；已有参数状态/历史栈/撤销，但还不是完整 B-rep 特征树。下一步是“补丁 schema 更细 + 孔位/面选择 + 板壳干涉”，不是继续堆 UI。

## 10. 参考

- Zoo Zookeeper：conversational CAD agent，Plan → Act → Observe → Update，执行 KCL 并做几何校验。https://docs.zoo.dev/research/zookeeper
- VibeCAD：自然语言 → 参数化特征树，可编辑 history tree。https://vibecad.studio/
- Text2CAD：文本 → 参数化 CAD 构造序列。https://arxiv.org/pdf/2409.17106
- CAD-Factory：manager–programmer–reviewer 多角色、结构化 CAD 程序合成。https://dl.acm.org/doi/10.1145/3799902.3811067
- build123d：基于 Open Cascade 的 Python 参数化 B-rep 建模。https://build123d.readthedocs.io/en/stable/
- Open CASCADE：B-rep、布尔、可视化、STEP/IGES。https://dev.opencascade.org
- Three.js clipping planes：剖切/裁剪实现。https://threejs.org/examples/?q=clipping
- three-bvh-csg：Three.js 布尔运算。https://www.npmjs.com/package/three-bvh-csg
- Altium 3D 剖视图：PCB Section View，可检查盲孔/埋孔和器件下方。https://www.altium.com/cn/documentation/altium-designer/pcb/3d-view
- SOLIDWORKS：collaborative design 是多人/多团队共同完成设计。https://www.solidworks.com/solution/what-is-collaborative-design

