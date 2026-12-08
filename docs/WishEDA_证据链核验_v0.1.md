# WishEDA EDA 证据链核验 v0.1（2026-12-08 更新）

> 日期：2026-12-08
> 目的：防止“旧 DRC pass”被复用，防止证据文件被改动后仍宣称通过；同时核对连网、铜箔和真实生产资料。
> 命令：`node bin/wisheda.mjs eda-verify`

## 1. 为什么需要这一层

V0.2 只有一次封装落位 DRC `passed`；V0.3 又加了原理图连网、PCB 铜箔和 Gerber/BOM/坐标/IPC。工程文件、3D 文件、生产资料都可能被后续操作改动。只看 `reports/eda-placement.json` 里写着 `passed` 不够，必须确认：

- 证据 JSON 确实是完整的落位 + 连网 + 铜箔 + 生产资料记录；
- 15 个器件、立创编号、封装都在；
- DRC 原始返回是 `passed` 且 0 violations；
- 11 条网络 / 40 端点 / 140 段铜箔 / 16 过孔与证据一致；
- PCB、原理图、3D ZIP、OBJ、Gerber、BOM、坐标、IPC 的字节数和 SHA256 与证据一致；
- `engineeringRelease=true` 时不能把 `productionReady` 写成 true。

## 2. 检查项

| 编号 | 检查 | 失败会怎样 |
|---|---|---|
| EDA-V01 | 证据 `stage=eda-placement`、`ok=true` | 拒绝，不读旧结论 |
| EDA-V02 | `componentCount=15`、数组 15、位号唯一、每颗有立创编号/封装 | 拒绝 |
| EDA-V03 | `drc.state=passed`、`totalCount=0` | 拒绝 |
| EDA-V04 | 证据标记为已连网络 | 拒绝 |
| EDA-V05 | 证据声明的 staging 路径与实际一致 | 拒绝 |
| EDA-V06 | PCB 文件存在、字节数/SHA256 匹配 | 拒绝 |
| EDA-V07 | 原理图文件存在、字节数/SHA256 匹配 | 拒绝 |
| EDA-V08 | 3D ZIP 存在、字节数/SHA256 匹配 | 拒绝 |
| EDA-V09 | OBJ 存在、字节数/SHA256 匹配 | 拒绝 |
| EDA-V10 | `routing.lines≥100`、`vias≥8`、11 网、`byNetSum==lines`、`drcState=passed` | 拒绝 |
| EDA-V11 | Gerber 字节/哈希匹配、条目 ≥10 | 拒绝 |
| EDA-V12 | BOM 字节/哈希匹配、`sheetRows≥14` | 拒绝 |
| EDA-V13 | 坐标文件字节/哈希匹配、`sheetRows≥16` | 拒绝 |
| EDA-V14 | IPC-D-356A 字节/哈希匹配 | 拒绝 |
| EDA-V15 | `engineeringRelease=true` 时 routing/manufacturing 全通过、`physicalTested=false`、`productionReady=false` | 拒绝 |

## 3. 真实结果

```text
EDA-V01 … EDA-V15：PASS
结论：证据链一致；量产门禁仍为 false，不能据此投板。
```

对应文件：

- PCB：`539,127 B`，SHA256 `E00B503E25AF6FEE258BF4DB9953A9E0AFC737B43E877A7E01A90686E91A5129`
- 原理图：`661,738 B`，SHA256 `080E5AFB729C9FA2AEE00744832C8419B6066E5CFA52C2AFF9C78845C9EEC8EC`
- 3D ZIP：`686,865 B`，SHA256 `7554DDCD8EFB1A17F344EEAA95D9F71FB9A3BF0AB2C463DC2A477D9C26AA7A30`
- OBJ：`2,215,002 B`，SHA256 `B353B81393C898F4C78D6DDA61248689DB36F1F782930C1FB3B6E22EB3E9EEB3`
- Gerber：`29,273 B`，SHA256 `7F1B1E00D8DB5BE5B2D1EC5D01BD45C0EF8959F4CC4B1E0DFEA6FA0A23EBE17B`，15 条目
- BOM：`7,719 B`，SHA256 `B5753585D713F5B7485677F628A5D010EEAAA08439A8FD8FA6913B337F5E2F11`，14 行
- 坐标：`8,519 B`，SHA256 `E9886723D6815D87EF5A1A1CFAF165D1DF462199B393D323FED3E29E9D746766`，16 行
- IPC-D-356A：`13,002 B`，SHA256 `9DAB1AC31F90F5DA97AA9AADB4D5E453CBED70FC7D115884A61DE3CF1310DF60`

## 4. 它不证明什么

`eda-verify` 只证明“落位 + 连网 + 铜箔 + 生产资料证据链一致”，不证明：

- 板子已经打样、拼板或通过嘉立创工艺复核；
- 板子能上电、过 EMC、能跌落；
- 电源完整性、信号完整性、热设计正确；
- 3D ZIP/OBJ 包含铜箔（3D 是器件装配模型，铜箔不参与外观）。

因此 `productionReady` 仍然是 `false`。真正的下一步是打样、工艺复核和实物测试。

## 5. 测试

`test/eda-placement.test.mjs`：

- EDA-V10：证据一致，15 项全 PASS；
- EDA-T02：改动 PCB 文件后，EDA-V06 必须 FAIL；
- EDA-T03：证据缺失时，EDA-V01 必须 FAIL，不返回假通过；
- EDA-T04：Gerber 缺失时，EDA-V11 必须 FAIL。
