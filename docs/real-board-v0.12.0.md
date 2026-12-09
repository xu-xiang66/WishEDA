# WishEDA v0.12.0：真实板级 3D 与 Agent 接管检查

日期：2026-12-09  
定位：不再用程序化盒子冒充元件，PCB 3D 直接取嘉立创EDA专业版导出的真实工程几何；Agent 按“读元件 → 跑 DRC → 导 3D → 出问题清单”实际接管一次。

## 1. 结论

v0.12.0 解决两个具体问题：

1. **渲染是否真**：真实 PCB4 的 15 个元件、封装、坐标、板框、丝印、走线全部来自嘉立创EDA专业版 `pcb_ManufactureData.get3DFile(obj)`，不是 WishEDA 自己拼的几何。
2. **Agent 是否真的动手**：`proRender` 实际调用 `session.list/openProject`、`pcb_PrimitiveComponent.getAll()`、`pcb_Drc.checkDetailed`、`pcb_ManufactureData.get3DFile(obj)`，并把结果整理成可复核的 findings；不是让模型凭空写“已检查”。

实测结果：

| 项目 | 结果 |
|---|---|
| PCB | `PCB4`，uuid `1ae8b0dc0a8ce989` |
| 元件 | 15 个 |
| 3D 模型覆盖 | 15/15，100% |
| 封装覆盖 | 15/15，100% |
| BOM 覆盖 | 15/15，100% |
| 有网络名的元件 | 15/15，100% |
| 真实 DRC | `passed`，0 条违规 |
| 3D 几何 | 13,482 顶点 / 23,601 面 / 19 组材质 |
| 包围盒 | 60.9347 × 40.6147 × 6.7501 mm |
| 阻断项 | 0；仅 3 条 info：DRC_PASSED / MODEL3D_COVERED / 3D_OK |

## 2. “90% 以上符合”怎么定义

这里必须说清楚，避免把“覆盖率”偷换成“照片相似度”。

- **结构口径**：元件是不是真实封装、在不在真实坐标、板框/丝印/走线是不是 EDA 实际导出。按这个口径，本板是 **100% 真实数据**，不是近似盒子。
- **外观口径**：材质来自嘉立创EDA的 MTL，属于基础颜色/透明度，不是照片级 PBR，也没有逐元件外观相似度评分。
- 因此可以说：**按可制造结构口径，超过 90%；按照片级外观口径，尚不能宣称 90%。** 这两句话不能混。

![真实 PCB4 3D：独立静态服务](assets/v0.12.0/real-board-demo.png)

![Agent 导出后真实 PCB4 3D](assets/v0.12.0/real-board-agent.png)

![主 Viewer 下真实 PCB4 3D，MTL 相对路径修复后](assets/v0.12.0/real-board-main.png)

## 3. 实现链路

```text
许愿对话识别“真实工程意图”
  → 专业工具卡选择 .eprj3
  → POST /api/tools/render
    → proRender()
      1. readProject() 读取离线工程，作为对照
      2. ensureSession() 复用 alive 会话；没有则 headless 打开工程
      3. eda.pcb_PrimitiveComponent.getAll()
         读 designator / footprint / model3D / x / y / rotation / pads[].net
      4. runDrc() 跑真实 DRC，指定 PCB
      5. export3d() 调 pcb_ManufactureData.get3DFile('obj', ...)
      6. unpack3dZip() / summarizeObj() / makeScene()
      7. makeFindings() 产出阻断项和 info
    → 返回 fidelity 覆盖率、DRC、3D 统计、renderUrl
```

关键文件：

- `src/viewer/pro-render.mjs`：Agent 接管的编排与 findings。
- `src/lceda/export3d.mjs`：`--pcb` 指定目标板；只复用 alive session；真实 `get3DFile(obj)`。
- `bin/wisheda.mjs`：`3d --pcb` 透传。
- `src/viewer/server.mjs`：`POST /api/tools/pcbs`（读工程内 PCB 列表）、`POST /api/tools/render`。
- `viewer/onboarding.js`：工程下拉框 + PCB 下拉框；切换工程自动重读 PCB；目标里写了 `PCB4` 会自动选中，没写则由用户明确选；“真实 3D / Agent 检查”按钮、结构保真展示、结果自动滚动。
- `viewer/index.html`：scene/OBJ/MTL 全部改相对路径。

## 4. 复现

```powershell
# 1. 启动 Viewer
node bin/wisheda.mjs viewer --dir viewer --port 8791

# 2. 让 Agent 接管真实工程
$body = @{
  projectPath = 'D:\XUYU-AGI\WishEDA\.staging\WishEDA Product 20261208\WishEDA Smoke 20261208.eprj3'
  pcb = 'PCB4'
} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8791/api/tools/render' `
  -ContentType 'application/json' -Body $body -TimeoutSec 360

# 3. 打开真实 3D
Start-Process 'http://127.0.0.1:8791/real-board/index.html?demo=1'
```

预期：`ok=true`、`componentCount=15`、`fidelity.model3dPct=100`、`drc.state=passed`、`drc.totalCount=0`、`stats.vertices=13482`、`stats.faces=23601`。

UI 实测：

```powershell
$env:PRO_ACTION='render'
node scripts/pro-tools-ui-test.mjs
```

应看到“结构保真：3D 模型 15/15（100%）；封装 100%；BOM 100%；网络 100%”，以及“打开真实 3D 渲染”链接。

![UI 中的 Agent 检查结果](assets/v0.12.0/ui-agent-render.png)

## 5. 安装包验收

`WishEDA_v0.12.0_Portable.zip` 解压后执行：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File installer\install.ps1 `
  -InstallDir <临时验收目录> -NoShortcut -NoLaunch
```

实测：安装器识别 Node、复制程序、发现内置 `fflate` / `manifold-3d`，跳过 npm 下载；安装目录 `/health` 返回 `{"ok":true}`；首次打开是欢迎页（无 `.wisheda` 配置时）。

![安装版首次打开：欢迎页](assets/v0.12.0/installed-welcome.png)

## 6. 本次发现并修掉的问题

| 问题 | 现象 | 修复 |
|---|---|---|
| 只导 `pcbs[0]` | 多板工程导错板 | `export3d` 增加 `pcb` 参数，`3d --pcb` 透传 |
| 复用 closed session | invoke 打空 | 优先 alive session；closed 重新打开工程 |
| MTL 绝对路径 `/` | 主 Viewer 下元件全白，独立静态服务正常 | `MTLLoader.setPath('./')`，scene/OBJ 相对路径 |
| doctor 假阴性 | Windows crashpad stderr 让 UI 显示“未连接”，但会话实际可用 | `proStatus` 同时看 `session list`，有真实会话即 connected |
| 长结果被聊天区裁掉 | 新手只看到第一行 | 结果更新后自动滚到可见位置 |
| 3D 预览冒充工程 | v0.10 的程序化元件不是真实封装 | 本版只认真实 EDA 导出；概念层继续明确标注“非可制造结构” |

## 7. 边界

- 当前 Agent 是**只读接管**：读元件、跑 DRC、导 3D、出问题清单；不自动移动器件、不改封装、不改线、不下单。
- 写操作仍必须 `confirm=true`，且没有 UI 二次确认；本版没有放开。
- DRC passed 不等于可量产；拼板、工艺复核、实物上电/热/EMC/跌落测试仍未做。
- 材质是 EDA MTL，不是 PBR；外观相似度没有逐件评分。
- 真实 3D 是 OBJ 查看器，STEP 尚未接入。
- 工程路径白名单仍只允许 viewer 工作区、`.staging`、`Documents/LCEDA-Pro/projects`。

## 8. 验收清单

- [x] 真实 PCB4 导出，不是程序化几何
- [x] 15/15 元件有 3D 模型
- [x] 15/15 元件有封装、位号、BOM、网络
- [x] 真实 DRC `passed` / 0 条
- [x] 主 Viewer 下材质正常（MTL 相对路径）
- [x] UI 按钮可触发真实渲染并显示结构保真
- [x] `npm test` 90/90 通过
- [ ] 逐元件外观相似度评分
- [ ] Agent 受控写操作（移动/改封装/改线）
- [ ] 实物打样与上电/热/EMC/跌落测试
