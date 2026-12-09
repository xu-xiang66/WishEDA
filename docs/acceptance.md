# WishEDA 验收表

> 口径：只有能复现的证据才算“通过”；未跑真实工程的项目标注“待实机”。

## 1. 赛事硬性要求

| 编号 | 要求 | 当前状态 | 证据 |
|---|---|---|---|
| A-01 | 赛事期间新立项，非已有成品 | 通过 | 仓库建立于 2026-12-08；`docs/devlog.md` |
| A-02 | 实质接入嘉立创EDA CLI 或 `.eprj3` | 通过 | `.eprj3` 只读解析 + 官方专业版 4.1.126 `doctor` `connected:true` + 真实 DRC |
| A-03 | 具备真实功能，可复现 | 通过（离线 + 真实 DRC + 连网/铜箔 + 生产资料 + 证据核验 + 许愿会话 + 制造交付包） | `npm test` 81/81；`node bin/wisheda.mjs audit ... --drc`；`node bin/wisheda.mjs eda-verify`；`node bin/wisheda.mjs wish ...`；`node bin/wisheda.mjs package ...` |
| A-04 | GitHub 公开仓库 | 通过（公开仓库） | https://github.com/xu-xiang66/WishEDA |
| A-05 | 中文 README | 通过 | `README.md` |
| A-06 | 目标验收表 | 通过 | 本文件 |
| A-07 | 至少 3 个可运行测试 | 通过 | 81 个测试，见第 3 节 |
| A-08 | 演示视频 | 通过 | `viewer/WishEDA_Demo.mp4`（1920×1080 / 30fps / 2 分 45 秒）；发布说明见 `viewer/WishEDA_Demo_发布说明.md` |
| A-09 | 连续开发记录 | 进行中 | `docs/devlog.md` 按日期追加 |
| A-10 | AI Agent 赛道模型实测 | 通过 | `本地临时 OpenAI 兼容模型`；真实 `ask` 2 步；PCB4 DRC passed / 0；见 `docs/model-verification.md` |
| A-11 | 视频统一话题 | 通过（仓库发布说明） | README 与 `viewer/WishEDA_Demo_发布说明.md` 均保留 `#嘉立创EDA AI生态热身赛` |
| A-12 | 开放式设计规划器 | 通过（plan-only） | `wisheda open` 输出 design.json / design.md / bom.csv / checklist.md；9 个 open 测试；不写 EDA |
| A-13 | 移动类目标系统级评估 | 通过（assessment-only） | `wisheda open` 对自动跟随行李架输出 assessment.json / assessment.md；6 个 ASSESS 测试；不生成 BOM/PCB |
| A-14 | 许愿式会话 | 通过（session + plan/assessment/discovery） | `wisheda wish` 分类/建议/决策/门禁；10 个 WISH 测试；改答案旧计划 stale；见 `docs/WishEDA_许愿式智能体_v0.1.md` |
| A-15 | 制造交付包 | 通过（参考产品可人工打样；许愿域/移动域显式阻断） | `wisheda package` 输出 STL/BOM/Gerber/坐标/装配说明/manifest；6 个 PKG 测试；见 `docs/WishEDA_制造交付包_v0.1.md` |

## 2. 产品验收

| 编号 | 验收项 | 通过标准 | 当前状态 |
|---|---|---|---|
| P-01 | 只读体检 | `.eprj3` 可读，输出元件数、文档数、问题列表 | 通过（合成工程） |
| P-02 | 缺封装检查 | 缺封装器件报 high，且只报一次 | 通过 |
| P-03 | BOM 字段检查 | 缺料号/封装/制造商报 medium | 通过 |
| P-04 | 重复位号 | 同文档类型内重复才报；原理图/PCB 同名不误报 | 通过 |
| P-05 | 报告证据 | 每条问题有文件路径、建议 | 通过 |
| P-06 | 报告确定性 | 同一输入两次输出一致（除时间） | 通过 |
| P-07 | 写操作默认拒绝 | 无 `--allow-write` 时写工具不执行 | 通过 |
| P-08 | 写操作显式放行 | 有 `--allow-write` 时写工具执行 | 通过 |
| P-09 | 真实 DRC | 调 CLI 跑 DRC 并保留原始结果 | 通过（烟测工程 `failed`，1 条 Import Changes；产品板 `PCB4` `passed` / 0，见本次回归） |
| P-10 | 真实改版读回 | before/after 值一致 | 通过（C1 2.2nF → 2.4nF 读回；元数据不一致已告警） |
| P-11 | 交付包核对 | BOM/坐标/Gerber 位号对齐 | 通过（真实工程已导出 Gerber/BOM/坐标/IPC；`handoff` 可复核） |
| P-12 | 选型与 3D 包络 | 15 个候选、12 个默认件，勾选后 3D 同步 | 通过（`screenshot-bom.png`；`scene.product.components=12`） |
| P-13 | BOM/网表/固件 | BOM 12 行、网表 11 条、固件可运行 | 通过（`viewer/manufacturing`、`viewer/firmware`） |
| P-14 | 14 项自洽检查 | 默认 14/14；缺关键件阻断 | 通过（`reports/product-evidence.json`；BOM-01/02） |
| P-15 | 固件仿真 | 三场景 `SIM_OK`，LED `[0,1,0]` | 通过（`python firmware/sim/host_sim.py`） |
| P-16 | 量产门禁 | 不伪造 DRC；明确 `productionReady=false` | 通过（`productionBlockers` 三项；`reports/production-release.json` 记录 ordered/panelization/physical 均 false） |
| P-17 | 目标→设计计划 | 能从目标生成选件、BOM、网表草案、检查与 EDA 计划；未验证块明确拒绝 | 通过（`wisheda open`；OPEN-01–09；`docs/WishEDA_开放式设计_v0.1.md`） |
| P-18 | 计划/实物边界 | `schematic/pcb/drc/manufacturing=not-run`，`production=no-go` | 通过（design.json 放行门；不生成 `.eprj3`） |
| P-19 | 移动类目标先评估 | 不能把移动平台误判成温湿度计；输出缺口/风险/测试矩阵，不生成 BOM/PCB | 通过（ASSESS-01–06；`assessment.json` / `assessment.md`） |
| P-20 | 许愿会话可续跑 | 分类/建议/决策可见；改答案后旧计划 stale；移动/未知域不生成 BOM；EDA 三门始终 not-run | 通过（WISH-01–10；`wish.json` / `wish.md`；`plan/`） |
| P-21 | 制造交付包 | 参考产品：STL/BOM/Gerber/坐标/装配说明齐套，15/15 位号，verify PASS；许愿域缺 EDA 时 blocked；移动域拒绝打包 | 通过（PKG-01–06；`handoff/product-v1`；`reports/v0.7.0-*`） |

## 3. 测试清单与最近结果

命令：

```bash
npm test
```

最近一次：

```text
tests 81
pass 81
fail 0
```

| 用例 | 文件 | 断言 |
|---|---|---|
| TC-01 | `test/eprj3-reader.test.mjs` | 文档统计、元件去重、records 8 / components 4 |
| TC-01b | `test/eprj3-reader.test.mjs` | 裸 JSON、双竖线分隔、坏行 |
| TC-02 | `test/rules.test.mjs` | DFM012=1 high；DFM013=2 medium；DFM020=0；DFM010=0 |
| TC-03 | `test/report.test.mjs` | 固定章节、证据、验收表、确定性 |
| TC-04 | `test/mcp-client.test.mjs` | initialize/list/call/未知工具 |
| TC-04b | `test/mcp-client.test.mjs` | 命令不存在时明确失败，不产生未捕获 ENOENT |
| TC-05 | `test/cli.test.mjs` | doctor/open/invoke 契约 |
| TC-05c | `test/cli.test.mjs` | CLI 不存在时 doctor 不得误报 connected |
| TC-06 | `test/agent-loop.test.mjs` | 只读工具循环收敛 |
| TC-06b | `test/agent-loop.test.mjs` | 写工具默认拒绝 |
| TC-06c | `test/agent-loop.test.mjs` | 写工具显式放行 |
| TC-07 | `test/drc.test.mjs` | 假 CLI 返回结构化 DRC |
| TC-07b | `test/drc.test.mjs` | 工程目录解析到 `.eprj3` 索引 |
| TC-08 | `test/eco.test.mjs` | 改值、读回、元数据告警 |
| TC-09 | `test/handoff.test.mjs` | 缺 Gerber/BOM/坐标时给阻断项 |
| TC-09b | `test/handoff.test.mjs` | 真实 Gerber ZIP + BOM/坐标 xlsx 可核对位号，结论齐套 |
| CAD-01 | `test/cad.test.mjs` | 首句解析壁厚/间隙/高度/支撑柱/散热孔/接口 |
| CAD-02 | `test/cad.test.mjs` | 缺板级包围盒拒绝，不猜尺寸 |
| CAD-03 | `test/cad.test.mjs` | Manifold 抽壳体积/包围盒/三角形读回 |
| CAD-04 | `test/cad.test.mjs` | OBJ 的 v/f 面数与内核统计一致 |
| CAD-05 | `test/cad.test.mjs` | OBJ/MTL 落盘 |
| CAD-06 | `test/cad.test.mjs` | applyWish 更新 scene.models 与 model-plan |
| CAD-07 | `test/cad.test.mjs` | 第二句只改 wall，其余参数保留 |
| CAD-08 | `test/cad.test.mjs` | 多加散热孔后撤销，回到上一版 |
| CAD-09 | `test/cad.test.mjs` | 去掉 USB 口；重新开始回默认 |
| CAD-10 | `test/cad.test.mjs` | 没有上一步时撤销明确失败 |
| CAD-11 | `test/cad.test.mjs` | 不支持的许愿返回 noop + warning，不静默成功 |
| CAD-12 | `test/cad.test.mjs` | 移动口位不会被误解成新建 USB 口 |
| BOM-01 | `test/product.test.mjs` | 推荐选型 14/14；固件 `SIM_OK`；试制包 8 个文件 |
| BOM-02 | `test/product.test.mjs` | 缺关键件阻断；旧 BOM 被清；`BLOCKED.md` 存在 |
| BOM-03 | `test/product.test.mjs` | AHT20 替换 SHT30 仍 14/14；网表同步 |
| BOM-04 | `test/product.test.mjs` | 缺主控可解释失败；产线包阻断 |
| BOM-05 | `test/product.test.mjs` | EDA 证据接入产品态；未连网不放开量产 |
| BOM-06 | `test/product.test.mjs` | 无 EDA 证据写“未完成”，不冒充落位 |
| BOM-07 | `test/product.test.mjs` | 网表端点唯一；`R1.2` 只在 `LED_A` |
| BOM-08 | `test/product.test.mjs` | 蜂鸣器无驱动时拒绝生成产线包，不写出常响 BZ1 |
| EDA-V10 | `test/eda-placement.test.mjs` | 落位+连网+铜箔+Gerber/BOM/坐标/IPC 哈希全对 |
| EDA-V11–V15 | `test/eda-placement.test.mjs` | Gerber/BOM/坐标/IPC 指纹；`engineeringRelease` 不越权 |
| EDA-T02 | `test/eda-placement.test.mjs` | 文件被改，哈希不符必须失败 |
| EDA-T03 | `test/eda-placement.test.mjs` | 证据缺失，明确失败 |
| EDA-T04 | `test/eda-placement.test.mjs` | Gerber 缺失，制造证据链失败 |
| 3D-07 | `test/viewer.test.mjs` | `POST /api/product` 把勾选数组交给构建器 |
| OPEN-01 | `test/open.test.mjs` | 默认目标生成 12 行 / 15 器件 / ¥18.30；规划通过，EDA 未执行 |
| OPEN-02 | `test/open.test.mjs` | AHT20 替换 SHT30，BOM ¥14.00，I2C 检查通过 |
| OPEN-03 | `test/open.test.mjs` | ESP32-S3 明确拒绝，不静默改回 C3 |
| OPEN-04 | `test/open.test.mjs` | 两路继电器明确拒绝，不返回空 warnings 的 noop |
| OPEN-05 | `test/open.test.mjs` | 220V 市电拒绝，不生成高压板 |
| OPEN-06 | `test/open.test.mjs` | 未知元件列出可用 id，不写设计目录 |
| OPEN-07 | `test/open.test.mjs` | 同组替代件冲突报错 |
| OPEN-08 | `test/open.test.mjs` | BOM 超预算时规划失败，不进入 EDA |
| OPEN-09 | `test/open.test.mjs` | 蜂鸣器明确拒绝；BZ1 直连 VBUS/GND 的常响风险不进入网表 |
| ASSESS-01 | `test/assess.test.mjs` | 自动跟随行李架识别为移动平台，不误判成温湿度计；不写 design/BOM |
| ASSESS-02 | `test/assess.test.mjs` | 缺口覆盖机械/驱动/电池/跟随/避障/遥控/安全；悬空为 blocker |
| ASSESS-03 | `test/assess.test.mjs` | 空目录可直接评估，不依赖 scene.json |
| ASSESS-04 | `test/assess.test.mjs` | 普通温湿度目标仍走原规划器 |
| ASSESS-05 | `test/assess.test.mjs` | 只提电池、无移动语境时仍走原 UNVERIFIED_BLOCK |
| ASSESS-06 | `test/assess.test.mjs` | 旧 BOM 目录拒绝混用，不删除旧文件 |
| WISH-01 | `test/wish.test.mjs` | 低电压目标建会话、给出默认值、不先生成 BOM |
| WISH-02 | `test/wish.test.mjs` | 多轮回答 AHT20 + 预算 50 后生成设计计划，BOM ¥14 |
| WISH-03 | `test/wish.test.mjs` | 移动平台只生成系统评估，7 个缺失子系统，production=no-go |
| WISH-04 | `test/wish.test.mjs` | 未知域“桌面机械臂”只出发现报告，不生成 BOM |
| WISH-05 | `test/wish.test.mjs` | 低电压目标选锂电池被 UNVERIFIED_POWER 拒绝 |
| WISH-06 | `test/wish.test.mjs` | 同目录重复 start 返回 SESSION_EXISTS |
| WISH-07 | `test/wish.test.mjs` | 非法答案返回 INVALID_ANSWER，不静默吞掉 |
| WISH-08 | `test/wish.test.mjs` | 计划后改答案，旧计划标记 stale |
| WISH-09 | `test/wish.test.mjs` | 移动平台记录载重/场景/遥控/台架门，评估仍 no-go |
| WISH-10 | `test/wish.test.mjs` | 旧计划改电池，旧 BOM 进入 supersededArtifacts，不冒充当前设计 |

### 3.1 2026-12-09 回归修复

| 项 | 修复 | 证据 |
|---|---|---|
| CLI 误报 | `doctor` 只在 CLI 执行成功且 `value.connected === true` 时返回 `connected:true` | TC-05c；无 CLI 实跑 |
| MCP 崩溃 | `spawn` 的 `error` 事件会拒绝 pending，`mcp-tools` / `ask` 返回可读错误 | TC-04b；无 CLI 实跑 |
| 许愿静默 | `applyWish` 的 `noop` 分支保留 `warnings`；“移动 USB 口”不再被当成新建口 | CAD-11 / CAD-12 |
| 3D 新目录 | `3d --out` 自动补 `index.html` / `vendor` | 本次临时目录实跑 |

真机回归：

```text
node bin/wisheda.mjs doctor
  connected: true / bridge 4.1.126.e878aa07

node bin/wisheda.mjs drc ".staging/WishEDA Product 20261208" --pcb PCB4
  DRC：passed，0 条

node bin/wisheda.mjs eda-verify
  EDA-V01–V15：PASS

node bin/wisheda.mjs handoff ".staging/WishEDA Product 20261208" --dir viewer/manufacturing
  Gerber 1 / BOM 2 / 坐标 1，齐套
```

### 3.2 2026-12-09 移动跟随行李架实测

| 项 | 结果 | 证据 |
|---|---|---|
| 目标 | 自动跟随行李架，换轮子 + 电池/控制模块 + 避障 + 遥控 + 悬空障碍 + 冗余干扰 | `docs/examples/follow-cart-assessment/assessment.md` |
| v0.4 行为 | 误判成温湿度计，只报电池 `UNVERIFIED_BLOCK` | 修复前实跑记录，见 `docs/retrospective-v0.5.0.md` |
| v0.5 行为 | 识别为 `mobile-follow-cart`，返回 `OUT_OF_VERIFIED_DOMAIN`，退出码 2 | `assessment.json` / `assessment.md` |
| 是否生成 BOM/PCB | 否；不写 `design.json`、`bom.csv`、`.eprj3` | 输出目录只有 assessment 两个文件 |
| 缺口 | 机械、驱动/制动、电池/BMS、跟随、避障/悬空、遥控/急停、功能安全 | assessment 的 `missingSubsystems` |
| 悬空障碍 | 列为 RISK-01 blocker 与 T-04 P0 验收项 | assessment 的风险/测试矩阵 |
| 测试 | `npm test` 81/81 | ASSESS-01–06 |
| 运行记录 | 测试、CLI 与旧证据链原始输出已存档 | `reports/v0.5.0-test.txt`、`reports/v0.5.0-follow-cart-cli.txt`、`reports/v0.5.0-eda-verify.txt` |

### 3.3 2026-12-09 许愿式会话实测

| 项 | 结果 | 证据 |
|---|---|---|
| 低电压目标 | `阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳` → `low-voltage-mcu-sensor`，初始只给建议 | `docs/examples/wish-low-voltage/wish.md` |
| 多轮回答 | `W-02=aht20`、`W-04=50` 后生成设计计划，BOM 12 行 / 15 器件 / ¥14 | `docs/examples/wish-low-voltage/plan/design.json`、`bom.csv` |
| 移动平台 | 完整行李架句 → `mobile-follow-cart`，7 个缺失子系统，`OUT_OF_VERIFIED_DOMAIN / no-go`，退出码 2 | `docs/examples/wish-mobile/plan/assessment.json` |
| 未知域 | `桌面机械臂` → `unknown`，只生成 `discovery.json` / `discovery.md` | 单次 CLI 实跑；测试 WISH-04 |
| 电池门 | `W-01=battery` → `UNVERIFIED_POWER`，不写 design/BOM | 测试 WISH-05 |
| 计划 stale | 改答案后 `planStale=true`；旧 BOM 进 `supersededArtifacts` | 测试 WISH-08 / WISH-10 |
| 测试 | `npm test` 81/81 | WISH-01–10 |
| 边界 | 未接大模型 API；未生成新 PCB/DRC/Gerber；G3–G5 仍 not-run；旧 EDA 证据复核 PASS，但不算 v0.6 新产物 | `reports/v0.6.0-eda-verify.txt`（15/15 PASS；`physicalTested=false`） |

### 3.3.1 真实命令行记录

- `reports/v0.6.0-test.txt`
- `reports/v0.6.0-wish-low-voltage.txt`
- `reports/v0.6.0-wish-mobile.txt`
- `reports/v0.6.0-eda-verify.txt`（v0.3 旧证据复核，不是 v0.6 新生成）

### 3.4 2026-12-09 制造交付包实测（v0.7.0）

| 项 | 结果 | 证据 |
|---|---|---|
| 参考产品包 | `ready-for-prototype-order`；15 个位号；BOM 12 行；CPL 15 行；STL 2180 三角面 | `dist/handoff-final/manifest.json` |
| 生产文件 | Gerber/BOM/CPL/IPC 齐套；LCSC 15/15 | `dist/handoff-final/jlc/` |
| 哈希校验 | 44 个记录文件；VERIFY-01–05 PASS | `dist/handoff-final/verification.json` |
| 人工确认 | `confirmed-manual-submit`；`autoSubmitted=false`；`manualUploadRequired=true` | `dist/handoff-final/submit/SUBMIT-INTENT.json` |
| 许愿低电压包 | `blocked`；15 位号；LCSC 0/15；试装 STL 2180 面；缺 Gerber/坐标/DRC | `dist/wish-session/handoff/manifest.json` |
| 移动平台 | `PACKAGE_DOMAIN_NOT_READY`；不创建 handoff | `reports/v0.7.0-handoff-mobile.txt` |
| 检查项 | 参考产品 11 pass / 0 fail / 2 not-run；许愿包 7 pass / 2 fail / 4 not-run | `manifest.json` |
| 测试 | `npm test` 81/81 | `dist/v0.7.0-test.txt` |
| 运行记录 | 产品包、校验、确认门、许愿包原始输出 | `reports/v0.7.0-handoff-product.txt`、`v0.7.0-handoff-verify.txt`、`v0.7.0-handoff-confirm.txt`、`v0.7.0-handoff-wish.txt` |
| 边界 | 未下单/未付款/未拼板/未实物测试；`productionReady=false` | `manifest.json`、`JLC-ORDER.md` |

## 4. 实机接入验收（已完成/待补）

已完成：

1. 官方专业版 4.1.126 安装，`lceda-pro --help` 可用。
2. 真实工程 `WishEDA Smoke 20261208` 已落盘，含 C1（0402 / FH 风华 / C1523）。
3. `doctor` 返回 `connected:true`、`bridgeVersion:4.1.126.e878aa07`。
4. 真实 MCP 工具 3 个：`lceda-pro.help`、`lceda-pro.discover`、`lceda-pro.call`。
5. 只读体检与真实工程对比：原理图 2 / PCB 2 / 面板 1，元件 1，解析告警 0。
6. 真实 DRC 已跑：`state: failed`、1 条 `Import Changes / Netlist Error`；原始结果在 `reports/real-smoke-drc.json`，报告在 `reports/real-smoke-report.md`。
7. 真实 ECO 已跑：C1 `Value` 2.2nF → 2.4nF 读回；LCSC 料号/描述/数据手册仍指向旧值，已作为告警写入 `reports/real-eco.json`。
8. 交付核对器已实现：`handoff` 扫描 Gerber/钻孔、BOM、坐标文件，按工程位号找缺项；合成工程正确报 3 个缺项。
9. EDA 封装落位已跑：staging 副本 `WishEDA Product V1` / `Schematic4` / `PCB4`，15 个立创编号器件，板框 60.96×40.64 mm，真实 DRC `passed` / 0 violations；3D ZIP 686,865 B，OBJ 12,195 顶点 / 21,586 面；见 `reports/eda-placement.json`。
10. 原理图连网已跑：`Schematic4` 40 条带网络名短桩，`Protel2` 网表复读 11 条网络 / 40 端点；`Import Changes` 导入 PCB4。
11. PCB 铜箔已布：两轮自动布线后 140 段铜箔 / 16 过孔 / 11 条网络；带网络 DRC `passed` / 0 violations；`PCB4.epcb2` 539,127 B / SHA256 `E00B503E…`。
12. 真实生产资料已导出：Gerber ZIP 29,273 B、BOM xlsx 7,719 B、坐标 xlsx 8,519 B、IPC-D-356A 13,002 B；哈希与条目见 `reports/eda-placement.json` 与 `viewer/manufacturing/05-EDA生产资料.md`。
13. 真实交付包 handoff：`reports/real-handoff.md`，Gerber 1 / BOM 2 / 坐标 1，15 个位号全匹配，结论齐套；`reports/production-release.json` 软件门禁全 true，ordered/panelization/physical 全 false。

待补：

1. 打样下单、拼板与嘉立创工艺复核；实物上电/热/EMC/跌落测试。
2. 烟测工程 `WishEDA Smoke 20261208` 仍为 `failed`，与产品板 `PCB4` 的 `passed` 分开表述。
3. 把“只改 Value”升级为“换料号/换封装”的完整 ECO 语义，或明确限制为“参数值变更 + 人工换料确认”。

每一步的输出放到 `reports/real-<日期>/`，并在 `docs/devlog.md` 追加记录。

## 5. 不能宣称的内容

- 不能说“烟测工程已通过 DRC”：烟测工程 `WishEDA Smoke 20261208` 仍是 `failed`。
- 不能说“已经可以量产”：产品板 `PCB4` 的连网/铜箔/带网络 DRC 已 `passed`，Gerber/BOM/坐标/IPC 已导出，但未下单打样、未做拼板与嘉立创工艺复核、未做实物上电/热/EMC/跌落测试，`productionReady=false`。
- 不能说“已改版”，除非有读回值。
- 不能用合成 fixture 的结果代表真实工程。
- 不能把“已安装专业版”说成“所有场景都已接入”。
- 不能把 3D 设计稿说成“已实现”：V0 只读查看与 V1.1 增量外壳已跑通，但 V0 的真实导出仍依赖临时会话准备板框/器件；V1.1 仍是规则解析，已有参数状态/历史栈/撤销，但不是完整 B-rep 特征树，不能单独选中某个孔改坐标；见 `docs/WishEDA_3D协同建模_v0.1.md`。

## 6. 3D 方向（v0.3.0 演示已包含）

| 编号 | 验收项 | 当前状态 |
|---|---|---|
| 3D-00 | 术语定名：对话式参数化建模 / 3D 剖视，不是多人协同 | 设计稿完成 |
| 3D-01 | 只读 3D 板视图（板框/层叠/器件） | V0 通过（真实 `get3DFile` 导出；临时会话准备板框/器件） |
| 3D-02 | X-Ray 半透明与剖切平面 | V0 通过（X/Y/Z + 偏移；截图 `screenshot-assembly-xray.png`） |
| 3D-03 | 对话式盒子/抽壳/孔/倒角 | V1.1 原型部分通过：CLI 与 viewer `/api/model` 均能抽壳/支撑柱/圆孔/矩形接口；圆角未实现 |
| 3D-04 | 改尺寸后特征保持、读回/校验 | 通过：`model-state.json` 历史栈；第二句只改指定参数，其余保留；撤销回到上一版 |
| 3D-05 | 一句一句增量许愿 | 通过：连续 3 句 + 撤销；页面原地更新、日志保留；`screenshot-incremental.png` |
| 3D-06 | 板壳干涉检查 | 未实现（V2） |

> 3D 已作为 v0.3.0 演示的一部分展示；它不改变“未打样、未实物测试、productionReady=false”的量产门禁。





## 7. EDA 封装落位（v0.2 预览）

| 编号 | 验收项 | 当前状态 |
|---|---|---|
| EDA-01 | 独立产品板，不动源工程 | 通过：staging 副本 `WishEDA Product V1` |
| EDA-02 | 15 个选型落成真实符号/封装 | 通过：立创编号精确反查；见 `reports/eda-placement.json` |
| EDA-03 | 板框 60.96 × 40.64 mm | 通过：2400 × 1600 EDA 单位 |
| EDA-04 | 原理图/PCB 元件一致，Import Changes 消失 | 通过：DRC 0 violations |
| EDA-05 | 真实 3D 可导出/可查看 | 通过：`viewer/product-v1.zip`、`viewer/screenshot-product-v1.png` |
| EDA-06 | 网络连接与可投板 | 通过（软件层面）：11 条网络 / 140 段铜箔 / 16 过孔 / 带网络 DRC 0；未打样、未实物测试 |
| EDA-07 | 证据链可独立核验 | 通过：`wisheda eda-verify` 复核 15 器件 / DRC pass / 连网 / 铜箔 / Gerber/BOM/坐标/IPC 哈希；篡改或缺失即失败 |
| EDA-08 | 真实生产资料导出 | 通过：Gerber ZIP / BOM xlsx / 坐标 xlsx / IPC-D-356A 均由嘉立创 EDA 导出，路径与哈希见 `05-EDA生产资料.md` |
| EDA-09 | 带网络 DRC | 通过：11 条网络、140 段铜箔、16 过孔，`state=passed`、`totalCount=0` |
| EDA-10 | 量产门禁不越权 | 通过：`engineeringRelease=true`、`physicalTested=false`、`productionReady=false`，三条阻断项 |

> 设计、边界与复现步骤：`docs/WishEDA_EDA封装落位_v0.1.md`。



## 8. 新手安装与引导（v0.8.0）

| 编号 | 验收项 | 当前状态 |
|---|---|---|
| A-16 | 下载 Portable 包后能安装到桌面 | 通过：`install.ps1` 复制到桌面、创建 `WishEDA.lnk`；实测 `/health` 200 |
| A-17 | 首次打开有欢迎引导页 | 通过：`01-welcome.png`；说明“辅助设计不是自动量产” |
| A-18 | API 选填 + 获取入口 + 测试/跳过 | 通过：6 家卡片；本地 11434 未启动时中文报错；跳过可进主界面 |
| A-19 | 进入主界面打招呼 + 导览 | 通过：`04-hello.png`、`05–07-tour-*.png` |
| A-20 | 问“想做什么物件”并走完问答 | 通过：5 个问题、全推荐值、设计计划 12 行/15 件/¥18.30 |
| A-21 | 自定义目标交付包不伪造 | 通过：`blocked`，7 通过/2 失败/4 未跑；有下载/装配说明，无人工确认按钮 |
| A-22 | 已验证样板可人工打样 | 通过：`ready-for-prototype-order`；仓库版 11 通过/0 失败/2 未跑；安装版 10 通过/0 失败/2 未跑/1 警告（EDA 源快照不随便携包） |
| A-23 | 人工确认不自动下单 | 通过：`SUBMIT-INTENT.json` 的 `confirmedByUser=true`、`autoSubmitted=false` |
| A-24 | API Key 不泄露 | 通过：SETUP-01/03；静态服务器 403；包内敏感扫描 PKG-09 |
| A-25 | 真实浏览器全流程无脚本异常 | 通过：`hardErrors=[]`，3D canvas=true，13 张截图 |
| A-26 | 全量测试 | 通过：84/84 |

不能宣称：任意目标自动出 PCB/Gerber；已量产；安装包无需 Node 运行时。

详细复现：`docs/onboarding-v0.8.0.md`、`docs/retrospective-v0.8.0.md`。

## 9. 许愿画布（v0.9.0）

| 编号 | 验收项 | 当前状态 |
|---|---|---|
| A-27 | 主界面初始为空白工作台 | 通过：`blank_canvas.empty=true`，`briefHidden=true`，`bomHidden=true` |
| A-28 | 说目标后才出现第一版概念包络 | 通过：温湿度目标 90×60×30 mm；机器人 220×180×210 mm / 11 模块 |
| A-29 | 解析卡显示听到/解析/已知/待确认/包络 | 通过：`#wishBrief` 五项均有内容 |
| A-30 | 一次只问一题 | 通过：`qCount=1` |
| A-31 | 选项只预览，确认才写入 | 通过：点“外部 5V”后仍第 1 题，变化卡 `+ DC 输入`；确认后第 2 题 |
| A-32 | 变化卡显示 `+ / - / ~` | 通过：`+ DC 输入`、`~ 电源接口`；确认后保留 |
| A-33 | 完整样板必须显式加载 | 通过：初始无 OBJ；点“看完整样板”后才加载 |
| A-34 | 返回空白画布 | 通过：`back_to_blank.empty=true` |
| A-35 | 机器人目标不伪造 PCB/BOM | 通过：只出概念与问题，交付包仍不生成 |
| A-36 | 真实浏览器无脚本异常 | 通过：`hardErrors=[]`，18 张截图 |
| A-37 | 全量测试 | 通过：84/84 |

不能宣称：概念包络是 CAD/STL/可制造结构；机器人可打样；自动下单。

详细复现：`docs/onboarding-v0.9.0.md`、`docs/retrospective-v0.9.0.md`。

