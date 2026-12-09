# v0.12.0 复盘与发布门禁

日期：2026-12-09  
范围：真实板级 3D 导出、Agent 只读接管检查、UI 结构保真展示。

## 1. 这次做对了什么

### 1.1 路线没有退回“自研 EDA”

v0.11.0 已经把边界划清：WishEDA 做意图、选型、约束、交接和证据核对；真实原理图/封装/网表/PCB/DRC/Gerber/BOM 交给嘉立创EDA专业版。

v0.12.0 继续沿这条路线，没有再用程序化几何去猜元件外观。真实 3D 直接取 `pcb_ManufactureData.get3DFile(obj)`，因此：

- 板框是真实板框；
- 元件位置是 EDA 实际 `x/y/rotation`；
- 封装和 3D 模型是工程里挂的真实模型；
- 丝印、走线、过孔来自实际 PCB4；
- 导出结果可复核（OBJ/MTL/ZIP 都有字节数与 SHA256）。

这比“用 Three.js 画一个看起来像 ESP32 的盒子”更接近可制造证据。

### 1.2 Agent 真的调了工具

`proRender` 不是让模型写一段“我已检查”的文本，而是执行：

1. `session.list` / `openProject`；
2. `pcb_PrimitiveComponent.getAll()`；
3. `pcb_Drc.checkDetailed`；
4. `pcb_ManufactureData.get3DFile(obj)`；
5. 解包、统计 OBJ、生成 scene.json；
6. 根据真实数据生成 findings。

实测 15 个元件、15/15 3D 模型、DRC 0 条；这些数字能回到 JSON 和截图核对。

### 1.3 把“覆盖率”和“外观相似度”分开

“90% 以上符合”很容易被说成一句空话。本次把口径拆开：

- 结构覆盖率：3D 模型、封装、BOM、网络都是 15/15，100%；
- 外观：EDA MTL 基础材质，不是照片级 PBR；
- 没有逐元件外观相似度评分，因此不宣称“照片级 90%”。

这样既不虚报，也能回答用户最关心的“元件和打板布局是不是真的”。

## 2. 这次暴露了什么

### 2.1 只导第一块板

`export3d` 原来只取 `pcbs[0]`。多板工程会导错板，但表面上看不出——这是最危险的“假成功”。

修复：增加 `pcb` 参数，CLI `3d --pcb` 透传；导出前明确目标板。

### 2.2 closed session 被复用

工程会话关闭后仍留在 session list 里，`invoke` 打过去会失败或返回空。原逻辑按路径匹配，可能选中 closed。

修复：`findSessionForProject` 优先 alive；`runDrc`/`export3d` 明确要求 `status==='alive'`，否则重新打开。

### 2.3 MTL 绝对路径导致“主服务白模”

独立静态服务根目录是 `viewer/real-board`，MTL 在根；主 Viewer 的根是 `viewer`，`MTLLoader.setPath('/')` 会去 `/wisheda-board.mtl` 找，找不到就回退白色材质。

这不是渲染器问题，是路径问题。修复：`setPath('./')`，scene/OBJ 全部相对路径；主服务下复测材质正常。

### 2.4 doctor 假阴性

Windows 上 `lceda-pro doctor` 的 crashpad 偶尔往 stderr 写非致命错误，UI 一度显示“未连接”，但实际会话可用。

修复：`proStatus` 不再只看 doctor，还看 `session list`；有真实会话即 connected。这样新手不会一打开就被吓退。

### 2.5 长结果被聊天区裁掉

专业工具卡的结果在 260px 高的聊天区里，长文本只露出第一行，新手看不到“结构保真”和“打开真实 3D”。

修复：结果更新后自动滚到可见位置；这不是渲染能力，但直接影响新手能否完成闭环。

## 3. 可复现证据

- `reports/v0.12.0-real-board/render-result.json`：`/api/tools/render` 原始返回。
- `reports/v0.12.0-real-board/03-real-board-demo.png`：独立静态服务真实 PCB4。
- `reports/v0.12.0-real-board/04-real-board-agent.png`：Agent 导出后真实 PCB4。
- `reports/v0.12.0-real-board/06-real-board-main.png`：主 Viewer 下 MTL 修复后的真实 PCB4。
- `reports/v0.12.0-pro-ui/03-pro-render.png`：UI 点击“真实 3D / Agent 检查”的结果。
- `docs/assets/v0.12.0/`：上述关键截图的仓库内副本。

复现命令见 `docs/real-board-v0.12.0.md` 第 4 节。

## 4. 发布门禁

允许发布为 v0.12.0 的条件：

- [x] `npm test` 90/90 通过；
- [x] 真实 PCB4 导出成功，15/15 元件有 3D 模型；
- [x] DRC `passed` / 0 条；
- [x] `/api/tools/render` 返回 `ok=true`；
- [x] UI 按钮真实点击通过；
- [x] 主 Viewer 下 MTL 正常；
- [x] README、实施文档、复盘同步；
- [x] 不包含 API Key、`.wisheda`、`.staging` 生成物。

不允许宣称：

- 任意产品都能一键量产；
- DRC 通过就等于可制造；
- 3D 是照片级 PBR；
- Agent 已经能自动改板/下单；
- 外观相似度达到 90%。

## 5. 下一步

1. 逐元件外观相似度评分：给每个真实元件截图与 3D 渲染截图做对照，输出可复核的分数，而不是只报覆盖率。
2. 受控写操作：移动/旋转/改封装前必须人工确认，写后重跑 DRC 并保留 before/after 证据。
3. 把真实 3D 嵌入主画布，而不是新开 `/real-board/index.html`；减少新手“又开了一个页面”的迷失。
4. 实物打样：拼板、工艺复核、上电/热/EMC/跌落测试，拿到实物后再谈“可量产”。
