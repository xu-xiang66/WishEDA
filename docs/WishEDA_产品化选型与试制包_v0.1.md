# WishEDA 产品化选型与试制包 v0.1

> 版本注记（2026-12-08 后续）：本文是 V1.2 当时的快照，文中“真实 DRC failed / 未写 `.eprj3`”描述的是该版本；后续 V0.2 已把 15 个选型写入 staging 的 `PCB4`，封装落位 DRC `passed`；V0.3 又完成 11 条网络 / 140 段铜箔 / 16 过孔 / 带网络 DRC 0，并导出 Gerber/BOM/坐标/IPC。最新边界见 `docs/WishEDA_原理图连网与PCB布线_v0.1.md` 与 `reports/eda-placement.json`，不要用本文的旧状态覆盖新证据。

> 日期：2026-12-08  
> 定位：V1.2，把“外壳/主体”继续推到“选型 → 3D 包络 → 网表/固件 → 自洽检查 → 分段试制包”。  
> 独立文档，不并入 `D:/path/to\docs` 的 AI 文档。

## 1. 这一版解决什么

用户提出主体后，Agent 不再只做一个空壳，而是按电源、主控、传感、输出、输入、阻容六类给出候选。人在右侧/侧栏打勾，勾选结果同时驱动四层：

1. **3D 层**：每颗器件在板上生成半透明包络盒，进入现有 Three.js 场景，可 X-Ray、剖视、爆炸查看。
2. **电气层**：生成 BOM、网表、GPIO 分配和电源预算。
3. **软件层**：生成 ESP32-C3 MicroPython 固件骨架，引脚来自网表，不手填。
4. **制造层**：通过 14 项自洽检查后，生成分段试制包；任一项失败则只生成 `BLOCKED.md`，不吐加工清单。

一句话：**先让设计自洽，再让文件落地；不是让 LLM 直接吐一张“看起来像 PCB”的图。**

## 2. 真实链路

```text
提出主体（已有 V1.1 外壳）
  → 规则选型目录给出候选与理由
  → 人勾选（关键件可取消，但会触发检查失败）
  → POST /api/product
  → 3D 包络 + BOM + 网表 + 固件 + 检查
  → 全部 PASS：manufacturing/01–04 + product-package.json
  → 任一 FAIL：manufacturing/BLOCKED.md
```

## 3. 代码结构

| 文件 | 职责 |
|---|---|
| `src/product/catalog.mjs` | 15 个候选、封装、尺寸、价格、选型理由、替代组 |
| `src/product/build.mjs` | 选型、BOM、网表、包络、14 项检查、产线包门禁 |
| `src/product/firmware.mjs` | 生成 `config.py` / `main.py` / `sht30.py` / 主机仿真 |
| `src/viewer/server.mjs` | 新增 `POST /api/product` |
| `viewer/index.html` | BOM 勾选面板、3D 包络、检查列表 |
| `bin/wisheda.mjs` | 新增 `wisheda product` 命令 |

## 4. 选型目录

默认推荐 12 类 / 15 个器件，BOM ¥18.30（仅器件，不含 PCB/贴片/外壳加工）：

| 模块 | 默认件 | 关键参数 |
|---|---|---|
| 电源 | USB-C 16Pin、AMS1117-3.3、10uF×2、1uF | 5V/3A 输入，3.3V/800mA |
| 主控 | ESP32-C3-MINI-1 | RISC-V 160MHz，Wi-Fi/BLE5 |
| 传感 | SHT30-DIS | ±0.3°C / ±3%RH，I2C 0x44 |
| 输出 | AO3400、红色 LED、1k | 低边驱动，PWM 可调光 |
| 输入 | 6×6×5 轻触开关 | 内部上拉，按下接地 |
| 阻容 | 4.7k×2（I2C 上拉）、5.1k×2（USB-C CC） | 100kHz~400kHz I2C；受电识别 |

替代组 `env-sensor`：SHT30 / AHT20 / BMP280 三选一。AHT20 更便宜，BMP280 增加气压；同组多选会触发 `CHK-04` 失败。

## 5. 14 项自洽检查

| 编号 | 检查 | 失败后果 |
|---|---|---|
| CHK-01 | 关键模块齐全 | 缺电源/主控/传感/输出/输入/阻容，阻断 |
| CHK-02 | 3.3V 负载裕量 ≤ 80% | 超 LDO 预算，阻断 |
| CHK-03 | 5V→3.3V 压差 ≥ dropout+0.2V | 压差不足，阻断 |
| CHK-04 | 环境传感器恰好 1 个 | 0 个或替代品重复，阻断 |
| CHK-05 | I2C 地址不冲突 | 同地址，阻断 |
| CHK-06 | GPIO 分配不重复 | 引脚冲突，阻断 |
| CHK-07 | 器件包络 ≤ 板面 70% | 板面过挤，阻断 |
| CHK-08 | 器件高度 ≤ 内腔高−1mm，且顶部净空 ≥1mm | 装不进壳，阻断 |
| CHK-09 | 包络在板内、XY 投影无重叠 | 越界/干涉，阻断 |
| CHK-10 | USB-C CC1/CC2 各一颗 5.1k 下拉 | 充电器不识别，阻断 |
| CHK-11 | BOM 位号/封装/单价齐全 | BOM 不完整，阻断 |
| CHK-12 | 固件 PIN_MAP 与网表一致 | 软件硬件对不上，阻断 |
| CHK-13 | 5V 输入电流 ≤ 3A | 超 USB-C 档位，阻断 |
| CHK-14 | 主机仿真 `SIM_OK` | 固件逻辑跑不通，阻断 |

默认结果：**14/14 PASS**。

## 6. 3D 包络约定

- 坐标：`component.position` 是 PCB 原始坐标，x/y 以板中心为基准加偏移，z = 板顶 + 器件高/2。
- 尺寸：`[宽, 深, 高]`，单位 mm；网格是 `BoxGeometry` 半透明包络，不是真实封装 3D。
- 颜色：电源橙、主控蓝、传感绿、输出黄、输入紫、阻容灰。
- 包络由 `viewer/index.html` 的 `addComponentEnvelopes()` 加到 assembly，跟随板/壳居中、X-Ray、剖视、爆炸。
- **边界**：包络用于装配/干涉/高度预检，不等于 EDA 封装模型；真实焊盘/丝印/3D 仍以 `.eprj3` 为准。

## 7. 软件层

生成目录 `viewer/firmware/`：

```text
config.py          引脚、阈值、循环周期
main.py            读 SHT30 → 判断 → 驱动 LED；按键消警
sht30.py           SHT30 最小 I2C 驱动
sim/host_sim.py    不接硬件的三场景仿真
sim/scenario.json  常温 18°C / 高温 31°C / 高温+按键 35°C
README.md          引脚表与边界
```

运行：

```powershell
python firmware/sim/host_sim.py
```

实测输出：

```text
temp=18.00 hum=50.00 led=0
temp=31.00 hum=50.00 led=1
temp=35.00 hum=50.00 led=0
SIM_OK {... "led": [0, 1, 0] ...}
```

固件与硬件共用同一套 `decide_led(temp, button_pressed)` 判断；仿真不是另写一套逻辑。

## 8. 试制包

全部检查通过后生成：

```text
manufacturing/README.md
manufacturing/01-机械加工.md      外壳外形/内腔/壁厚/孔/开窗/材料/公差
manufacturing/02-电气BOM.csv      位号/数量/封装/规格/单价/理由（UTF-8 BOM）
manufacturing/03-网表与固件.md    11 条网表 + GPIO 表 + 固件入口
manufacturing/04-检查与仿真.md    14 项结果 + 仿真原始输出 + 量产门禁
manufacturing/product-package.json 结构化总包
```

有失败时：

```text
manufacturing/BLOCKED.md
manufacturing/product-package.json
```

旧加工清单会按 `.generated.json` 清单清掉，避免“这次失败但上次的 BOM 还在”的误交付。

## 9. 命令与接口

```powershell
# 推荐选型重建（显式恢复默认）
node bin/wisheda.mjs product --out viewer --reset

# 指定勾选
node bin/wisheda.mjs product --out viewer --select usb-c-16p,ams1117-3.3,esp32-c3-mini

# 查看器（含勾选 UI）
node bin/wisheda.mjs viewer --port 4173
```

```http
POST /api/product
Content-Type: application/json

{ "selected": ["usb-c-16p", "ams1117-3.3", "esp32-c3-mini"] }
```

返回 `selectedIds`、`bomSummary`、`checkSummary`、`allPassed`、`manufacturing.status`，并写回 `scene.json`。

## 10. 边界：什么是真的，什么还不是

**已经真实：**

- 板/壳 OBJ 来自嘉立创EDA 真实 3D 导出与 Manifold 参数化几何。
- BOM/网表/固件/检查/试制包均由代码生成，`npm test` 可复现。
- 固件三场景在主机上真实执行，不是截图。
- 取消关键件会真实阻断产线包。

**还不是：**

- 器件包络不是 EDA 封装，尚未逐颗写入 `.eprj3` 原理图/PCB。
- 真实 EDA DRC 仍为 `failed`（`Import Changes / Netlist Error`），不能写成通过。
- 没有上电、热、EMC、跌落测试；没有 Gerber/坐标文件。
- `productionReady` 固定为 `false`，`productionBlockers` 明确列出上述三项。

因此这一版叫 **原型试制包**，不叫“可直接投板/量产”。

## 11. 验收

| 编号 | 验收项 | 结果 | 证据 |
|---|---|---|---|
| PR-01 | 15 个候选、推荐 12 类 | PASS | `src/product/catalog.mjs`；UI 15 个复选框 |
| PR-02 | 勾选后 3D 包络同步 | PASS | `viewer/screenshot-bom.png`；`scene.product.components=12` |
| PR-03 | BOM/网表/固件生成 | PASS | `viewer/manufacturing/02-电气BOM.csv`、`03-网表与固件.md`、`viewer/firmware/` |
| PR-04 | 14 项检查 | PASS | `reports/product-evidence.json`；14/14 |
| PR-05 | 固件主机仿真 | PASS | `SIM_OK`，LED `[0,1,0]` |
| PR-06 | 缺件阻断 | PASS | BOM-02；`BLOCKED.md`，旧 BOM 被清 |
| PR-07 | 替代传感器 | PASS | BOM-03；AHT20 替换 SHT30 仍 14/14 |
| PR-08 | UI 保存勾选 | PASS | CDP 点击后日志：`选型已写入…14/14…试制包已生成` |
| PR-09 | 量产门禁 | 未通过（如实标注） | 真实 DRC/封装落位/实物测试三项 blockers |

## 12. 下一步

1. 把选型结果逐颗写入 `.eprj3`：先做“放置建议 → 临时会话放置 → 读回封装/位号 → 保存前校验”，不直接覆盖当前 PCB。
2. 真实 DRC 修到 pass，再把 `productionReady` 的门禁接上；当前不伪造。
3. 3D 包络换成真实封装 3D（STEP/OBJ），并做板壳干涉与连接器对位。
4. BOM 接真实库存/价格 API；当前价格是估算值。
5. 增加多方案对比（成本/尺寸/功耗）与“为什么选它”的可追溯评分。
