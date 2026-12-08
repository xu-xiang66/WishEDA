# MicroPython / ESP32-C3：读 SHT30，超过阈值点亮 LED；按键按下强制熄灯。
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
