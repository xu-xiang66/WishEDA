# WishEDA 工程体检报告

- 工程：**WishEDA Smoke 20261208**
- 生成时间：2026-12-08T05:25:58.617Z
- 工程目录：`C:\path\to\user\Documents\LCEDA-Pro\projects\WishEDA Smoke 20261208`
- 文档：原理图 2 / PCB 2 / 面板 1
- 元件：1 个
- 结论：DRC failed（1 条），不能宣称可打样

## 1. 问题总览

| 等级 | 数量 |
| --- | --- |
| blocker | 0 |
| high | 0 |
| medium | 0 |
| low | 0 |

没有阻断/高风险项。


## 2. 逐项证据

本次规则集未发现问题。

## 3. 真实接入记录

- CLI：`lceda-pro open + invoke（真实 DRC）`
- 工程读取：`.eprj3` 文件夹工程，索引 `WishEDA Smoke 20261208.eprj3`
- MCP 工具：待连接真实 CLI 后填写
- 模型：未接入（离线规则模式）
- 写操作：0 次（只读）

## 4. 真实 DRC

- 结论：**failed**，1 条
- PCB：PCB1（e8d9807c87a6fc0d）
- 会话：`e267658b-c09f-46cb-becb-b3e13e4c47af`
- 检查时间戳：1796707556280

| # | 规则 | 类型 | 说明 | 坐标 |
| --- | --- | --- | --- | --- |
| 1 | Import Changes | Netlist Error | PCB and schematic netlist does not match. You can click on the rule name "Import Changes" to view the difference. | 0,0 |

## 5. 参赛验收表

| 要求 | 验收标准 | 当前证据 | 复现入口 |
| --- | --- | --- | --- |
| 原创开发 | 赛事期间新立项，仓库保留连续提交记录 | 框架首版，2026-12-08 起记录 | devlog 提交 |
| 真实接入 | 必须调用嘉立创EDA CLI 或读取 .eprj3 | 真实接入：.eprj3 解析 + 专业版 DRC | npm run doctor / mcp-tools |
| 实际可用 | 有真实功能、可复现 | 离线体检与报告已可运行 | npm test |
| 开源交付 | GitHub 公开仓库 + 中文 README + 验收表 + ≥3 测试 | 本仓库结构已具备 | npm test |
| 完整演示 | 3–5 分钟视频，展示操作与结果 | 已录制 | viewer/WishEDA_Demo.mp4 |
| 开发记录 | 从启动阶段开始，非截止前一次性上传 | docs/devlog.md 持续追加 | git log |

## 6. 下一步

1. 在装有嘉立创EDA专业版的机器上执行 `npm run doctor`，确认 CLI 端点。
2. 用真实工程执行 `npm run inspect -- "D:/path/to/Board.eprj3"`，核对元件数与专业版一致。
3. 执行 `wisheda drc "D:/path/to/Board.eprj3"`，把真实 DRC 结果写入报告。
4. 执行 `npm run agent -- "检查电源网络并给出改版建议" --project "D:/path/to/Board.eprj3"`，录制演示。
5. 把本次报告、MCP 工具清单、CLI 输出一起提交，避免只交截图。

