# WishEDA 制造交付包 v0.1（v0.7.0）

> 定位：把“设计计划/已验证产品”整理成可人工复核、可上传嘉立创、可装配、可追溯的交付包。  
> 不是自动下单器，不是量产放行证，也不是“任意产品一句话出板”。

## 1. 为什么需要这一层

v0.6 的许愿会话能回答“听懂了什么、还缺什么、下一步做什么”，但用户最终要的是：

1. 3D 打印模型；
2. 元器件清单；
3. 能交给嘉立创的 Gerber/BOM/坐标；
4. 用户组装说明书；
5. 用户自己确认提交加工，到货后按说明书装配。

这五件事不能靠“再写一段 Markdown”完成。它们需要文件、哈希、位号一致性、DRC 证据、装配步骤和人工确认门。v0.7 新增 `package`，就是把这些东西做成一个**有边界的交付包**。

## 2. 两条路径

### 2.1 已验证参考产品：`--product viewer`

输入：

- `viewer/product-state.json`：选型、BOM、网表、固件、检查；
- `reports/eda-placement.json`：真实 EDA 落位/DRC/生产资料证据；
- `viewer/manufacturing/`：Gerber ZIP、BOM xlsx、坐标 xlsx、IPC；
- `viewer/enclosure.obj` / `model-plan.json`：真实 3D 外壳；
- `viewer/firmware/`：ESP32-C3 MicroPython 固件；
- `.staging/WishEDA Product 20261208/`：EDA 源工程快照。

输出状态：`ready-for-prototype-order`，但 `productionReady=false`。

```powershell
node bin/wisheda.mjs package --product viewer --out handoff/product-v1
node bin/wisheda.mjs package --verify handoff/product-v1
node bin/wisheda.mjs package --product viewer --out handoff/product-v1 --confirm-submit
```

### 2.2 许愿低电压设计：`--session`

输入：

- `wish.json` / `wish.md`；
- `plan/design.json`、`plan/bom.csv`、`plan/checklist.md`；
- 没有 Gerber/坐标/DRC。

输出状态：`blocked`。它可以给：

- BOM + 选件理由；
- 由选件包络推算的 `enclosure-provisional.stl`（明确标注试装件）；
- 装配说明书草案；
- `jlc/JLC-ORDER.md`，但明确“没有齐套 Gerber/BOM/坐标，不能提交”。

```powershell
node bin/wisheda.mjs wish --session wish-sessions/balcony --package --out handoff/balcony
```

### 2.3 移动平台：拒绝

移动平台（自动跟随行李架/小车）仍然不能打包。它没有 P0 台架、电机/制动/BMS/UWB/深度传感器验证块、真实 PCB/DRC。`package` 返回：

```text
PACKAGE_DOMAIN_NOT_READY
下一步：先完成 P0 台架和已验证块，再进入 EDA；当前只能出系统评估。
```

这不是“少写了一个模板”，而是安全边界：没有台架证据的移动平台，直接画板/打样会害人。

## 3. 交付包结构

```text
handoff/product-v1/
├─ README.md                     # 结论、最短路径、阻断项
├─ CHECKLIST.md                  # 下单前检查单
├─ manifest.json                 # 文件角色/字节/SHA256/检查/阻断
├─ verification.json             # 本次校验快照
├─ design/
│  ├─ product-state.json
│  ├─ eda-placement.json         # 本机绝对路径已隐去
│  ├─ EDA生产资料.md
│  ├─ README.md
│  └─ eda-project/               # staging 源工程快照（不要上传给嘉立创）
├─ mechanical/
│  ├─ enclosure.stl              # 3D 打印
│  ├─ enclosure.obj / .mtl
│  ├─ model-plan.json
│  └─ print-settings.md
├─ jlc/
│  ├─ Gerber.zip
│  ├─ BOM.xlsx
│  ├─ BOM-JLC.csv
│  ├─ CPL.xlsx
│  ├─ CPL-JLC.csv
│  ├─ IPC-D-356A.ipc
│  └─ JLC-ORDER.md
├─ assembly/
│  ├─ assembly-manual.md
│  ├─ assembly-manual.html
│  ├─ test-checklist.md
│  └─ firmware/
└─ submit/
   ├─ SUBMIT-INTENT.json
   └─ JLC-UPLOAD.md
```

## 4. 关键校验

| 编号 | 校验 | 说明 |
|---|---|---|
| PKG-01 | 设计输入可读 | `product-state.json` 或 `plan/design.json` |
| PKG-02 | BOM 位号完整 | 参考产品 15 个位号 |
| PKG-03 | Gerber/钻孔齐套 | Gerber 条目必须含 GTL/GBL/GKO/DRL |
| PKG-04 | BOM/坐标位号一致 | 15/15；LCSC 映射 15/15；`checkHandoff` 复核 |
| PKG-05 | DRC 证据 | 参考产品 `passed / 0`；许愿域 `not-run` |
| PKG-06 | 3D 网格可切片 | STL 三角面 > 0；参考产品 2180 面 |
| PKG-07 | 装配说明书 | Markdown + HTML + 测试记录 |
| PKG-08 | 人工确认门 | `autoSubmitted=false`；只能人工上传 |
| PKG-09 | 无临时 API/密钥 | 扫描 `临时本地密钥模式`、`本地临时端点模式`、私钥、Bearer 等 |
| PKG-10 | 实物上电/热/EMC/跌落 | `not-run`；阻断量产，不阻断样机打样 |
| PKG-11 | 拼板/工艺复核/SMT 首件 | `not-run`；阻断量产 |
| PKG-12 | 文件哈希 | 必需文件缺失/篡改即失败 |
| PKG-13 | EDA 源工程快照 | 参考产品复制；许愿域 `not-run` |

## 5. 嘉立创上传边界

根据嘉立创公开帮助文档：

- PCB 制造需要 Gerber（RS-274X）与钻孔文件；Gerber 必须能让板厂识别层信息。  
  <https://m.jlc.com/portal/server_guide_42918.html>
- SMT 贴片不能只用 Gerber，需要 BOM + 坐标文件。  
  <https://m.jlc.com/portal/server_guide_19327.html>
- BOM 与坐标的位号必须一致；坐标超出板外、位号重复/缺失、拼板方式不一致都会拦截。  
  <https://m.jlc.com/portal/q7i17103.html>
- 3MF 是 3D 打印的 ISO/IEC 25422:2025 标准格式；本版先输出更通用的 ASCII STL，后续可补 3MF。  
  <https://3mf.io/spec/>

因此本包：

- 不把 `BOM-JLC.csv` 当成“已匹配库存”；LCSC 库存/价格必须人工在嘉立创页面确认。
- 不把 Gerber 预览当成“工艺复核”；拼板、工艺边、阻抗、表面处理都要人工确认。
- 不把 `ready-for-prototype-order` 当成“可量产”。

## 6. 人工确认门

`--confirm-submit` 只写 `submit/SUBMIT-INTENT.json`：

```json
{
  "status": "confirmed-manual-submit",
  "confirmedByUser": true,
  "autoSubmitted": false,
  "manualUploadRequired": true,
  "channel": "manual-jlc-upload"
}
```

它**不会**：

- 调用嘉立创 API；
- 自动下单；
- 代付款；
- 上传文件；
- 修改工程或 Gerber。

用户仍要自己打开嘉立创页面，上传 `jlc/`，确认价格/交期/器件库存，再支付。

## 7. 装配说明书

说明书覆盖：

1. 安全边界：只 USB-C 5V，不接 220V/锂电池组；
2. 包装清单：电气 BOM + 3D 外壳 + M3 五金；
3. 来料检查：USB-C/ESP32-C3/SHT30/LED 方向、短路；
4. 焊接/贴片：SMT 可跳过；裸板焊接顺序；
5. 上电与电压：3V3 3.2–3.4V、限流 100mA；
6. 烧录：MicroPython + `config.py` / `sht30.py` / `main.py`；
7. 功能测试：温湿度、LED、按键；
8. 装壳：修 USB-C 口、M3 固定、复测；
9. 记录：把实测值写进 `test-checklist.md`。

## 8. 实际运行结果（2026-12-09）

参考产品：

```text
状态：ready-for-prototype-order / 生产放行=false / 人工打样=true
3D：mechanical/enclosure.stl（2180 三角面，真实 EDA 导出）
生产文件：jlc/Gerber.zip / BOM.xlsx / CPL.xlsx
BOM：15 个位号，LCSC 匹配 15/15
检查：11 pass / 0 fail / 2 not-run
```

校验：

```text
VERIFY-01 schema：pass
VERIFY-02 必需文件存在：44 个记录文件存在
VERIFY-03 文件哈希一致：全部一致
VERIFY-04 无临时 API/密钥：未发现
VERIFY-05 人工提交门：autoSubmitted=false
```

许愿低电压：

```text
状态：blocked / 生产放行=false / 人工打样=false
3D：mechanical/enclosure-provisional.stl（试装件）
BOM：15 个位号，LCSC 匹配 0/15
阻断：缺 Gerber/坐标/DRC；机械模型是试装包络
```

原始记录：

- `reports/v0.7.0-test.txt`
- `reports/v0.7.0-handoff-product.txt`
- `reports/v0.7.0-handoff-verify.txt`
- `reports/v0.7.0-handoff-confirm.txt`
- `reports/v0.7.0-handoff-wish.txt`
- `reports/v0.7.0-handoff-mobile.txt`

## 9. 未做到什么

- 没有自动生成原理图/PCB；参考产品来自已有真实 EDA 证据。
- 没有自动拼板、工艺边、阻抗/叠层设计。
- 没有真实下单、付款、物流跟踪。
- 没有实物上电/热/EMC/跌落/SMT 首件。
- 没有移动平台台架；移动平台仍只出系统评估。
- 许愿域的 STL 是选件包络试装件，不是最终板框。
- 只输出 ASCII STL；3MF/STEP 未实现。

## 10. 下一阶段

1. 把 `package` 接到 `design-plan` 的 EDA 执行结果：只有真实 DRC/Gerber/坐标齐套才允许 `ready`。
2. 增加 3MF/STEP 导出和打印件版本号。
3. 增加 `package --confirm <目录>` 只更新人工确认，不重新打包，避免覆盖用户已填的测试记录。
4. 移动平台先做 P0 台架数据模型，再谈 EDA；不跳过台架直接画板。

