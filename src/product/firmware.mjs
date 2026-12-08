import fs from 'node:fs';
import path from 'node:path';

export const PIN_MAP = {
  I2C_SDA: 4,
  I2C_SCL: 5,
  LED: 3,
  BUTTON: 9
};

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
}

function configPy({ productName, tempThreshold = 28.0, loopMs = 2000 }) {
  return `# 由 WishEDA 根据选型与网表生成，不要手改；改选型请回到 3D 页面勾选。
PRODUCT_NAME = ${JSON.stringify(productName)}
I2C_SDA = ${PIN_MAP.I2C_SDA}
I2C_SCL = ${PIN_MAP.I2C_SCL}
LED_PIN = ${PIN_MAP.LED}
BUTTON_PIN = ${PIN_MAP.BUTTON}
TEMP_THRESHOLD_C = ${tempThreshold}
LOOP_INTERVAL_MS = ${loopMs}
`;
}

function mainPy() {
  return `# MicroPython / ESP32-C3：读 SHT30，超过阈值点亮 LED；按键按下强制熄灯。
import time
from machine import Pin, I2C
from config import (
    I2C_SDA, I2C_SCL, LED_PIN, BUTTON_PIN,
    TEMP_THRESHOLD_C, LOOP_INTERVAL_MS,
)
from sht30 import SHT30


def decide_led(temp_c, button_pressed=False):
    """纯函数，主机仿真和固件共用同一套判断。"""
    if button_pressed:
        return 0
    return 1 if temp_c >= TEMP_THRESHOLD_C else 0


def main(iterations=None):
    i2c = I2C(0, scl=Pin(I2C_SCL), sda=Pin(I2C_SDA), freq=100_000)
    sensor = SHT30(i2c)
    led = Pin(LED_PIN, Pin.OUT)
    button = Pin(BUTTON_PIN, Pin.IN, Pin.PULL_UP)
    n = 0
    while iterations is None or n < iterations:
        temp_c, humidity = sensor.read()
        pressed = button.value() == 0
        led.value(decide_led(temp_c, pressed))
        print("temp=%.2f hum=%.2f led=%d" % (temp_c, humidity, led.value()))
        n += 1
        if iterations is None or n < iterations:
            time.sleep_ms(LOOP_INTERVAL_MS)


if __name__ == "__main__":
    main()
`;
}

function sht30Py() {
  return `# SHT30 最小 I2C 驱动（单次测量，高重复性）
class SHT30:
    def __init__(self, i2c, address=0x44):
        self.i2c = i2c
        self.address = address

    def read(self):
        self.i2c.writeto(self.address, b"\\x2c\\x06")
        data = self.i2c.readfrom(self.address, 6)
        raw_t = (data[0] << 8) | data[1]
        raw_h = (data[3] << 8) | data[4]
        temp_c = -45.0 + 175.0 * raw_t / 65535.0
        humidity = 100.0 * raw_h / 65535.0
        return temp_c, humidity
`;
}

function hostSimPy() {
  return `# 主机侧仿真：不接硬件，模拟 SHT30 和按键，跑真实固件 main.py。
# 运行：python firmware/sim/host_sim.py
import json
import pathlib
import sys
import types

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

SCENARIOS = json.loads((pathlib.Path(__file__).parent / "scenario.json").read_text("utf-8"))["scenarios"]


def encode_temp(temp_c):
    return max(0, min(65535, int(round((temp_c + 45.0) * 65535.0 / 175.0))))


class FakePin:
    instances = {}
    queues = {}

    OUT = 1
    IN = 0
    PULL_UP = 1

    def __init__(self, number, mode=None, pull=None):
        self.number = number
        self.mode = mode
        self._value = 1
        self._value_log = []
        FakePin.instances[number] = self

    def value(self, v=None):
        if v is None:
            q = FakePin.queues.get(self.number, [])
            if q:
                return q.pop(0)
            return self._value
        self._value = v
        self._value_log.append(v)

    @classmethod
    def push(cls, number, values):
        cls.queues.setdefault(number, []).extend(values)


class FakeI2C:
    def __init__(self, *args, **kwargs):
        self._temps = []

    def push_temps(self, temps):
        self._temps.extend(temps)

    def writeto(self, address, data):
        pass

    def readfrom(self, address, n):
        temp = self._temps.pop(0) if self._temps else 25.0
        raw_t = encode_temp(temp)
        raw_h = int(round(50.0 * 65535.0 / 100.0))
        return bytes([
            (raw_t >> 8) & 0xFF, raw_t & 0xFF, 0,
            (raw_h >> 8) & 0xFF, raw_h & 0xFF, 0,
        ])


machine = types.ModuleType("machine")
machine.Pin = FakePin
machine.I2C = FakeI2C
sys.modules["machine"] = machine

time_mod = types.ModuleType("time")
time_mod.sleep_ms = lambda ms: None
sys.modules["time"] = time_mod

import main as firmware  # noqa: E402

temps = [s["tempC"] for s in SCENARIOS]
buttons = [s["button"] for s in SCENARIOS]
expected = [s["expectLed"] for s in SCENARIOS]

i2c = FakeI2C()
i2c.push_temps(temps)
FakePin.push(9, buttons)
# main() 里 from machine import I2C 已经绑定到原类，直接替换模块全局
firmware.I2C = lambda *a, **k: i2c
firmware.Pin = FakePin

firmware.main(iterations=len(SCENARIOS))

led = FakePin.instances[3]
actual = list(led._value_log)

if actual != expected:
    print("SIM_FAIL", {"temps": temps, "buttons": buttons, "actual": actual, "expected": expected})
    raise SystemExit(1)
if actual != expected:
    print("SIM_FAIL", {"temps": temps, "buttons": buttons, "actual": actual, "expected": expected})
    raise SystemExit(1)

print("SIM_OK", json.dumps({
    "scenarios": len(SCENARIOS),
    "temps": temps,
    "buttons": buttons,
    "led": actual,
    "firmware": str(pathlib.Path(ROOT, "main.py")),
}, ensure_ascii=False))
`;
}

function scenarioJson() {
  return JSON.stringify({
    name: '环境节点三场景',
    scenarios: [
      { name: '常温', tempC: 18, button: 1, expectLed: 0 },
      { name: '高温', tempC: 31, button: 1, expectLed: 1 },
      { name: '高温+按键消警', tempC: 35, button: 0, expectLed: 0 }
    ]
  }, null, 2);
}

function readme({ pins }) {
  return `# 固件（由 WishEDA 生成）

目标：ESP32-C3-MINI-1，MicroPython。

## 引脚

| 功能 | GPIO |
|---|---|
| I2C SDA | ${pins.I2C_SDA} |
| I2C SCL | ${pins.I2C_SCL} |
| LED | ${pins.LED} |
| 按键 | ${pins.BUTTON} |

## 文件

- \`config.py\`：引脚、阈值、循环周期。
- \`sht30.py\`：SHT30 最小驱动。
- \`main.py\`：读传感器、判断、驱动 LED；\`main(iterations=N)\` 便于主机仿真。
- \`sim/host_sim.py\`：不接硬件的三场景仿真。
- \`sim/scenario.json\`：常温、高温、高温+按键消警。

## 运行仿真

\`\`\`powershell
python firmware/sim/host_sim.py
\`\`\`

预期输出包含 \`SIM_OK\`，LED 序列为 \`[0, 1, 0]\`。

## 边界

这是可运行的软件骨架，不等于已经烧录到真实 PCB。上板前仍需：真实 EDA 网表/DRC 通过、封装核对、电源上电测试、传感器校准。
`;
}

export function buildFirmware({ outDir, productName, pins = PIN_MAP }) {
  const dir = path.join(outDir, 'firmware');
  const files = [];
  const put = (rel, text) => {
    const abs = path.join(dir, rel);
    write(abs, text);
    files.push(path.relative(outDir, abs).replace(/\\/g, '/'));
  };
  put('config.py', configPy({ productName }));
  put('main.py', mainPy());
  put('sht30.py', sht30Py());
  put('sim/host_sim.py', hostSimPy());
  put('sim/scenario.json', scenarioJson());
  put('README.md', readme({ pins }));
  return {
    ok: true,
    dir,
    files,
    pins: { ...pins },
    main: path.join(dir, 'main.py'),
    sim: path.join(dir, 'sim', 'host_sim.py'),
    command: 'python firmware/sim/host_sim.py'
  };
}
