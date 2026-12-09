# open 规划器示例输出

由以下命令生成（v0.4.0）：

```powershell
node bin/wisheda.mjs open "阳台温湿度计，USB-C供电，WiFi上报，3D打印外壳" --out docs/examples/open-design
```

文件：

- `design.json`：机器可读设计计划；
- `design.md`：给人看的计划；
- `bom.csv`：BOM 估算；
- `checklist.md`：进入 EDA 前的确认清单。

注意：这是 **plan-only** 输出。`schematic / pcb / drc / manufacturing` 均为 `not-run`，`production` 为 `no-go`；它没有生成任何 `.eprj3`、原理图、PCB、Gerber 或 DRC 结果。
