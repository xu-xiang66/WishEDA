# v0.7.0 发布前复盘

> 日期：2026-12-09  
> 版本：`0.7.0`  
> 定位：制造交付包（Manufacturing Handoff），不是量产放行，不是自动下单器。

## 1. 这一版解决什么

v0.6 能让许愿会话走到 `design-plan`，但用户拿到的是 `design.json`、`bom.csv` 和一份计划，仍然要自己去找 Gerber、坐标、外壳 STL、装配步骤。v0.7 把“设计完成之后到打样之前”这一段补成可复核的交付包：

- 真实 3D 外壳 → ASCII STL；
- 真实 BOM/坐标 → `BOM-JLC.csv` / `CPL-JLC.csv`；
- 真实 Gerber/BOM/坐标/IPC → 统一放入 `jlc/`；
- 生成装配说明书、测试记录、打印设置；
- 生成 `manifest.json` / `verification.json`，记录 SHA256 和检查项；
- `--confirm-submit` 只记录人工确认，不联网下单。

## 2. 推演中发现并修掉的问题

| 问题 | 现象 | 修复 | 证据 |
|---|---|---|---|
| `checkHandoff` 不识别 CPL | `CPL.xlsx` 被当成“没有坐标文件”，PKG-04 误 fail | `POS_HINT` 增加 `cpl` | `PKG-01` 通过；44 个文件校验 PASS |
| 许愿包 BOM 显示 0 | 无 EDA 时 `writeJlcFiles` 只返回空数组，丢掉 `design.bom` | 无 EDA 分支写入 `bomFromDesign(design)` | `PKG-04` 断言 15 位号 |
| README 出现 `undefined` | `physicalNote` 未写入 model | 增加 `physicalNote` | 重建后 README 无 `undefined` |
| 校验语义混淆 | blocked 包显示 `FAIL`，像是文件损坏 | 增加 `integrityOk`；CLI 显示“完整性 PASS / 订单门 BLOCKED” | 许愿包 verify 输出 |
| 机械模型误导 | 许愿域没有真实板框，却可能被当成最终外壳 | 强制 `provisional` 标记、README/打印设置/阻断项三处提示 | `PKG-04` 断言“试装” |
| 源工程路径泄露 | `eda-placement.json` 有 `sourceProject` 本机路径占位 | 写入包前替换为 `[已隐去本机路径]` | 包内扫描 |
| manifest 本机路径泄露 | `copyArtifact` 的 `absPath` 被展开进 `manifest.json`，含本机盘符路径 | 改为不可枚举属性，JSON 不输出；包内全文扫描 | `manifest.json` 无 `absPath`/盘符 |
| 临时 API 泄露风险 | 历史文档有模型名，但不能把 key/端点带进包 | `scanTextForSecrets` 改为通用 `sk-*` / 本地端点模式，文档不再写具体部署名 | `PKG-09` / `VERIFY-04` PASS |

## 3. 发布门

| 门 | 要求 | 结果 |
|---|---|---|
| G-TEST | `npm test` 全绿 | 81/81 PASS |
| G-PKG | 参考产品交付包可生成 | `ready-for-prototype-order` |
| G-VERIFY | manifest 文件存在/哈希一致/无密钥 | 44 个文件，5 项 verify PASS |
| G-CONFIRM | 人工确认不自动下单 | `confirmed-manual-submit` + `autoSubmitted=false` |
| G-WISH | 许愿域缺 EDA 时必须 blocked | `blocked`，缺 Gerber/坐标/DRC |
| G-MOBILE | 移动平台不得打包 | `PACKAGE_DOMAIN_NOT_READY` |
| G-DOC | README/验收/架构/台账同步 | 已完成 |
| G-RELEASE | GitHub push/tag/Release/资产/CI | 发布后复核 |

## 4. 风险与边界

- **最大风险**：用户看到 `ready-for-prototype-order` 就以为可以量产。README、manifest、JLC-ORDER、assembly-manual 都重复写 `productionReady=false`，但无法阻止用户忽略文字；这是产品边界，不是代码能完全消除的。
- **第二大风险**：LCSC 库存/价格/替代料在页面实时变化。包内只做位号匹配，不承诺有货。
- **第三大风险**：3D 外壳是 v0.4 定稿的真实 EDA 导出，但没有做实物装配/公差验证；第一次打印可能装不进。
- **第四大风险**：许愿域 STL 是选件包络试装件，不能当最终结构件。
- **第五大风险**：参考产品的 Gerber/BOM/坐标/IPC 仍是 v0.3 证据；v0.7 只做打包与校验，没有重新生成 PCB/DRC/Gerber。
- **安全边界**：移动平台仍不打包；没有 P0 台架，不能画板/打样。

## 5. 版本决定

发布 `0.7.0`。理由：

1. 新增的是可验证的交付层，不是文案；
2. 参考产品包有真实文件、真实哈希、真实 15/15 位号匹配；
3. 许愿域和移动平台的失败是显式的，不是静默成功；
4. 没有把临时 API/密钥写进包；
5. 没有宣称量产放行。

不发布 `1.0`：因为还没有自动 EDA 生成、没有实物测试、没有移动平台台架，也没有 3MF/STEP。

## 6. 复现命令

```powershell
npm test

node bin/wisheda.mjs package --product viewer --out handoff/product-v1
node bin/wisheda.mjs package --verify handoff/product-v1
node bin/wisheda.mjs package --product viewer --out handoff/product-v1 --confirm-submit

node bin/wisheda.mjs wish "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out wish-sessions/balcony
node bin/wisheda.mjs wish --session wish-sessions/balcony --answer W-02=aht20 --answer W-04=50 --plan
node bin/wisheda.mjs wish --session wish-sessions/balcony --package --out handoff/balcony
```


