# 固件（由 WishEDA 生成）

目标：ESP32-C3-MINI-1，MicroPython。

## 引脚

| 功能 | GPIO |
|---|---|
| I2C SDA | 4 |
| I2C SCL | 5 |
| LED | 3 |
| 按键 | 9 |

## 文件

- `config.py`：引脚、阈值、循环周期。
- `sht30.py`：SHT30 最小驱动。
- `main.py`：读传感器、判断、驱动 LED；`main(iterations=N)` 便于主机仿真。
- `sim/host_sim.py`：不接硬件的三场景仿真。
- `sim/scenario.json`：常温、高温、高温+按键消警。

## 运行仿真

```powershell
python firmware/sim/host_sim.py
```

预期输出包含 `SIM_OK`，LED 序列为 `[0, 1, 0]`。

## 边界

这是可运行的软件骨架，不等于已经烧录到真实 PCB。上板前仍需：真实 EDA 网表/DRC 通过、封装核对、电源上电测试、传感器校准。
