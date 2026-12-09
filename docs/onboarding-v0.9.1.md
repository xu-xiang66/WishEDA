# WishEDA v0.9.1 新手卡点修复

> 目标：修掉真实桌面新手流程里“走到最后回不去、阻断包找不到样板”的两个卡点；不扩大产品能力边界。
> 范围：只改新手左栏和 UI 测试，不改概念包络、规划器、交付包门禁。

## 1. 本轮修了什么

### 1.1 样板确认后回不到自己的目标

真实桌面测试里，点完“我已人工确认，记录提交意向”后，左栏内容变长，“做我自己的目标”被挤到可视区下方。按钮还在 DOM 里，但新手看不到，会以为流程结束。

修复：

- `viewer/onboarding.js` 在“新手许愿”标题下增加固定入口 **“从头开始”**（`#nvRestartTop`）。
- 每个阶段都可见；点击执行 `resetWish()`：清空 `sessionId / plan / pkg / pendingGoal`，重绘目标输入，调用 `WishEDAView.showBlank()` 回到空白工作台。
- 原“做我自己的目标”保留，作为流程末尾的第二个入口。

### 1.2 阻断包没有直达完整样板的入口

自定义温湿度目标生成交付包后状态是 `blocked`，只显示“下载交付包 / 看装配说明书 / 回看计划”。新手必须知道要先“回看计划”才能找到“看完整样板”。

修复：

- `renderPackage()` 在 `blocked` 状态下增加 **“看能打样的完整样板”**（`#nvShowcaseBlocked`），直接调用 `runShowcase(false)`。
- `ready` 状态不显示这个按钮，避免和“我已人工确认”混淆。

## 2. 自动化断言

`scripts/novice-ui-test.mjs` 新增：

- 阻断包必须存在 `#nvShowcaseBlocked`，否则测试失败。
- 样板人工确认后，`#nvRestartTop` 必须可见（宽高 > 2，且完整落在视口内），否则测试失败。
- 回到空白改用 `#nvRestartTop`，验证 `empty=true / briefHidden=true / bomHidden=true`。
- 机器人目标仍断言解析为运动/机器人平台，且概念包含轮组/底盘/电池。

## 3. 实测记录（2026-12-09）

### 3.1 全量测试

```text
npm test
tests 84
pass 84
fail 0
```

日志：`reports/v0.9.1-test.txt`。

### 3.2 仓库版真实 Chrome

命令环境：

```text
WISHEDA_URL=http://127.0.0.1:8791
WISHEDA_CLEAN_ROOT=D:\XUYU-AGI\WishEDA\viewer
WISHEDA_UI_OUT=v0.9.1-novice-ui
```

结果：

- 18 张截图，`reports/v0.9.1-novice-ui/`。
- 欢迎 → API 测试失败（本地模型未启动，中文提示）→ 跳过 → 打招呼 → 三步导览。
- 空白画布：`empty=true / briefHidden=true / bomHidden=true / hasConcept=false`。
- 温湿度目标：一次一题；选项预览 `+ DC 输入`，确认后才进入下一题。
- 计划：12 行 / 15 件 / ¥18.30；7 通过 / 0 失败 / 1 待执行。
- 阻断包：`blocked`；`hasBlockedShowcase=true`。
- 完整样板：`ready-for-prototype-order`；11 通过 / 0 失败 / 2 未跑。
- 人工确认：`confirmedByUser=true / autoSubmitted=false / restartVisible=true`。
- “从头开始”：回到空白画布成功。
- 机器人目标：运动/机器人平台，11 个概念模块，220×180×210 mm。
- 浏览器 `hardErrors=[]`；1 条 422 资源错误来自故意测试不可达模型，属于预期。
- 日志：`reports/v0.9.1-novice-ui-run.txt`、`reports/v0.9.1-novice-ui-log.json`。

### 3.3 桌面安装版真实 Chrome

安装：

```text
installer/install.ps1 -NoLaunch
安装目录：C:\Users\Administrator\Desktop\WishEDA
```

安装前把旧 `viewer/.wisheda/config.json` 移到 `config.json.bak-before-v091`，确保重新走首次引导。

结果与仓库版一致，18 张截图在 `reports/v0.9.1-installed-ui/`：

- `restartVisible=true`。
- `hasBlockedShowcase=true`。
- `confirmedByUser=true / autoSubmitted=false`。
- 回到空白成功；机器人概念 11 个模块。
- 日志：`reports/v0.9.1-installed-ui-run.txt`、`reports/v0.9.1-installed-ui-log.json`。

## 4. 边界

- 概念包络仍然只是 blockout，不是 CAD/B-rep，不能导出 STEP/STL，不进制造交付包。
- 自定义目标缺 Gerber/坐标/DRC 时仍然 `blocked`，不伪造可生产文件，不自动下单。
- 机器人/移动平台只到系统评估和概念阶段，不是可生产实物。
- 安装包仍需要本机 Node.js 20+。
- 真机首次打开曾观察到欢迎层延迟出现（按 F12 后才显示）；自动化测试与重装后的安装版未复现，保留为观察项，不作为已修复结论。
