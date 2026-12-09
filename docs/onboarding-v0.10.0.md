# WishEDA v0.10.0：逐句对话建模与视觉仿真

日期：2026-12-09
定位：**对话式视觉仿真**，不是 CAD/B-rep，不是 Gerber/STL 生成器，也不自动下单。

## 1. 这一版解决什么

v0.9.x 的许愿画布能逐题确认，但中央的“概念包络”仍由本地确定性引擎生成，模型只负责欢迎语。用户提出：

- 不要一上来就落地整机，中央初始必须是空白。
- 每一句“想做什么/改什么”都要真实调用已接入的模型。
- 元件外观要接近实物，不是低模方块；还要看得见 PCB 排版和走线。

v0.10.0 把主路径改成：

```text
空白工作台
  → 用户说第一句目标
  → POST /api/wish/chat（真实调用 OpenAI 兼容模型）
  → 返回 JSON 场景（元件/包络/问题/变化）
  → 服务端补 PCB 排版
  → 3D 场景 + 右上角 PCB 面板热更新
  → 用户继续说下一句
```

## 2. 关键实现

### 2.1 真实模型调用

- 新增 `src/viewer/wish-agent.mjs`：读取本机 `viewer/.wisheda/config.json`，调用 OpenAI 兼容 `/chat/completions`。
- 系统提示只允许输出 JSON；字段为 `reply/heard/goal/title/product/envelope/components/questions/changes`。
- 不放 `pcb` 字段：模型只负责元件与位置，服务端 `inferPcb()` 按元件坐标自动生成板尺寸、footprint 和正交走线；模型若坚持返回 `pcb` 也会被归一化。
- 关键参数：
  - `maxTokens: 1500`
  - `chat_template_kwargs: { enable_thinking: false }`（关闭推理，避免 JSON 被 reasoning 吃光）
  - `response_format: { type: 'json_object' }`（避免英文引号破坏 JSON）
  - `timeoutMs: 180000`
- `normalizeAgentSpec()` 限制元件数量、尺寸、坐标、颜色；`parseAgentJson()` 去 Markdown 代码栏并截取 JSON 对象。

### 2.2 前端对话

`viewer/onboarding.js` 默认渲染：

- `#nvChatLog` 对话记录
- `#nvChatInput` 输入框、`#nvChatSend` 发送
- `#nvStructured` 切回问答选件
- 三个示例 chip 只填入输入框，不自动发送
- 发送中显示“模型正在画… Ns”，避免用户以为卡死
- 回复下方徽标：`模型已调用 · xx.xs · N 个元件 · PCB 已排版`
- 变化列表清洗重复前缀（`+ +` → `+`）

### 2.3 程序化高保真元件

新增 `viewer/wish-visual.js`，用 Three.js 程序化几何画出：

- `pcb`：绿色阻焊、板边安装孔、铜色走线、焊盘/过孔、白色丝印、低矮 footprint
- `mcu`：黑色 PCB、金属屏蔽罩、屏蔽罩孔、折线 PCB 天线、USB-C、排针、丝印
- `sensor`：白色封装、深色感应窗、透气孔、丝印、金色引脚
- `display`：深色边框、发光屏幕纹理、玻璃反光层
- `usb`：金属壳、深色插槽、金色触点
- `battery`：软包、蓝色外皮、标签、红黑导线
- `wheel/motor/fan`：轮胎/轮毂/辐条、电机轴/齿轮、扇叶/护网/轮毂
- `shell`：内壁半透明 + 边线，默认不遮挡内部
- `driver/connector/led/button/lidar/speaker/camera/...`：基础几何

> 重要修复：`addMesh()` 曾直接引用未定义的全局 `THREE`，导致所有高保真零件构建抛错并回退成方块。v0.10.0 改为由 `buildPart()` 注入 `THREE_LIB`，这是本轮视觉从“低模方块”变成“可辨认模块”的关键修复。

### 2.4 PCB 排版面板

- 舞台右上角新增 `#wishPcb`，内含 `#wishPcbCanvas`（360×240）。
- 2D 绘制：绿色板、丝印边框、元件 footprint、位号、铜色走线、焊盘/过孔、标题。
- 元信息：`N 层 · W×D mm`。
- 明确标注：`走线/焊盘为视觉仿真，不是 Gerber；尺寸以设计计划为准。`

### 2.5 视觉与交互修正

- 外壳默认透明度从 0.16 降到 0.12，并只渲染内壁（`BackSide`）+ 边线，避免遮住内部。
- 元件标签按包络尺寸缩放：小产品不再用 26 mm 悬浮高度和 23 mm 大字。
- 对话阶段显示 `第 1/5 步 · 对话建模`，不再误显示“说目标”。
- PCB 面板去掉 `backdrop-filter`，避免 Chrome 下画布发虚。
- PCB 基色只接受常见阻焊色；模型把“铜色走线”误写成板色时，不会把整块板变成铜色。

## 3. 真实运行记录

### 3.1 单元测试

```text
npm test
84 tests / 84 pass / 0 fail
```

日志：`reports/v0.10.0-test.txt`

### 3.2 温湿度计：3 条连续对话

真实 Chrome headless + CDP，1440×1000，模型为本机 OpenAI 兼容服务。

| 轮次 | 用户话 | 模型耗时 | 结果 |
|---|---|---|---|
| 1 | 空白开始做阳台温湿度计 | 10.0s | 6 元件，PCB 58×38，透明内壁外壳 |
| 2 | 屏幕放外壳正面，SHT30 右上，USB-C 左下 | 48.6s | 屏幕 z 移到 26.8，SHT30 移到 [20,12] |
| 3 | PCB 改 58×42，两层，铜色走线 | 42.3s | PCB 58×42，外壳 65×48，走线自动生成 |

截图：`reports/v0.10.0-agent-chat/01-blank-chat.png` … `04-scene-3.png`
日志：`reports/v0.10.0-agent-chat-final.txt`
断言：`hardErrors=[]`、`resourceErrors=[]`、页面正文不含 API Key/本地端点。

### 3.3 桌面小风扇：第二类产品

| 轮次 | 用户话 | 模型耗时 | 结果 |
|---|---|---|---|
| 1 | USB-C、ESP32-C3、按键、三档、白色圆角外壳 | 10.3s | 7 元件，含 60 mm 扇叶、电机、PCB 60×60 |
| 2 | 扇叶 80 mm、电机居中、按键正面 | 14.4s | 扇叶 80×80×8，PCB 排版更新 |
| 3 | PCB 45×35、两层、铜色走线、加驱动 | 26.6s | 8 元件，新增 driver，PCB 45×35 |

截图：`reports/v0.10.0-agent-fan/01-blank-chat.png` … `04-scene-3.png`
日志：`reports/v0.10.0-agent-fan-final.txt`

### 3.4 新手 18 步流程

```text
node scripts/novice-ui-test.mjs
18 步通过：欢迎 → API 选填/测试 → 打招呼 → 60 秒导览 → 空白
→ 对话入口 → 切问答 → 逐题确认 → 设计计划 → 阻断包
→ 完整样板 → 人工确认 → 回到空白 → 机器人概念
```

截图：`reports/v0.10.0-novice-ui/01-welcome.png` … `18-robot-concept.png`
日志：`reports/v0.10.0-novice-ui-run.txt`

### 3.5 桌面安装版

`WishEDA_v0.10.0_Portable.zip` 解压后运行 `installer/install.ps1`，安装到 `C:\Users\Administrator\Desktop\WishEDA`；再跑同一套 18 步：

```text
WISHEDA_URL=http://127.0.0.1:4173
WISHEDA_CLEAN_ROOT=C:\Users\Administrator\Desktop\WishEDA\viewer
node scripts/novice-ui-test.mjs
```

结果：通过，`confirmedByUser=true`、`autoSubmitted=false`、`restartVisible=true`。
截图：`reports/v0.10.0-installed-ui/01-welcome.png` … `18-robot-concept.png`
日志：`reports/v0.10.0-installed-ui-run.txt`

## 4. 边界（必须同时读）

- **不是照片级**：元件是程序化几何近似，不是厂商 3D 扫描/照片重建；颜色、比例、丝印是示意。
- **不是 CAD**：场景不是 B-rep/STEP/STL，不能直接加工。
- **不是 PCB 设计文件**：PCB 面板是 2D 视觉排版与走线示意，不是 `.eprj3`、不是 Gerber、没有 DRC/网表/封装校验。
- **不是任意产品都能制造**：模型能画出的元件种类有限；未验证域（高压、电池充电、复杂机器人等）仍必须在问答/评估路径里被阻断，不能拿视觉仿真当生产文件。
- **不自动下单**：所有制造动作仍需人工确认；`--confirm-submit` 只写意向记录。
- **模型延迟不稳定**：本机 35B 量化模型在冷启动/显存紧张时可到 50–100s；界面会显示计时，不能承诺固定秒数。
- **模型可能漏件/错位**：服务端只做结构归一化和 PCB 补排，不校验电气正确性；用户必须继续用设计计划/评估/DRC 路径复核。

## 5. 复现

```powershell
cd D:\XUYU-AGI\WishEDA
npm test
node bin/wisheda.mjs viewer --port 8791

# 另一个终端
$env:WISHEDA_URL='http://127.0.0.1:8791'
node scripts/agent-chat-test.mjs
$env:WISHEDA_SCENARIO='fan'
$env:WISHEDA_UI_OUT='v0.10.0-agent-fan'
$env:WISHEDA_LOG_PREFIX='v0.10.0-agent-fan'
node scripts/agent-chat-test.mjs
node scripts/novice-ui-test.mjs
```

前置：`viewer/.wisheda/config.json` 已接入 OpenAI 兼容模型；该目录被 `.gitignore` 忽略，发布包不含 API Key。


