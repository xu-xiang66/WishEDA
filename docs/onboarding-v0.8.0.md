# WishEDA v0.8.0 新手引导与安装包

> 目标：让第一次接触硬件的人，从“下载安装包”走到“能看懂交付物”。
> 边界：v0.8.0 解决的是**入口、引导、交付可见性**；不解决“任意目标自动出 PCB”。

## 1. 首次使用路径

1. 解压 `WishEDA_v0.8.0_Portable.zip`。
2. 右键 `installer/install.ps1` → 使用 PowerShell 运行。
3. 安装到桌面 `WishEDA`，并生成 `WishEDA.lnk`。
4. 双击快捷方式，浏览器打开 `http://127.0.0.1:4173/`。
5. 欢迎页 → 接入模型（选填）→ 主界面打招呼 → 60 秒导览 → 输入目标。
6. 回答 5 个关键问题（都有推荐值）→ 设计计划 → 制造交付包。
7. 自定义目标缺 EDA 证据时显示 `blocked`；点“看完整样板”走已验证参考产品的可人工打样链路。
8. 只有 `ready-for-prototype-order` 的包才出现“我已人工确认”按钮；确认只写 `SUBMIT-INTENT.json`，不联网下单、不付款。

## 2. 界面结构

- **欢迎页**：说明“辅助设计”不是“许愿自动量产”；提供“开始”和“先看完整样板”。
- **API 页**：6 家热门入口（火山方舟/豆包、阿里云百炼、智谱、DeepSeek、OpenAI、本地 OpenAI 兼容服务）；Base URL / API Key / 模型名；测试连接；保存并进入；跳过。
- **打招呼弹窗**：模型可用时由模型生成问候，失败时回退内置文案。
- **60 秒导览**：左侧许愿区、中间 3D、下方 BOM/交付物，三步高亮。
- **左侧新手许愿面板**：目标输入、示例 chip、问题卡、推荐值、设计计划、交付包、下载、人工确认、阻断项。
- **主界面原有 3D/BOM 能力保留**：X-Ray、剖视、爆炸、元件勾选、证据面板。

## 3. 安全与隐私

- API Key 只写入本机 `viewer/.wisheda/config.json`，文件权限尽力设为仅当前用户；`.wisheda/` 已加入 `.gitignore`。
- 静态服务器拒绝 `/.wisheda/*` 与 `/work/*`，不会把 key 文件或生成物当普通静态文件返回。
- `/api/setup/status` 只返回 `apiKeyMasked`（尾 4 位），不回传完整 key。
- 安装包构建排除 `.env`、`.staging`、`.cache`、`dist`、`reports`、`viewer/work`、`viewer/.wisheda`；发布包不包含真实 API Key。
- 制造交付包会做包内敏感扫描（PKG-09）；临时 API/本地端点命中会失败。

## 4. 交付物

`ready-for-prototype-order` 的完整样板包包含：

- `README.md` / `CHECKLIST.md`
- `jlc/JLC-ORDER.md`、`jlc/Gerber.zip`、`jlc/BOM.xlsx`、`jlc/CPL.xlsx`、`jlc/IPC-D-356A.ipc`
- `assembly/assembly-manual.html`
- `mechanical/*.stl`
- `design/`（设计输入、BOM、网表等）
- `verification.json`、`manifest.json`、`submit/SUBMIT-INTENT.json`

自定义低电压目标在缺少原理图/PCB/Gerber/坐标/DRC 时：

- 仍生成 BOM、试装 STL、装配说明、JLC-ORDER、检查清单
- `status=blocked`
- UI 明确写“不能直接当生产文件”
- 不伪造 Gerber/坐标/DRC

## 5. 真实测试记录

### 5.1 自动化

- `npm test`：84/84 pass。
- `reports/v0.8.0-test-final.txt`。
- 新增 `test/onboarding.test.mjs`：
  - SETUP-01 保存配置后只暴露脱敏值
  - SETUP-02 跳过 API 不伪造 `configured`
  - SETUP-03 静态服务器拒绝 `.wisheda` / `work`

### 5.2 真实 Chrome 新手流程

脚本：`scripts/novice-ui-test.mjs`（Chrome headless + CDP，真实点击/输入/截图）。

仓库运行：

- 欢迎页 → API 页 → 测试连接（本地 11434 未启动，友好报错）→ 跳过 → 打招呼 → 三步导览
- 输入“阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳，预算50元以内”
- 5 个问题 → 全部推荐值 → 设计计划（12 行 / 15 件 / ¥18.30；7 通过 / 0 失败 / 1 待执行）
- 生成交付包 → `blocked`，7 通过 / 2 失败 / 4 未跑；下载 ZIP 与装配说明可用
- 看完整样板 → `ready-for-prototype-order`，11 通过 / 0 失败 / 2 未跑
- 点击“我已人工确认” → `SUBMIT-INTENT.json`：`confirmedByUser=true`、`autoSubmitted=false`
- 浏览器 `hardErrors=[]`，3D canvas 存在，截图 13 张

记录：

- `reports/v0.8.0-novice-ui-log.json`
- `reports/v0.8.0-novice-ui-run.txt`
- `reports/v0.8.0-novice-ui/01-welcome.png` … `13-showcase-confirmed.png`

### 5.3 安装包实测

- 从 `WishEDA_v0.8.0_Portable.zip` 解压 → `installer/install.ps1` → 桌面 `WishEDA`。
- 生成桌面 `WishEDA.lnk`，启动后 `/health` 返回 `{"ok":true}`。
- 安装版再次跑完整新手流程：`ready-for-prototype-order`，10 通过 / 0 失败 / 2 未跑 / 1 警告。
  - 警告是 `PKG-13 EDA 源工程快照`：便携包不带 `.staging` 源工程，不影响 Gerber/BOM/坐标/STL 打样，影响二次编辑。
- 记录：`reports/v0.8.0-install-final.txt`、`reports/v0.8.0-installed-start-final.txt`、`reports/v0.8.0-installed-ui-final/`、`reports/v0.8.0-installed-submit-intent-final.json`。
- 说明：`SUBMIT-INTENT.json` 的 `packageVersion: 0.7.0` 是 handoff 包结构版本，不是应用版本；应用版本是 `0.8.0`。

## 6. 实测发现并修掉的问题

1. **生成交付包误触人工确认门**：`addEventListener('click', runPackage)` 把事件对象当成 `confirmSubmit=true`，导致 blocked 包显示“人工确认已记录”。改为 `() => runPackage(false)`，并加 UI 断言。
2. **样板按钮同样误传事件**：`nvShowcase/nvShowcase2/nvShowcase3` 直接绑定 `runShowcase`，点击即 `confirmSubmit=true`。全部改为显式 `false`。
3. **中文会话 ID 被拒**：`safeSessionId` 只允许 ASCII，中文目标生成的会话无法回答。改为 Unicode 字母/数字并拒绝 `..`。
4. **便携包漏 Gerber**：构建脚本全局排除 `.zip`，把 `viewer/manufacturing/*_Gerber.zip` 也排掉，样板变 blocked。改为只排除根目录 `WishEDA_v*.zip`。
5. **安装脚本再次漏 Gerber**：`robocopy /XF *.zip` 排掉制造 ZIP。移除该过滤。
6. **安装包漏 EDA 落位证据**：`reports/eda-placement.json` 被整体排除，样板变 blocked。构建时单独带上，安装脚本单独复制到 `reports/`。
7. **API 测试报错太生硬**：`fetch failed` 改成中文可行动提示。
8. **导览卡片遮挡**：中间 3D 步骤改为底部卡片；滚动目标到可视区再测量。
9. **计划统计显示 0**：`summary.checks` 是数组而非对象，改为按数组统计；领域从分类标签取。
10. **favicon 404**：加 `data:` 空图标。

## 7. 仍然不能宣称

- 不能宣称“任意产品都能从一句话自动出 PCB/Gerber”。当前只有已验证参考产品能到 `ready-for-prototype-order`；自定义低电压目标只到设计计划 + 试装/阻断包。
- 不能宣称“已量产”。`productionReady=false`，未打样、未拼板、未嘉立创工艺复核、未实物上电/热/EMC/跌落。
- 不能宣称“安装包零依赖”。需要本机 Node.js 20+；Portable 只内置 `fflate`/`manifold-3d`，不内置 Node 运行时。
- 不能把“人工确认”说成“已下单”。`SUBMIT-INTENT.json` 只记录用户确认，`autoSubmitted=false`。

## 8. 复现命令

```powershell
cd D:\XUYU-AGI\WishEDA
npm test
node bin/wisheda.mjs viewer --port 8791
node scripts/novice-ui-test.mjs
node scripts/build-portable.mjs
```

安装：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File installer\install.ps1
```


