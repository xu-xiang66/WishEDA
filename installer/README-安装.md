# WishEDA v0.17.0 安装说明（Windows）

WishEDA 现在是一个**桌面式许愿画布**：安装后从桌面快捷方式打开，先看欢迎页，选填大模型 API，进入主界面时中央是空白工作台；说出目标后才出现概念包络，再逐题确认、实时热更新。

## 安装前提

- Windows 10/11
- Node.js 20 或更高版本（安装包已内置运行依赖，但仍需要 Node 运行时）
  - 检查：打开 PowerShell，输入 `node -v`
  - 如果没有：到 <https://nodejs.org/zh-cn/download> 下载 LTS 版，安装时保持默认选项
- 第一次启动会占用本机 `4173` 端口；如果被占用，可看 `installer/start-wisheda.ps1` 里的端口参数

## 安装步骤

1. 把 `WishEDA_v0.17.0_Portable.zip` 解压到任意临时目录。
2. 右键 `installer/install.ps1` → **使用 PowerShell 运行**。
   - 如果系统提示脚本被禁止，打开 PowerShell 执行：
     ```powershell
     powershell -NoProfile -ExecutionPolicy Bypass -File "解压目录\installer\install.ps1"
     ```
3. 安装脚本会把程序复制到桌面 `WishEDA` 文件夹，并创建 `WishEDA` 桌面快捷方式。
4. 双击桌面 `WishEDA`：
   - 第一次：欢迎页 → 选填 API → 进入主界面 → 打招呼 → 60 秒导览 → 输入目标
   - 之后：直接进入主界面，左侧“新手许愿”继续上一次思路

## 第一次使用怎么走

1. **欢迎页**：先看清边界——已验证样板可以走到人工打样；自定义新目标缺 EDA 证据时会明确 blocked。
2. **接入模型（选填）**：点热门模型卡片里的“获取 API”去控制台；也可以点“跳过，先用本地引擎”。
3. **打招呼**：点“开始 60 秒导览”，看左侧许愿区、中间空白工作台、下方交付区。
4. **说目标**：例如“阳台温湿度计，USB-C 供电，WiFi 上报，3D 打印外壳，预算 50 元以内”。
5. **看第一版概念包络**：中间出现方块/圆柱示意，左上显示“我听到 / 解析 / 已知 / 待确认 / 包络尺寸”；明确标注“不是可制造结构”。
6. **逐题确认**：一次只问一题。点选项只会先热更新中间和左下 `+/-/~`；点“确认这个选择”才写入。不确定就点“全部用推荐值”。
7. **生成设计计划**：会显示 BOM 行数/数量/估算、检查项和制造门禁。
8. **生成制造交付包**：会得到 BOM、试装 STL、装配说明、JLC-ORDER、检查清单。
   - 如果状态是 `blocked`：这是试装/评估包，**不能直接当生产文件**。
   - 想看完整可打样链路：点“看完整样板”，生成仓库内已验证的智能环境节点交付包。
9. **人工确认**：只有 `ready-for-prototype-order` 的包才会出现“我已人工确认”按钮；WishEDA 不代下单、不自动提交嘉立创。

## 交付包里有什么

- `README.md` / `CHECKLIST.md`：先读这两份
- `jlc/JLC-ORDER.md`：嘉立创下单说明
- `assembly/assembly-manual.html`：装配说明书
- `mechanical/*.stl`：3D 打印件
- `design/`：设计输入与 BOM
- `verification.json`：检查项、阻断项、证据
- `manifest.json`：文件哈希与提交意图

## 安全说明

- API Key 只写入本机 `viewer/.wisheda/config.json`，该目录已被 `.gitignore` 忽略，服务端也拒绝通过静态路径访问。
- 安装包和 GitHub 仓库不包含任何真实 API Key。
- 自定义目标不会伪造 Gerber/坐标/DRC；缺证据就标 blocked。

## 卸载

删除桌面 `WishEDA` 文件夹和桌面 `WishEDA.lnk` 即可；不会改系统注册表。

