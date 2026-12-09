# WishEDA 开放式设计计划：阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳，USB-C 5V 供电，AHT20 温湿度传感器，3D 打印外壳，预算 50 元

> 阶段：**设计计划（plan-only）**，不是已生成的原理图/PCB，也不是可打样结论。
> 生成时间：2026-12-09T00:34:47.728Z
> 领域：低压 MCU 传感器/控制板（low-voltage-mcu-sensor）

## 1. 目标与规格

- 原始目标：阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳，USB-C 5V 供电，AHT20 温湿度传感器，3D 打印外壳，预算 50 元
- 主控：ESP32-C3-MINI-1
- 供电：USB-C 5V 输入 → AMS1117-3.3 → 3.3V 主轨
- 传感器：AHT20 温湿度传感器
- 输出：AO3400 N-MOSFET、红色 LED 0603
- 联网：WiFi/BLE 由 ESP32-C3 承担
- 外壳：需要 3D 打印外壳/结构检查
- 目标数量：1

## 2. 选件建议（用户可改）

| 组 | 候选 | 状态 | 当前选择 | 说明 |
|---|---|---|---|---|
| 主控 | ESP32-C3-MINI-1 | verified | 是 | 单核 RISC-V、Wi-Fi/BLE、MicroPython 支持好；比 ESP32-S3 便宜，当前传感器节点够用。 |
| 电源 | USB-C 16Pin 母座 | verified | 是 | 5V 输入，放在板边并把开口对到外壳前面；16Pin 比 6Pin 更适合后续加 CC 识别。 |
| 电源 | AMS1117-3.3 LDO | verified | 是 | 5V 降到 3.3V，800mA 对 ESP32-C3 + 传感器 + LED 有足够裕量；比 AMS1117-5.0 更适合本板。 |
| 传感 | SHT30-DIS 温湿度传感器 | verified | 否 | 默认推荐：精度比 AHT20 高，I2C 地址 0x44 不与其它候选冲突；适合做环境节点。 |
| 传感 | AHT20 温湿度传感器 | verified | 是 | 降本替代：比 SHT30 便宜约 4 元，湿度和长期稳定性略低；与 SHT30 二选一。 |
| 传感 | BMP280 气压/温度传感器 | verified | 否 | 需要气压/海拔时选它；只有温度没有湿度，和 SHT30/AHT20 三选一。 |
| 输出 | AO3400 N-MOSFET | verified | 是 | ESP32 GPIO 不能直接灌 LED 电流，用低边 MOSFET 驱动，PWM 调光也留好了。 |
| 输出 | 红色 LED 0603 | verified | 是 | 状态指示；串 1k 限流，20mA 时亮度足够，也不把 LDO 裕量吃满。 |
| 输出 | 5V 有源蜂鸣器 | unverified | 否 | 当前 BOM 有蜂鸣器，但网表把 BZ1 直接接 VBUS/GND，没有 GPIO 驱动/三极管/续流；选它会导致常响或灌流不足。先补驱动块再开放。 |
| 输入 | 6×6×5 轻触开关 | verified | 是 | 本地消警/配网复用键；内部上拉，按下接地，固件里做 20ms 消抖。 |
| 阻容 | 10uF/10V X5R 电容 | verified | 是 | LDO 输入/输出各一颗，压住上电和 Wi-Fi 发射时的电流瞬变。 |
| 阻容 | 1uF/16V X7R 电容 | verified | 是 | ESP32-C3 的 3V3 近端去耦，和 10uF 形成高低频搭配。 |
| 阻容 | 1kΩ 1% 电阻 | verified | 是 | LED 限流：3.3V - 2.0V ≈ 1.3V / 1k ≈ 1.3mA 到 20mA 档，具体亮度可按实测换 220Ω。 |
| 阻容 | 4.7kΩ 1% 电阻 | verified | 是 | I2C SDA/SCL 各一颗上拉到 3.3V；4.7k 对 100kHz~400kHz 都稳妥。 |
| 阻容 | 5.1kΩ 1% 电阻 | verified | 是 | USB-C 作为受电端，CC1/CC2 各一颗 5.1k 下拉，才能让 PD/充电器正常输出 5V。 |
| 未开放 | ESP32-S3 | unverified | 否 | 当前仓库没有 ESP32-S3 的已验证符号、封装、参考原理图、真实落位与 DRC 证据；不能拿“看起来能选”冒充可用。 |
| 未开放 | 两路继电器 | unverified | 否 | 继电器涉及线圈驱动、隔离、安规与市电爬电距离；当前没有验证块，也没有高压测试台。 |
| 未开放 | 锂电池与充电管理 | unverified | 否 | 缺少充电 IC、保护、热设计与电池测试证据；不能作为新手默认电源。 |
| 未开放 | 显示屏/OLED | unverified | 否 | 缺少屏幕排线、背光、EMI 与结构开窗的验证块。 |

> 只能从 `verified` 的块中选；`--select aht20` 这类显式选择会替换同组默认件。未验证块不会静默变成默认件。

## 3. 已选 BOM（估算）

| 位号 | 器件 | 封装 | 数量 | 单价 | 小计 |
|---|---|---|---:|---:|---:|
| J1 | USB-C 16Pin 母座 | SMD-16P | 1 | ¥1.20 | ¥1.20 |
| U1 | AMS1117-3.3 LDO | SOT-223 | 1 | ¥0.35 | ¥0.35 |
| U2 | ESP32-C3-MINI-1 | SMD-53 | 1 | ¥9.50 | ¥9.50 |
| C1, C2 | 10uF/10V X5R 电容 | 0603 | 2 | ¥0.02 | ¥0.04 |
| C3 | 1uF/16V X7R 电容 | 0603 | 1 | ¥0.01 | ¥0.01 |
| U3 | AHT20 温湿度传感器 | DFN-8 3×3 | 1 | ¥2.50 | ¥2.50 |
| Q1 | AO3400 N-MOSFET | SOT-23 | 1 | ¥0.18 | ¥0.18 |
| D1 | 红色 LED 0603 | 0603 | 1 | ¥0.05 | ¥0.05 |
| R1 | 1kΩ 1% 电阻 | 0603 | 1 | ¥0.01 | ¥0.01 |
| R2, R3 | 4.7kΩ 1% 电阻 | 0603 | 2 | ¥0.01 | ¥0.02 |
| R4, R5 | 5.1kΩ 1% 电阻 | 0603 | 2 | ¥0.01 | ¥0.02 |
| SW1 | 6×6×5 轻触开关 | THT 6×6 | 1 | ¥0.12 | ¥0.12 |

**合计：¥14 / 15 个器件 / 12 行 BOM。**
价格是仓库内估算，不是实时立创商城价格；下单前必须按库存和阶梯价复核。

## 4. 网表草案

| 网络 | 端点 | 说明 |
|---|---|---|
| VBUS | J1.VBUS, U1.VI, C1.1 | USB-C 5V 输入 |
| GND | J1.GND, U1.GND, C1.2, C2.2, C3.2, U2.GND, U3.GND, Q1.S, SW1.2, R4.2, R5.2 | 公共地 |
| 3V3 | U1.VO, C2.1, C3.1, U2.3V3, U3.VDD, R2.1, R3.1, R1.1 | LDO 输出，主电源轨 |
| I2C_SDA | U2.GPIO4, U3.SDA, R2.2 | I2C 数据 |
| I2C_SCL | U2.GPIO5, U3.SCL, R3.2 | I2C 时钟 |
| LED_CTRL | U2.GPIO3, Q1.G | GPIO 驱动 MOSFET 栅极 |
| LED_A | R1.2, D1.A | 限流后到 LED 阳极 |
| LED_K | D1.K, Q1.D | LED 阴极到 MOSFET 漏极 |
| BUTTON | U2.GPIO9, SW1.1 | 按键输入，内部上拉 |
| USB_CC1 | J1.CC1, R4.1 | USB-C CC1 5.1k 下拉 |
| USB_CC2 | J1.CC2, R5.1 | USB-C CC2 5.1k 下拉 |

这是**设计计划网表**，尚未写入 EDA；真实落位后必须用 `SCH_Netlist.getNetlist` 读回核对。

## 5. 规划检查

| 检查 | 项目 | 结果 | 说明 |
|---|---|---|---|
| OPEN-01 | 关键块齐全 | pass | 电源、主控、传感、输出、输入与阻容均有已验证块。 |
| OPEN-02 | BOM 结构可用 | pass | 12 行 / 15 个器件，均有位号、封装和单价。 |
| OPEN-03 | 3.3V 负载裕量 | pass | 估算负载 371 mA / LDO 800 mA，占 46.4%；门限 80%。 |
| OPEN-04 | I2C 地址不冲突 | pass | AHT20 温湿度传感器 使用 0x38；同组只选一颗。 |
| OPEN-05 | 网表草案自洽 | pass | 11 条网络 / 40 个端点；重复端点 0 个。 |
| OPEN-06 | GPIO 映射存在 | pass | 已生成 4 组 GPIO 映射；仍需在真实固件与 EDA 引脚坐标中复核。 |
| OPEN-07 | 预算 | pass | BOM 估算 ¥14 / 目标 ¥50。 |
| OPEN-08 | 外壳/装配 | planned | 目标包含外壳；需要 scene.json、板级 bounds 和真实 3D 导出后才能做板壳干涉检查。 |

规划检查全部通过只代表“计划自洽”，不代表电气、热、EMC、安规或可制造性通过。

## 6. EDA 执行计划（尚未执行）

| 步骤 | 动作 | API | 状态 | 说明 |
|---|---|---|---|---|
| EDA-01 | 打开/新建工程并锁定副本 | `lceda-pro open / DMT_Project` | not-run | 不直接改源工程；先复制 staging。 |
| EDA-02 | 放器件、写位号与属性 | `SCH_PrimitiveComponent.create / modify` | not-run | 符号、封装、LCSC 料号必须来自已验证库。 |
| EDA-03 | 按网表连导线 | `SCH_PrimitiveWire.create` | not-run | 导线端点必须与引脚坐标完全一致；网络名要读回复核。 |
| EDA-04 | 读回网表 | `SCH_Netlist.getNetlist("Protel2")` | not-run | 网络数、端点数、重复端点必须与设计计划一致。 |
| EDA-05 | 导入 PCB 变更 | `PCB_Document.importChanges` | not-run | 导入后先确认器件仍在板内。 |
| EDA-06 | 自动布局/布线 | `PCB_Document.startAutoRouting` | not-run | BETA；autoRouting 有 900 秒硬上限，优先用作业模型。 |
| EDA-07 | 带网络 DRC | `PCB_Drc.checkDetailed` | not-run | 以本次真实返回为准，不能沿用旧结论。 |
| EDA-08 | 导出生产资料 | `PCB_ManufactureData.getGerberFile / getBomFile / getPickAndPlaceFile` | not-run | Gerber、BOM、坐标、IPC 必须同板同版本。 |
| EDA-09 | 证据核验 | `wisheda eda-verify` | not-run | 核对哈希、网络、铜箔、过孔、DRC 与交付包。 |

自动布线注意：`PCB_Document.autoRouting()` 当前是 BETA，内部有固定 900 秒硬上限，CLI `--timeout` 不能覆盖；优先用 `startAutoRouting` 作业模型查询进度/取消/读日志。

## 7. 放行门

- 规划：pass
- 原理图：not-run
- PCB：not-run
- DRC：not-run
- 生产资料：not-run
- 量产：no-go

**当前结论：设计计划自洽；原理图/PCB/DRC/生产资料尚未执行，不能宣称可打样或可量产。**

## 8. 未验证/拒绝

- 本次目标未命中未验证块。

## 9. 参考

- [嘉立创EDA专业版用户指南：扩展 API 参考](https://prodocs.lceda.cn/cn/api/reference/pro-api.html)
- [嘉立创EDA专业版用户指南：命令行客户端（原理图放件、连网、PCB 自动布线）](https://prodocs.lceda.cn/cn/api/guide/cli.html)
- [PCB_Document.autoRouting()（BETA，900 秒硬上限）](https://prodocs.easyeda.com/cn/api/reference/pro-api.pcb_document.autorouting.html)
- [PCB_Document.startAutoRouting()（作业模型）](https://prodocs.lceda.cn/cn/api/reference/pro-api.pcb_document.startautorouting.html)
- [SKiDL：用 Python 描述电路、ERC、生成可编辑原理图](https://devbisme.github.io/skidl/)
- [PCBSchemaGen：LLM + 数据手册知识图谱 + 子图同构校验](https://arxiv.org/pdf/2602.00510v1)
- [IoTGen：LLM 驱动的 IoT PCB 生成（分阶段人工确认）](https://dl.acm.org/doi/pdf/10.1145/3745756.3809239)
- [SchGen：面向 PCB 原理图的语义化代码表示](https://arxiv.org/pdf/2605.30345)
