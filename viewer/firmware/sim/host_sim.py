# 主机侧仿真：不接硬件，模拟 SHT30 和按键，跑真实固件 main.py。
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
