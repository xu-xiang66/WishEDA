# WishEDA v0.9.0 许愿画布

> 目标：把“新手引导”从一次性表单改成**空白画布 + 逐题确认 + 实时热更新**。
> 边界：中间显示的是**概念包络**，用于沟通尺寸、模块和变化；不是 CAD/B-rep，不是 STL，也不是可制造结构。

## 1. 新手实际路径

1. 打开安装版或 `viewer`，先看到欢迎页。
2. API 选填；不填也能继续。
3. 打招呼后进入主界面：**中央是空白工作台**，不加载样板，不显示产品。
4. 在左侧写下目标，例如“阳台温湿度计，USB-C 供电，WiFi 上报，3D 打印外壳，预算 50 元以内”。
5. 点“开始许愿”后，中央才出现第一版**概念包络**；左上解析卡显示：
   - 我听到的原话；
   - 识别出的产品类型；
   - 已知约束；
   - 还缺什么；
   - 当前包络尺寸。
6. 一次只显示一个问题。点选项时：
   - 中央先热更新；
   - 左下“刚刚变化”显示 `+ 新增`、`- 移除`、`~ 尺寸/包络变化`；
   - 此时**还没有写入计划**。
7. 点“确认这个选择，问下一个”才写入当前答案，并进入下一题。
8. 最后一题确认后才生成设计计划；计划页仍标注“不是可生产文件”。
9. “全部用推荐值”是显式动作；点它才按推荐值生成计划。
10. “看完整样板”才加载仓库内已验证的智能环境节点；点“做我自己的目标”回到空白画布。

## 2. 界面与代码

- `viewer/wish-concept.js`
  - `window.WishEDAConcept.build({ goal, session, answers, stage, pendingLabel })`
  - `diff(prev, next)`
  - 支持 `robot / sensor / lamp / audio / display / device` 六类概念包络。
  - 电源优先级：电池 → 外部 DC → USB/市电；机器人 50kg/100kg 会放大包络并增加避障件。
- `viewer/index.html`
  - `showWishBlank()`：清空场景、隐藏 BOM、显示空白工作台。
  - `renderWishConcept()`：把概念 parts 画成方块/圆柱 blockout，带 2–4 个关键标签。
  - `loadDemo()` / `?demo=1`：只有显式样板才加载 `scene.json`/OBJ。
  - `window.WishEDAView`：`showBlank`、`loadDemo`、`renderConcept`、`clearConcept`、`isBlank`。
  - 修复：`[hidden]{display:none!important}`，避免空白遮罩盖在概念上。
  - 修复：`fitCamera()` 按相机距离调整雾的近/远平面，避免大包络被雾吞掉。
- `viewer/onboarding.js`
  - `applyConcept()`：统一生成概念、计算 diff、刷新左栏和中央。
  - `startWish()`：先出第一版包络，再请求会话。
  - `renderQuestions()`：一次一题；选项只预览，`#nvConfirmQ` 才提交。
  - `#nvPrevQ` 可回上一题；`#nvDefaults` 是显式推荐值。
  - 修复：点击 `<label>` 会二次触发，导致“+ 电池”被第二条 `= ...` 覆盖；用同值 guard 去重。
  - 修复：换目标时重置 `wishRevision`，第一版提示不会丢。
  - 修复：`外部 5V` 与目标里的 `USB-C` 同时出现在“已知”里；按最终电源覆盖，避免自相矛盾。

## 3. 真实测试记录（2026-12-09）

### 3.1 自动化

- `npm test`：**84/84 pass**。
- 日志：`reports/v0.9.0-test-final.txt`。
- 版本：`package.json` / `package-lock.json` / `src/open/wish.mjs` 均为 `0.9.0`。

### 3.2 真实 Chrome 新手流程

脚本：`scripts/novice-ui-test.mjs`（Chrome headless + CDP，真实点击/输入/截图）。

实测结果：

- 欢迎页 → API 页 → 测试连接失败（本地 11434 未启动，中文可行动提示）→ 跳过 → 打招呼 → 三步导览。
- 主界面空白断言：`empty=true`、`briefHidden=true`、`bomHidden=true`、无样板概念。
- 输入温湿度目标 → 第一题：
  - `qCount=1`（一次只问一题）；
  - 解析卡显示原话；
  - 变化卡显示“新建设计 / 加入：主控板 / SHT30 温湿度 / 包络 90×60×30”。
- 点“外部 5V 电源”：
  - 仍停留第 1 题（`qCount=1`，只预览）；
  - 变化卡：`~ 电源接口`、`+ DC 输入`；
  - 左栏进度从 `0/5` 同步到 `1/5` 的预览状态。
- 点“确认这个选择，问下一个”→ 第 2 题；变化卡保留 `+ DC 输入`，不会被“已确认”覆盖。
- 连续确认 5 题 → 设计计划：12 行 / 15 件 / ¥18.30；7 通过 / 0 失败 / 1 待执行。
- 生成交付包 → `blocked`：缺 Gerber/坐标/DRC；下载 ZIP 和装配说明可用；不出现人工确认按钮。
- 看完整样板 → `ready-for-prototype-order`，11 通过 / 0 失败 / 2 未跑；人工确认后 `confirmedByUser=true`、`autoSubmitted=false`。
- 点“做我自己的目标” → 回到空白画布（`empty=true`、`briefHidden=true`、`bomHidden=true`）。
- 输入“自动跟随行李架…” → 解析为“运动 / 机器人平台”，中央出现 11 个概念模块（底盘/4 轮组/电池/主控/传感器/支架/急停/遥控/外壳），包络 220×180×210 mm；不生成 BOM/PCB。
- 浏览器 `hardErrors=[]`，3D canvas 存在。

记录：

- `reports/v0.9.0-novice-ui-log.json`
- `reports/v0.9.0-novice-ui-run.txt`
- `reports/v0.9.0-novice-ui/01-welcome.png` … `18-robot-concept.png`

### 3.3 安装版

- 构建 `dist/WishEDA_v0.9.0_Portable.zip`，安装到桌面 `WishEDA`。
- 安装版再跑同一脚本，验证空白、逐题确认、样板和机器人路径。
- 记录见 `reports/v0.9.0-installed-ui-final/`、`reports/v0.9.0-installed-ui-final-run.txt`。

## 4. 实测发现并修掉的问题

1. **启动自动加载样板**：`index.html` 底部仍 `load()`，中央一进来就是样板板子。改为默认 `showWishBlank()`，只有 `?demo=1` 或“看完整样板”才 `load()`。
2. **空白遮罩盖住概念**：`.wish-empty{display:flex}` 覆盖了 `hidden`，概念出现后“这里先空着”仍浮在上面。加 `[hidden]{display:none!important}`。
3. **选项点击重复触发**：点 `<label>` 会触发两次监听，第一次显示 `+ 电池`，第二次被 `= ...` 覆盖。加同值 guard。
4. **机器人概念不可见**：大包络相机距离超过 `scene.fog.far=420`，整个机器人被雾吃掉。`fitCamera()` 按相机距离动态设置雾近/远平面。
5. **机器人标签极小**：大尺寸包络下标签按世界单位固定，屏幕上只有几像素。按包络尺寸放大标签并拉开电池/传感器标签高度。
6. **左栏进度不同步**：选项预览后左栏仍显示旧 `0/5`。`applyConcept()` 统一刷新 `#nvAgentLine`。
7. **已知项自相矛盾**：目标写 USB-C、用户选外部 5V，两个都出现在“已知”。按最终电源覆盖已知项。
8. **问候文案还是 v0.8.0**：服务端 `/api/setup/greeting` 回退文案未更新；改为“中间空白工作台 / 先出概念包络 / 逐题确认”。
9. **交付包阶段仍显示“待确认：关键项已确认”**：全部答完后改为“关键项：关键项已确认”，不再把完成状态说成待确认。

## 5. 仍然不能做的事

- 概念包络不是 CAD，不能导出 STEP/STL，也不能直接交嘉立创生产。
- 选择“锂电池/充电（未验证）”会在计划阶段被 `UNVERIFIED_POWER` 阻断；这是门禁，不是画布失败。
- 移动平台（跟随行李架/机器人）只到系统评估和概念包络，不生成 BOM/PCB，也不进入交付包。
- 完整样板仍是仓库内已验证的智能环境节点；自定义目标缺 Gerber/坐标/DRC 时仍是 `blocked`。
- 没有自动下单、自动付款、自动提交嘉立创。

