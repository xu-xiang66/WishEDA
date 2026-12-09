# v0.15.0：把专业工具卡里的工程/PCB 带进许愿对话

## 结论

v0.14.0 的受控试移已经能“说一句 → 提案 → 确认 → 写副本 → DRC → 回滚”，但工程和 PCB 仍靠正则猜。v0.15.0 补上上下文：用户在专业工具卡里选过工程/PCB，下一句自然语言试移直接沿用该选择，并在提案卡上明确显示“沿用专业工具卡：工程 + PCB”。

实测通过：在非默认工程 `WishEDA Context 20261209` + `PCB4` 上确认执行，DRC 仍然 `passed/0 → failed/4 → passed/0`，源 `.eprj3` SHA256 前后一致。

## 改了什么

### 1. UI 保存专业工具卡的选择

`viewer/onboarding.js` 的 `state` 增加：

- `state.proProjectFile`：专业工具卡当前选中的 `.eprj3`
- `state.proPcb`：专业工具卡当前选中的 PCB 名

工程下拉 `change` 时写入工程并清空 PCB；PCB 下拉 `change` 时写入 PCB；`loadPcbs()` 读取完成后同步写入两者。

### 2. 对话请求携带上下文

`sendAgentMessage()` 请求 `/api/wish/chat` 时增加：

```json
{
  "context": {
    "projectFile": "D:\\...\\WishEDA Context 20261209\\WishEDA Smoke 20261208.eprj3",
    "pcb": "PCB4"
  }
}
```

`chatWish(rootDir, { message, history, state, context })` 把 `context` 继续传给 `buildWriteProbeResponse()`。

### 3. 写意图优先使用上下文

`src/viewer/write-intent.mjs`：

- 新增 `normPath()`，统一 Windows 路径分隔符和大小写。
- `chooseProject(text, projects, context)` 顺序改为：
  1. `context.projectFile` 精确匹配
  2. 用户这句话里点名的工程
  3. 名字含 `product` / `产品` 的工程
  4. 列表第一个
- `readPcb(text, context)` 顺序改为：
  1. 用户这句话里点名的 `PCB\d+`
  2. `context.pcb`
- 提案增加 `contextUsed: { project, pcb }`，UI 只在真正沿用时显示标记。

### 4. 修掉加载竞态

第一版实测失败：PCB 传过去了，工程仍是默认的 `WishEDA Product 20261208`。

根因不在 `chooseProject`，在 UI：

- 专业工具卡插入时立即调用 `loadPcbs()` 读取默认工程的 PCB；
- 用户很快切换工程时，`loadPcbs()` 里 `if (!selected || pcbLoading) return;` 把第二次请求直接丢掉；
- 第一次请求完成后，把 `state.proProjectFile` 写回默认工程；
- 结果下拉框显示 Smoke，实际 state 仍是 Product。

修复：去掉布尔锁，改为请求序号 `pcbLoadSeq`。每次 `loadPcbs()` 自增序号，响应回来时只有“最后一次请求”能写 DOM 和 state；旧响应直接丢弃。受控试移提案卡里的工程切换也做同样处理。

### 5. 专业工具卡不再列出 Agent 自己的副本

`discoverProjects()` 以前会把 `.staging/WishEDA Agent Write *`、`WishEDA Write Test *` 也列进工程下拉。跑过几次试移后，下拉里 9 个都是副本，真实工程 `WishEDA Smoke 20261208` 被 12 个上限挤出列表。

修复：`discoverProjects()` 直接跳过 `^WishEDA (Agent Write|Write Test)\b`。副本仍可用 CLI 或直接路径访问，但不再和用户工程抢下拉位置。

## 实测证据

### 上下文提案（不写入）

脚本：`scripts/context-ui-test.mjs`

- 真实 Chrome 发“不要画了，直接用嘉立创EDA专业版检查 PCB4 的真实 DRC”
- 在专业工具卡选 `WishEDA Smoke 20261208` + `PCB1`
- 再发“把 C1 往右挪 1mm，看看会不会碰线”（话里不提 PCB）
- 提案返回：

```json
{
  "project": "WishEDA Smoke 20261208 · C:\\Users\\Administrator\\Documents\\LCEDA-Pro\\projects\\WishEDA Smoke 20261208",
  "pcb": "PCB1",
  "context": "沿用专业工具卡：工程 + PCB",
  "state": "未执行"
}
```

截图：

- `docs/assets/v0.15.0/context-selected.png`
- `docs/assets/v0.15.0/context-proposal.png`

### 上下文写入（真实执行）

脚本：`scripts/context-write-ui-test.mjs`

测试工程是复制出来的非默认工程，避免“默认工程碰巧就是 Product”的假阳性：

- 工程：`WishEDA Context 20261209`
- 源文件：`.staging/WishEDA Context 20261209/WishEDA Smoke 20261208.eprj3`
- PCB：`PCB4`
- 元件：`C1`

真实 Chrome 流程：

1. 专业工具卡选 `WishEDA Context 20261209` + `PCB4`
2. 发“把 C1 往右挪 1mm，看看会不会碰线”（话里不提工程、不提 PCB）
3. 提案卡显示：

```json
{
  "project": "WishEDA Context 20261209 · D:\\XUYU-AGI\\WishEDA\\.staging\\WishEDA Context 20261209",
  "pcb": "PCB4",
  "context": "沿用专业工具卡：工程 + PCB",
  "state": "未执行"
}
```

4. 点击“确认试移（只写副本）”
5. 结果：

```text
受控试移 C1 1mm/0mm：移动后 DRC failed（4 条），已回滚，回滚后 DRC passed（0 条）。原工程未动。
DRC：试移前 passed / 0 条；试移后 failed / 4 条；回滚后 passed / 0 条
C1：700.0, -1100.0 mil → 739.4, -1100.0 mil → 700.0, -1100.0 mil
源工程未动
```

6. 源工程 SHA256：

```text
before: f2f5ea5f715b99e28f4662ea251343b9960afe6524a3c8b243acfa4cf18d185e
after : f2f5ea5f715b99e28f4662ea251343b9960afe6524a3c8b243acfa4cf18d185e
same  : true
```

截图：

- `docs/assets/v0.15.0/context-write-proposal.png`
- `docs/assets/v0.15.0/context-write-result.png`

## 测试

- `npm test`：109/109
- 新增：
  - `WRITEINT-11` 沿用用户在专业工具卡里选中的工程与 PCB
  - `WRITEINT-12` 用户这句话点名 PCB 时覆盖上下文 PCB
  - `PRO-04` 专业工具工程列表不列出 Agent 试移副本

## 边界

- 上下文只在当前页面会话内有效；刷新页面后清空。
- 只沿用“工程 + PCB”，不沿用元件选择、层、网络。
- 仍然是单件、单轴 ≤5 mm、只写副本；不是通用自动改板。
- 测试工程 `WishEDA Context 20261209` 是 `.staging` 副本，不提交仓库。
- 基线 DRC 门禁的负路径仍未完整实测；不能用“代码有门禁”代替验证。

## 为什么这一版值得发布

v0.14 已经能“说一句改一个件”，但每次都要在话里重复工程名和 PCB，或者接受默认猜测。v0.15 把专业工具卡变成对话的真实上下文，用户在界面上选过的对象，下一句就能直接用。这是从“单次演示”走向“连续操作”的必要一步。
