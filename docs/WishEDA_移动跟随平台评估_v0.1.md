# WishEDA 移动跟随平台评估 v0.1

> 目标：验证“新手一句许愿 → 自动跟随行李架”能否直接产出可制造包；如果不能，把缺口变成可执行路线，而不是硬凑 BOM。

## 1. 实测目标

```text
自动跟随行李架，不需要设计行李箱，只需要替换轮子，往里面添加控制模块电池，再加一个自动避障跟踪功能（注意检查悬空障碍规避风险能力），能做到自动跟随行人手里这个遥控器钥匙（能控制前后左右远近）的能力，注意冗余设计验证各种干扰能否实现，走哪里就跟到哪里。
```

复现：

```powershell
node bin/wisheda.mjs open "自动跟随行李架，不需要设计行李箱，只需要替换轮子，往里面添加控制模块电池，再加一个自动避障跟踪功能（注意检查悬空障碍规避风险能力），能做到自动跟随行人手里这个遥控器钥匙（能控制前后左右远近）的能力，注意冗余设计验证各种干扰能否实现，走哪里就跟到哪里" --out docs/examples/follow-cart-assessment
```

实测输出（退出码 2，预期）：

```text
目标评估：自动跟随载物平台（行李架/行李箱改装）
结论：现在不能产出可制造包（OUT_OF_VERIFIED_DOMAIN / no-go）
已保存：.../assessment.md、assessment.json
必须补齐：机械承载与轮组改装 / 驱动与制动 / 电池、配电与 BMS / 跟随定位 / 避障与悬空障碍检测 / 遥控、急停与遥测 / 功能安全、冗余与验证
关键风险：悬空/低矮障碍漏检；跟随目标丢失或多径漂移；单侧驱动/制动失效导致偏转
```

## 2. v0.4.0 暴露的真实缺陷

v0.4.0 的 `open` 只有“低压 MCU 传感器/控制板”一个域。面对上面的目标：

1. 它把“自动跟随行李架、轮子、避障、遥控”忽略了，默认解析成 `sht30` 温湿度计；
2. 只因为句子里有“电池”，返回 `UNVERIFIED_BLOCK`，看起来像“只差一块电池”；
3. 如果句子里没有“电池”，它会生成一份 12 行 BOM 的温湿度计计划，这是**静默误分类**，比明确拒绝更危险；
4. 它没有能力表达“驱动、制动、跟随、悬空障碍、遥控、功能安全”这些系统级缺口。

v0.5.0 修复的是第 1–4 条：先做产品类识别，再决定是“设计计划”还是“系统级缺口评估”。

## 3. 识别规则

`src/open/assess.mjs` 用确定性规则识别移动类目标，不依赖 LLM：

- 强烈信号：自动跟随、跟随行人、随行、走哪里跟到哪里；
- 平台信号：行李架、行李箱、小车、底盘、载物、机器人；
- 功能信号：轮子/轮毂/电机/驱动/差速/刹车，避障/雷达/深度/视觉，遥控/钥匙/前后左右/远近，电池/续航/BMS；
- 组合条件：平台 + 跟随/驱动/避障/遥控，或跟随 + 平台/驱动。

只提“电池”但没有移动语境时，仍走原来的 `UNVERIFIED_BLOCK`，不会误判成移动平台。

## 4. 评估输出

`assessment.json` 的 schema 是 `wisheda.open-assessment.v1`，包含：

- `productClass`：`mobile-follow-cart`；
- `verdict`：`OUT_OF_VERIFIED_DOMAIN`、`canProduceNow=false`、`production=no-go`、`maturity=concept/architecture`；
- `requiredSubsystems`：机械、驱动/制动、电池/BMS、主控/实时控制、跟随、避障/悬空、遥控/急停、功能安全；
- `missingSubsystems`：当前仓库没有验证块的子系统；
- `referenceArchitecture`：候选架构，明确标注“不是 BOM”；
- `risks`：8 条，其中悬空障碍、跟随丢失、单侧驱动失效、电池滥用、遥控干扰、人机共融为 blocker；
- `redundancy`：双通道急停、异质传感器互证、心跳/看门狗、失效制动、电源保护链、黑匣子；
- `testPlan`：T-01–T-10，覆盖制动、单侧失效、跟随丢失、悬空/低矮障碍、地面通过性、无线共存、电池滥用、机械疲劳、人机共融、遥控；
- `phases`：P0 需求/安全门 → P1 台架 → P2 跟随/遥控 → P3 避障/悬空 → P4 系统冗余 → P5 EDA；
- `userChoices`：载重/速度、场景、遥控安全策略、电池电压、预算；
- `hardBoundary`：不是 BOM、不是原理图、不是 PCB、不是可打样/可量产结论。

## 5. 关键工程判断

### 5.1 悬空障碍不能靠单层 2D 雷达

地面 2D 雷达/朝地超声波只覆盖一个高度。桌沿、横梁、悬挂线缆、玻璃/镜面、低矮障碍需要 3D 深度/点云或多高度传感；接触式保险杠是最后兜底，不是“可选件”。

参考资料：

- Clemson 的主动 3D 传感器工作测试了多高度障碍、悬挂线缆、镜面/低反射场景；
- 蓝芯的 3D 视觉避障说明明确把“悬空障碍/低矮障碍/凹坑”作为目标；
- arXiv 2512.13561 指出常规 LiDAR/超声对机器人底部附近的小物体存在盲区，需要近场感知。

### 5.2 跟随不能只靠一种无线

UWB 在人群遮挡、金属行李架多径、玻璃反射下会跳点；视觉会被逆光和遮挡影响。需要 UWB + IMU/视觉互证、丢失超时停车、重捕获策略。单靠“手机蓝牙 RSSI”不适合作为载物平台的安全输入。

### 5.3 差速双电机不是天然冗余

单侧驱动失效会让车原地偏转。冗余要落在“失效检测 + 制动 + 独立急停切主电源”，而不是“有两个电机”这句话上。

### 5.4 新手默认安全策略

遥控钥匙默认“失能开关（松手即停）”，物理急停独立于 MCU；任何失联、低电、传感器矛盾都进入停车，不允许保持最后速度。

## 6. 边界

- 本评估不生成 BOM、原理图、PCB、DRC、Gerber；
- 不把候选架构当采购清单；
- 不把“能识别目标”说成“能生产产品”；
- 不把“通过台架”说成“任何场景都不会撞”；
- 如果 `--out` 目录已有 `design.json` / `bom.csv`，拒绝混用（`OUT_DIR_HAS_STALE_DESIGN`），不删除旧文件；
- 真正进入 EDA 的前置条件是 P1–P4 的块验证通过，而不是评估文档写完。

## 7. 参考

- [Smart Person-Following Luggage System（UIUC ECE 445）](https://courses.grainger.illinois.edu/ece445/project.asp?id=11876)
- [履带式自动跟随小车设计（哈尔滨工业大学）](http://computing.hit.edu.cn/_upload/article/files/c3/be/35f46a3543d8804ed0a80556e772/3bab6da8-d8ac-4348-95d3-5bfdc34b3421.pdf)
- [Design of an Intelligent Luggage Following and Security Monitoring System（IEEE CISCE 2026）](https://xplorestaging.ieee.org/document/11504721/metrics)
- [Near-Field Perception for Safety Enhancement of Autonomous Mobile Robots（arXiv 2512.13561）](https://arxiv.org/html/2512.13561v1)
- [Real-Time Obstacle Detection and Avoidance in the Presence of Specular Surfaces Using an Active 3D Sensor（Clemson）](http://www.ces.clemson.edu/~stb/publications/peasley_obstacle_detection_worv2013.pdf)
- [移动机器人 3D 视觉避障系统（蓝芯科技）](http://www.robvision.cn/Products-37701482.html)
- [嘉立创EDA专业版扩展 API 参考](https://prodocs.lceda.cn/cn/api/reference/pro-api.html)
