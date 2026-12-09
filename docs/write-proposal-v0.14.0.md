# v0.14.0：把受控试移接进许愿对话

## 一句话

用户不再需要先找到“受控试移”按钮。直接在对话里说“把 C1 往右挪 1mm，看看会不会碰线”，Agent 先给一张**未执行**的提案卡；用户确认后，才在工程副本上移动、跑 DRC、回滚并复跑 DRC。

## 为什么做这一步

v0.13.0 已经有受控试移能力，但它藏在专业工具卡里：用户要先选工程、选 PCB、填位号、填 Δx/Δy，再点按钮。这不符合“许愿式对话”的主线，也不适合新手。

这一版补的是**从一句话到确认卡**的链路：

- 识别“试移 / 移动 / 往右 / 碰线 / DRC”等真实工程意图；
- 解析位号、方向、毫米数、PCB；
- 生成待确认提案，不自动写入；
- 用户确认后才调用 `/api/tools/write-probe`；
- 结果卡显示 before → moved → restored 和三阶段 DRC。

## 实现

### `src/viewer/write-intent.mjs`

- `detectWriteProbeIntent(text)`：
  - 必须同时有“试移/移动/碰线/DRC”类词和位号，避免把“把屏幕移到正面”误判为 PCB 写入。
  - 位号支持 `C1`、`R2`、`U3`、`LED1`；排除 `PCB4`、`ESP32`、`USB` 等非位号词。
  - 支持方向：右/左/上/下，映射到 `+X/-X/+Y/-Y`。
  - 支持显式 `dx=1.5 dy=-0.25`。
  - 支持 `mm / 毫米 / cm / 公分`；没写距离时默认 1mm，仍要用户确认。
  - 单轴 >5mm 不抛异常，生成带 `error` 的阻断提案。
- `buildWriteProbeResponse({ text, state, professional, setup })`：
  - 不调用大模型，`llmUsed:false`。
  - 过滤 `WishEDA Agent Write *` / `WishEDA Write Test *` 这类 Agent 自己生成的副本，避免默认写进旧沙箱。
  - 优先匹配用户话里的工程名，其次优先名字含 `product/产品` 的工程，最后取第一个。
  - 返回 `writeProposal`，`handoff:null`，不触发旧的“专业工具交接卡”。

### `src/viewer/wish-agent.mjs`

`chatWish` 的顺序改为：

1. 先判断 `writeIntent`；
2. 有写意图时调用 `proStatus`，再生成提案并直接返回；
3. 没有写意图才走原来的专业工具交接或大模型场景生成。

因为写意图不依赖模型，所以没接 API 也能生成提案；但真正执行仍要求嘉立创EDA专业版在线。

### `viewer/onboarding.js`

新增 `appendWriteCard()`：

- 标题“受控试移提案”，状态“未执行”；
- 位号 / Δx / Δy 可编辑；
- 工程、PCB 下拉，PCB 列表通过 `/api/tools/pcbs` 读取；
- 按钮：`确认试移（只写副本）`、`取消`、`检测 EDA`；
- 确认前不调用写接口；
- 确认后隐藏表单，只显示摘要、三阶段 DRC、坐标和“源工程未动”；
- 副本路径与问题详情收进 `<details>`，避免窄侧栏把结果截断。

### `src/viewer/pro-write.mjs`

- `moveCode` 增加 `dmt_Project.waitForReady()` + 40 次 PCB 列表轮询，消除冷启动副本 `getAllPcbsInfo()` 为空的风险。
- `moveCode` 按 `base.pcb.name` 定位板，支持 uuid 输入的读阶段结果。
- `probeMove` 增加基线门禁：试移前 DRC 不是 `passed` 时，直接返回 `stage:blocked` / `BASELINE_DRC_NOT_PASSED`，不移动。理由：基线已经失败，无法区分“新问题”和“旧问题”。

## 实测证据

### 对话提案

请求：

```text
把 C1 往右挪 1mm，看看会不会碰线，PCB4
```

返回：

```text
ok: true
llmUsed: false
reply: 我理解为受控试移：C1 Δx 1mm / Δy 0mm（PCB4）。还没动手；确认后我只复制工程副本、移动、跑 DRC、再回滚，源工程不动。
project: WishEDA Product 20261208
params: { ref: C1, dxMm: 1, dyMm: 0, pcb: PCB4 }
```

关键点：返回的是 `writeProposal`，不是 `handoff`；`llmUsed:false`。

### 真实 Chrome 确认链路

脚本：`scripts/write-proposal-ui-test.mjs`

1. 在聊天框输入同一句话；
2. 等待 `.nv-write-card`；
3. 断言状态为“未执行”、确认按钮可用、工程是 `WishEDA Product 20261208`、PCB 是 `PCB4`；
4. 点击“确认试移（只写副本）”；
5. 等待结果。

提案截图：

![对话中的受控试移提案，状态未执行](assets/v0.14.0/write-proposal.png)

结果：

```text
state: 已完成
受控试移 C1 1mm/0mm：移动后 DRC failed（4 条），已回滚，回滚后 DRC passed（0 条）。原工程未动。
DRC：试移前 passed / 0 条；试移后 failed / 4 条；回滚后 passed / 0 条
C1：700.0, -1100.0 mil → 739.4, -1100.0 mil → 700.0, -1100.0 mil
源工程未动
```

结果截图：

![确认后的受控试移结果：4 条 DRC，已回滚](assets/v0.14.0/write-result.png)

### 源工程哈希

脚本在确认前后对源工程 `.eprj3` 做 SHA256：

```text
same: true
hashBefore: f2f5ea5f715b99e28f4662ea251343b9960afe6524a3c8b243acfa4cf18d185e
hashAfter:  f2f5ea5f715b99e28f4662ea251343b9960afe6524a3c8b243acfa4cf18d185e
```

这比“代码说只写副本”更强：源文件字节级未变。

### 测试

`npm test`：**106/106 通过**。

新增 `test/write-intent.test.mjs` 10 个：

- 右移 1mm；
- 左移 0.5mm；
- 下移 2mm；
- 显式 dx/dy；
- 概念移动不命中；
- `PCB4` 不当位号；
- 没写距离默认 1mm；
- 生成提案不执行写入；
- 超过 5mm 阻断；
- 不把 Agent 自己生成的 Write 副本当默认工程。

## 边界

- 只支持**单件、单轴或简单双轴、≤5mm** 的试移；不是自动布局，不是批量改板。
- 自然语言只覆盖有限句式；复杂表达（“往右下 45 度 2mm”以外的组合、多个位号、多个步骤）仍需要卡片里手动改。
- 默认工程选择规则是“用户点名 → product/产品 → 第一个”，不保证每次都是用户想要的项目；卡片里可改。
- 基线 DRC 门禁已写进代码，但当前测试板基线是 `passed`，**未做“基线 failed 时拒绝”的完整 UI 实测**。
- 真正执行仍要求嘉立创EDA专业版在线；未连接时只能生成提案。
- 没有清理 `.staging` 副本与 alive 会话；连续试移会累积。
- DRC 通过不等于可量产；没有打样、上电、热、EMC、跌落测试。

## 复现

```powershell
Set-Location D:\XUYU-AGI\WishEDA
node bin/wisheda.mjs viewer --dir viewer --port 8791
node scripts/write-proposal-ui-test.mjs
```

或直接请求：

```powershell
$body = @{ message = '把 C1 往右挪 1mm，看看会不会碰线，PCB4'; history = @(); state = $null } | ConvertTo-Json -Depth 8
Invoke-RestMethod -Uri 'http://127.0.0.1:8791/api/wish/chat' -Method Post -ContentType 'application/json' -Body $body
```
