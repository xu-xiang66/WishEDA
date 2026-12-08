# WishEDA 工程体检报告

- 工程：**DemoBoard**
- 生成时间：2026-12-08T04:52:11.617Z
- 工程目录：`test/fixtures/demo-board`
- 文档：原理图 1 / PCB 1 / 面板 0
- 元件：4 个
- 结论：有高风险项，建议修复后打样

## 1. 问题总览

| 等级 | 数量 |
| --- | --- |
| blocker | 0 |
| high | 1 |
| medium | 2 |
| low | 0 |

优先处理：

- **DFM012 元件缺少封装**：C1 没有封装，无法进入 PCB。


## 2. 逐项证据

| 编号 | 等级 | 问题 | 说明 | 证据 | 建议 |
| --- | --- | --- | --- | --- | --- |
| DFM012 | high | 元件缺少封装 | C1 没有封装，无法进入 PCB。 | sch/Main/Sheet1.esch2 | 在器件属性里绑定封装，或从立创商城库重新选型。 |
| DFM013 | medium | BOM 关键字段不完整 | R1 缺少制造商或料号，采购与替代料无法自动核对。 | sch/Main/Sheet1.esch2 | 补齐 manufacturer / partNumber，优先使用立创商城编号。 |
| DFM013 | medium | BOM 关键字段不完整 | TP1 缺少制造商或料号，采购与替代料无法自动核对。 | sch/Main/Sheet1.esch2 | 补齐 manufacturer / partNumber，优先使用立创商城编号。 |

## 3. 真实接入记录

- CLI：`lceda-pro doctor（未执行，本报告为离线规则体检）`
- 工程读取：`.eprj3` 文件夹工程，索引 `DemoBoard.eprj3`
- MCP 工具：待连接真实 CLI 后填写
- 模型：未接入（离线规则模式）
- 写操作：0 次（只读）

## 4. 参赛验收表

| 要求 | 验收标准 | 当前证据 | 复现入口 |
| --- | --- | --- | --- |
| 原创开发 | 赛事期间新立项，仓库保留连续提交记录 | 框架首版，2026-12-08 起记录 | devlog 提交 |
| 真实接入 | 必须调用嘉立创EDA CLI 或读取 .eprj3 | 本报告为合成 fixture 示例；真实接入证据见 `reports/eda-placement.json` | npm run doctor / mcp-tools |
| 实际可用 | 有真实功能、可复现 | 离线体检与报告已可运行 | npm test |
| 开源交付 | GitHub 公开仓库 + 中文 README + 验收表 + ≥3 测试 | 本仓库结构已具备 | npm test |
| 完整演示 | 3–5 分钟视频，展示操作与结果 | 已录制 | viewer/WishEDA_Demo.mp4 |
| 开发记录 | 从启动阶段开始，非截止前一次性上传 | docs/devlog.md 持续追加 | git log |

## 5. 下一步

1. 在装有嘉立创EDA专业版的机器上执行 `npm run doctor`，确认 CLI 端点。
2. 用真实工程执行 `npm run inspect -- "D:/path/to/Board.eprj3"`，核对元件数与专业版一致。
3. 执行 `npm run agent -- "检查电源网络并给出改版建议" --project "D:/path/to/Board.eprj3"`，录制演示。
4. 把本次报告、MCP 工具清单、CLI 输出一起提交，避免只交截图。
