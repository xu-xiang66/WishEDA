# WishEDA EDA 落位证据链核验 v0.1

> 日期：2026-12-08
> 目的：防止“旧 DRC pass”被复用，防止证据文件被改动后仍宣称通过。
> 命令：`node bin/wisheda.mjs eda-verify`

## 1. 为什么需要这一层

V0.2 已经有一次真实 DRC `passed`，但工程文件、3D 文件、报告都可能被后续操作改动。只看 `reports/eda-placement.json` 里写着 `passed` 不够，必须确认：

- 证据 JSON 确实是完整的落位记录；
- 15 个器件、立创编号、封装都在；
- DRC 原始返回是 `passed` 且 0 violations；
- PCB、原理图、3D ZIP、OBJ 的字节数和 SHA256 与证据一致。

## 2. 检查项

| 编号 | 检查 | 失败会怎样 |
|---|---|---|
| EDA-V01 | 证据 `stage=eda-placement`、`ok=true` | 拒绝，不读旧结论 |
| EDA-V02 | `componentCount=15`、数组 15、位号唯一、每颗有立创编号/封装 | 拒绝 |
| EDA-V03 | `drc.state=passed`、`totalCount=0` | 拒绝 |
| EDA-V04 | 记录网络是否已连；未连不放开量产 | 只作边界记录，不阻断证据一致性 |
| EDA-V05 | 证据声明的 staging 路径与实际一致 | 拒绝 |
| EDA-V06 | PCB 文件存在、字节数/SHA256 匹配 | 拒绝 |
| EDA-V07 | 原理图文件存在、字节数/SHA256 匹配 | 拒绝 |
| EDA-V08 | 3D ZIP 存在、字节数/SHA256 匹配 | 拒绝 |
| EDA-V09 | OBJ 存在、字节数/SHA256 匹配 | 拒绝 |

## 3. 真实结果

```text
EDA-V01 … EDA-V09：PASS
结论：证据链一致；量产门禁仍为 false，不能据此投板。
```

对应文件：

- PCB：`493,161 B`，SHA256 `E4AE7E6F…`
- 原理图：`616,796 B`，SHA256 `E8FACE35…`
- 3D ZIP：`686,865 B`，SHA256 `7554DDCD…`
- OBJ：`2,215,002 B`，SHA256 `B353B813…`

## 4. 它不证明什么

`eda-verify` 只证明“落位证据链一致”，不证明：

- 原理图已经连线；
- PCB 有网络/铜箔/过孔；
- Gerber/钻孔/坐标文件齐全；
- 板子能上电、过 EMC、能跌落。

因此 `productionReady` 仍然是 `false`。真正的下一步仍是：连 11 条网表 → 布铜 → 带网络 DRC → Gerber/坐标 → 实物测试。

## 5. 测试

`test/eda-placement.test.mjs`：

- EDA-V10：证据一致，9 项全 PASS；
- EDA-V11：改动 PCB 文件后，EDA-V06 必须 FAIL；
- EDA-V12：证据缺失时，EDA-V01 必须 FAIL，不返回假通过。
