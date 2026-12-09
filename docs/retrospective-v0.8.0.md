# v0.8.0 复盘：新手引导与安装包

日期：2026-12-09
版本：`0.8.0`
定位：**桌面式新手入口**，不是“任意产品自动量产”。

## 1. 本轮目标

把 v0.7.0 的“技术型 3D 查看器 + CLI”推进为新手能安装、能打开、能跟随引导完成一次硬件产品路径的桌面产品：

1. 下载 Portable 包；
2. 安装到桌面；
3. 欢迎引导页；
4. 选填各家大模型 API（含获取入口）；
5. 自动进入主界面并打招呼；
6. 模型/向导介绍用法；
7. 问“你想做什么物件”；
8. 一步一步到完整交付物；
9. 人工确认后自行提交嘉立创；
10. 收货后按装配说明书组装。

## 2. 做成了什么

- `installer/install.ps1`：检查 Node 20+、复制到桌面、内置依赖跳过 npm、创建桌面快捷方式、启动服务。
- `installer/start-wisheda.ps1` / `stop-wisheda.ps1`：启动/停止本地 viewer，自动打开浏览器。
- `scripts/build-portable.mjs`：生成 `Source.zip` 与 `Portable.zip`，附 SHA256 清单。
- `viewer/onboarding.css` / `viewer/onboarding.js`：欢迎页、API 页、打招呼、三步导览、新手许愿面板、计划/交付/确认/阻断 UI。
- `src/viewer/setup.mjs`：`/api/setup/status|test|save|greeting`，本机配置、脱敏状态、友好错误。
- `src/viewer/guide-api.mjs`：`/api/wish/start|answer|plan|package|download|file`、`/api/showcase/package|download|file`、事件日志。
- `src/viewer/server.mjs`：挂载新 API，拒绝 `/.wisheda`、`/work` 静态访问。
- `viewer/index.html`：引入 onboarding，主界面保留原 3D/BOM 能力。
- `scripts/novice-ui-test.mjs`：真实 Chrome + CDP 新手全流程测试，输出 13 张截图与 JSON 日志。
- 测试 84/84；新增 SETUP-01/02/03。

## 3. 实测证据

### 3.1 仓库版

- 欢迎页 → API → 跳过 → 打招呼 → 导览 → 5 问题 → 计划 → blocked 包 → 完整样板 → 人工确认。
- 计划：12 行 / 15 件 / ¥18.30；7 通过 / 0 失败 / 1 待执行。
- blocked 包：7 通过 / 2 失败 / 4 未跑；有下载 ZIP、装配说明；无人工确认按钮。
- 完整样板：`ready-for-prototype-order`；11 通过 / 0 失败 / 2 未跑；人工确认后 `confirmedByUser=true`、`autoSubmitted=false`。
- 浏览器 `hardErrors=[]`，3D canvas 存在。
- 记录：`reports/v0.8.0-novice-ui-log.json`、`reports/v0.8.0-novice-ui/`。

### 3.2 安装版

- 从 Portable ZIP 安装到桌面 `WishEDA`，桌面快捷方式 `WishEDA.lnk` 生成。
- `/health` 返回 `{"ok":true,"root":"C:\\Users\\Administrator\\Desktop\\WishEDA\\viewer"}`。
- 安装版完整流程：`ready-for-prototype-order`；10 通过 / 0 失败 / 2 未跑 / 1 警告。
- 警告：`PKG-13 EDA 源工程快照` 未随便携包提供；Gerber/BOM/坐标/STL 仍可人工打样，二次编辑需回仓库。UI 已显式展示该警告，不隐藏。
- 记录：`reports/v0.8.0-install-final.txt`、`reports/v0.8.0-installed-start-final.txt`、`reports/v0.8.0-installed-ui-final/`。

## 4. 实测发现的问题（都已修）

| # | 问题 | 影响 | 修复 |
|---|---|---|---|
| 1 | `runPackage` 直接绑定 click，事件对象被当 `confirmSubmit=true` | blocked 包误显示“人工确认已记录”，违反人工门 | 改为 `() => runPackage(false)`；UI 测试断言 stage 不含“人工确认” |
| 2 | 三个样板按钮直接绑定 `runShowcase` | 点“看样板”就写人工确认 | 全部改为显式 `false`；单独确认按钮才传 `true` |
| 3 | 中文目标生成的会话 ID 被 `safeSessionId` 拒绝 | 新手无法回答中文目标的问题 | 允许 Unicode 字母/数字，拒绝 `..` |
| 4 | 构建脚本全局排除 `.zip` | 便携包漏 `viewer/manufacturing/*_Gerber.zip`，样板 blocked | 只排除根目录 `WishEDA_v*.zip` |
| 5 | 安装脚本 `robocopy /XF *.zip` | 复制时再次漏 Gerber | 移除该过滤 |
| 6 | 安装脚本整体排除 `reports` | 漏 `reports/eda-placement.json`，样板 blocked | 构建单带、安装单复制该证据 |
| 7 | API 测试失败显示 `fetch failed` | 新手不知道下一步 | 中文提示“模型服务不可达…检查服务/地址/网络” |
| 8 | 导览卡片遮挡目标 | 中间 3D 步骤卡片压住高亮区 | 3D 步骤改底部卡片，目标滚动到可视区再测量 |
| 9 | 计划统计显示 0 | `summary.checks` 是数组，旧代码按对象读 | 按数组统计通过/失败/待执行；领域取分类标签 |
| 10 | favicon 404 | 控制台噪音 | 加 `data:` 空图标 |

## 5. 仍然没有闭环

1. **任意目标自动出板**：没有实现。自定义低电压目标只到设计计划 + 试装/阻断包；移动平台只出系统评估。
2. **真实 EDA 自动执行**：仍依赖嘉立创 EDA 专业版会话；v0.8 没有新增真实 PCB/DRC/Gerber。
3. **实物验证**：未打样、未拼板、未嘉立创工艺复核、未实物上电/热/EMC/跌落。
4. **安装包运行时**：需要 Node 20+；未做 `.exe` 安装器/内置 Node 运行时。
5. **大模型通用性**：只验证了“接入/失败回退/本地引擎继续”；没有对 6 家 provider 逐一做真实付费调用。
6. **多屏幕/移动端**：新手 UI 只测了 1440×1000 桌面 Chrome；移动端只做响应式 CSS，未做真机测试。

## 6. 发布门禁

通过：

- `npm test` 84/84。
- 仓库版真实 Chrome 新手流程：blocked 与 ready 两条路径都验证；人工确认门正确。
- 安装版真实安装 + 启动 + 完整流程；`SUBMIT-INTENT.json` 正确。
- 发布包无 API Key、`.wisheda`、`work`、`.env`、`.staging`；包含 Gerber 和 EDA 落位证据。
- 静态服务器拒绝敏感路径。

不通过/不能宣称：

- 不能说“任意产品都能做”。
- 不能说“已量产/可量产”。
- 不能说“安装包不需要 Node”。

## 7. 下一版建议

1. 把“自定义目标 → 真实 EDA 工程”做成可执行门禁：没有 EDA 证据就只出计划，不生成“完整包”。
2. 给 Portable 包内置 Node 运行时或做单文件 `.exe`，降低新手安装门槛。
3. 对 6 家 provider 做真实连接矩阵（至少各一次成功/失败记录），把“接入可用”从 UI 能力变成证据。
4. 增加 1280×720、1920×1080、移动端真机截图。
5. 把新手事件日志（`viewer/work/novice-events.jsonl`）做成可导出的“新手体验报告”，用于持续改进。


