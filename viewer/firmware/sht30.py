# SHT30 最小 I2C 驱动（单次测量，高重复性）
class SHT30:
    def __init__(self, i2c, address=0x44):
        self.i2c = i2c
        self.address = address

    def read(self):
        self.i2c.writeto(self.address, b"\x2c\x06")
        data = self.i2c.readfrom(self.address, 6)
        raw_t = (data[0] << 8) | data[1]
        raw_h = (data[3] << 8) | data[4]
        temp_c = -45.0 + 175.0 * raw_t / 65535.0
        humidity = 100.0 * raw_h / 65535.0
        return temp_c, humidity
