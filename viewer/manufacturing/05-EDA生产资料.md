# 05 EDA 生产资料（真实导出）

- 板：WishEDA Product V1 / Schematic4 / PCB4
- 证据：reports/eda-placement.json
- 带网络 DRC：passed（2026-12-08T19:17:32+08:00）
- 网络：11 条 / 15 个实封装
- 铜箔：140 段 / 16 个过孔

## 导出文件

| 文件 | 字节 | SHA256 |
|---|---|---|
| viewer/manufacturing/WishEDA_Product_V1_Gerber.zip | 29273 | 7F1B1E00D8DB5BE5B2D1EC5D01BD45C0EF8959F4CC4B1E0DFEA6FA0A23EBE17B |
| viewer/manufacturing/WishEDA_Product_V1_BOM.xlsx | 7719 | B5753585D713F5B7485677F628A5D010EEAAA08439A8FD8FA6913B337F5E2F11 |
| viewer/manufacturing/WishEDA_Product_V1_坐标.xlsx | 8519 | E9886723D6815D87EF5A1A1CFAF165D1DF462199B393D323FED3E29E9D746766 |
| viewer/manufacturing/WishEDA_Product_V1_IPC-D-356A.ipc | 13002 | 9DAB1AC31F90F5DA97AA9AADB4D5E453CBED70FC7D115884A61DE3CF1310DF60 |

> Gerber/BOM/坐标/IPC 由嘉立创 EDA 专业版真实导出，文件位于 `viewer/manufacturing/`。DRC 0 只代表软件规则检查通过，未代表嘉立创工艺复核、打样或实物测试。交付核对照见 `reports/real-handoff.md`（Gerber 1 / BOM 2 / 坐标 1，15 个位号齐套）。
