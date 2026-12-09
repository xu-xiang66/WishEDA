# v0.13.0：受控试移 + 写后 DRC + 自动回滚

## 一句话

Agent 不再只读工程：它把工程复制到沙箱副本，真实移动一个元件、保存、跑 DRC，再回滚并复跑 DRC，用 before / after 证据证明“移动会破坏什么、回滚能否恢复”。源工程始终不动。

## 为什么做这一步

v0.12.0 已经能让 Agent 读真实元件、跑真实 DRC、导真实 3D，但仍然是只读。用户要求“让 Agent 接管进行实际操作找出问题”，只读检查无法回答“改一个位置会不会碰线”。直接改源工程风险太高，因此先做**受控写探针**：

- 只改副本，不改源工程；
- 一次只移动一个元件；
- 单轴最多 5 mm；
- 必须 `confirm=true`；
- 必须指定 PCB，避免多板工程写错板；
- 无论移动/DRC 成功失败，都必须尝试回滚；
- 回滚后必须再跑 DRC，回滚后不通过就判失败。

## 实现

### `src/viewer/pro-write.mjs`

- `MIL_PER_MM = 39.37007874015748`：嘉立创EDA内部坐标单位是 mil。
- `MAX_MOVE_MM = 5`：单轴上限。
- `normalizeMove()`：位号转大写；dx/dy 必须是有限数字；单轴 ≤5 mm；不能同时为 0。
- `probeMove(rootDir, projectPath, opts)`：
  1. `assertAllowedProject` 校验工程路径白名单。
  2. 必须 `confirm === true`，必须指定 PCB。
  3. `makeSandbox` 把源工程复制到父级 `.staging/WishEDA Agent Write <UTC时间戳>`。
  4. `openProject` 打开副本，拿到 sessionId。
  5. `readCode`：等待工程就绪、选 PCB、打开文档、读 `pcb_PrimitiveComponent.getAll()`、跑试移前 DRC。
  6. `moveCode`：`setState_X/Y` → `await c.done()` → `pcb_Document.save()` → `getAll()` 读回 → `pcb_Drc.checkDetailed`。
  7. 无论移动是否失败，都执行回滚到原坐标、保存、读回、再跑 DRC。
  8. 输出 `before / moved / restored`、`drcBefore / drcMoved / drcRestored`、`findings`、`verdict`。
  9. 只有“移动保存成功 + 回滚保存成功 + 回滚后 DRC passed”才 `ok: true`。

### `src/viewer/server.mjs`

新增 `POST /api/tools/write-probe`：

```json
{
  "projectPath": "D:\\...\\WishEDA Smoke 20261208.eprj3",
  "pcb": "PCB4",
  "ref": "C1",
  "dxMm": 1,
  "dyMm": 0,
  "confirm": true
}
```

成功 200，失败 422。

### UI

专业工具卡新增：

- 位号输入，默认 `C1`；
- Δx / Δy 输入，单位 mm，默认 `1 / 0`；
- “受控试移（只写副本，自动回滚）”按钮；
- 结果区显示：坐标 before → moved → restored、三阶段 DRC、副本路径、findings。

### CLI

```powershell
node bin/wisheda.mjs write-probe ".staging\WishEDA Product 20261208" --pcb PCB4 --ref C1 --dx 1 --dy 0 --confirm
```

## 实测证据

### CLI

```text
ok: true
stage: done
verdict: found-layout-risk
sourceProject: D:\XUYU-AGI\WishEDA\.staging\WishEDA Product 20261208\WishEDA Smoke 20261208.eprj3
sandboxProject: D:\XUYU-AGI\WishEDA\.staging\WishEDA Agent Write 20261209083832\WishEDA Smoke 20261208.eprj3
sessionId: 7fadfbad-00d7-4697-a221-17d5a640a2a2
pcb: PCB4 / 1ae8b0dc0a8ce989
move: C1, dxMm=1, dyMm=0, dxMil=39.37
before: x=700, y=-1100, rotation=0, footprint=C0805, model3D=C0805_L2.0-W1.3-H1.3
moved: x=739.3700787401575, y=-1100
restored: x=700, y=-1100
drcBefore: passed / 0
drcMoved: failed / 4
drcRestored: passed / 0
summary: 受控试移 C1 1mm/0mm：移动后 DRC failed（4 条），已回滚，回滚后 DRC passed（0 条）。原工程未动。
```

移动后 4 条 DRC：

- `Safe Spacing`：Track vs SMD Pad，位置约 `(808.562, -1099.9972)`
- `Safe Spacing`：SMD Pad vs SMD Pad，位置约 `(750.9841, -1126.575)`
- `No Connection`：约 `(660.6283, -1077.21225)`
- 第 4 条 `No Connection` 被输出截断，但 `totalCount=4` 明确。

### UI 真实点击

`PRO_ACTION=probe` 驱动真实 Chrome 点击按钮，结果：

```text
受控试移 C1 1mm/0mm：移动后 DRC failed（4 条），已回滚，回滚后 DRC passed（0 条）。原工程未动。
C1：700.0, -1100.0 mil → 739.4, -1100.0 mil → 回滚 700.0, -1100.0 mil
DRC：试移前 passed / 0 条；试移后 failed / 4 条；回滚后 passed / 0 条
副本：D:\XUYU-AGI\WishEDA\.staging\WishEDA Agent Write 20261209084052\WishEDA Smoke 20261208.eprj3
```

截图：`reports/v0.13.0-write-probe/03-pro-probe.png`。

![UI 受控试移结果：C1 移动 1mm 后 DRC 4 条，回滚后 0 条](assets/v0.13.0/ui-write-probe.png)

### 测试

`npm test`：96/96 通过。新增 `test/pro-write.test.mjs` 覆盖：

- 位号大写与 mm→mil；
- 缺位号拒绝；
- 非数字拒绝；
- 单轴超过 5 mm 拒绝；
- dx/dy 同时为 0 拒绝；
- 5 mm 边界可用。

## 边界

- 这是**单件试移探针**，不是通用自动改板。没有多器件移动、改封装、改线、批量布局优化。
- 只改 `.staging` 副本；源工程不动。副本会保留，便于复核；连续点击会累积副本和 alive 会话。
- 必须显式 `confirm=true`，必须指定 PCB；单轴 ≤5 mm。
- DRC 通过不等于可量产；没有打样、上电、热、EMC、跌落测试。
- 写操作 API 仍需冷启动就绪保护；当前 `readCode` 有 `waitForReady` + 40 次轮询，`moveCode` 依赖同一会话已就绪。
- 界面输入框在窄侧栏里较紧，结果区可读但不够宽松；下一版可改成独立“受控写”面板。

## 复现

```powershell
Set-Location D:\XUYU-AGI\WishEDA
node bin/wisheda.mjs viewer --dir viewer --port 8791
# 打开 http://127.0.0.1:8791/onboarding.html
# 选工程 WishEDA Product 20261208 / PCB4
# 位号 C1，Δx 1，Δy 0，点击“受控试移（只写副本，自动回滚）”
```

或直接跑 CLI 命令。每次都会在 `.staging` 新建 `WishEDA Agent Write <时间戳>` 副本。
