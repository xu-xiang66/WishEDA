// 规则选型目录：每条都带封装、尺寸、价格、选型理由和电气约束。
// 这里不是“LLM 凭空推荐”，而是可检查、可复现的候选库；后续可换成真实仓库库存 API。
export const PRODUCT_NAME = 'WishEDA 智能环境节点';

export const BLOCK_LABELS = {
  power: '电源',
  mcu: '主控',
  sensor: '传感',
  output: '输出',
  input: '输入',
  passive: '阻容'
};

export const BLOCK_COLORS = {
  power: 0xff8a5c,
  mcu: 0x5cc8ff,
  sensor: 0x7ee787,
  output: 0xffd166,
  input: 0xc792ea,
  passive: 0x94a3b8
};

// refs 的数量就是 BOM 数量；position 是相对 PCB 中心的 mm 坐标，z 由板面和器件高度自动算。
export const CATALOG = [
  {
    id: 'usb-c-16p',
    refs: ['J1'],
    name: 'USB-C 16Pin 母座',
    block: 'power',
    category: '连接器',
    package: 'SMD-16P',
    specs: '5V/3A · USB2.0 · 正反插',
    price: 1.2,
    required: true,
    defaultSelected: true,
    size: [9, 7.5, 3.2],
    position: [-25.9, 0],
    currentMa: 0,
    reason: '5V 输入，放在板边并把开口对到外壳前面；16Pin 比 6Pin 更适合后续加 CC 识别。'
  },
  {
    id: 'ams1117-3.3',
    refs: ['U1'],
    name: 'AMS1117-3.3 LDO',
    block: 'power',
    category: '稳压器',
    package: 'SOT-223',
    specs: '3.3V/800mA · dropout 1.1V',
    price: 0.35,
    required: true,
    defaultSelected: true,
    size: [6.5, 3.5, 1.8],
    position: [-18, 8],
    currentMa: 0,
    reason: '5V 降到 3.3V，800mA 对 ESP32-C3 + 传感器 + LED 有足够裕量；比 AMS1117-5.0 更适合本板。'
  },
  {
    id: 'esp32-c3-mini',
    refs: ['U2'],
    name: 'ESP32-C3-MINI-1',
    block: 'mcu',
    category: '无线主控',
    package: 'SMD-53',
    specs: 'RISC-V 160MHz · Wi-Fi/BLE5 · 3.3V',
    price: 9.5,
    required: true,
    defaultSelected: true,
    size: [13.2, 16.6, 2.4],
    position: [0, 0],
    currentMa: 350,
    reason: '单核 RISC-V、Wi-Fi/BLE、MicroPython 支持好；比 ESP32-S3 便宜，当前传感器节点够用。'
  },
  {
    id: 'cap-10uf',
    refs: ['C1', 'C2'],
    name: '10uF/10V X5R 电容',
    block: 'passive',
    category: '去耦',
    package: '0603',
    specs: '10uF ±10% · 10V · X5R',
    price: 0.02,
    required: true,
    defaultSelected: true,
    size: [1.6, 0.8, 0.8],
    position: [-19, 4],
    currentMa: 0,
    reason: 'LDO 输入/输出各一颗，压住上电和 Wi-Fi 发射时的电流瞬变。'
  },
  {
    id: 'cap-1uf',
    refs: ['C3'],
    name: '1uF/16V X7R 电容',
    block: 'passive',
    category: '去耦',
    package: '0603',
    specs: '1uF ±10% · 16V · X7R',
    price: 0.01,
    required: true,
    defaultSelected: true,
    size: [1.6, 0.8, 0.8],
    position: [-15, 4],
    currentMa: 0,
    reason: 'ESP32-C3 的 3V3 近端去耦，和 10uF 形成高低频搭配。'
  },
  {
    id: 'sht30',
    refs: ['U3'],
    name: 'SHT30-DIS 温湿度传感器',
    block: 'sensor',
    category: '温湿度',
    package: 'DFN-8 2.5×2.5',
    specs: '-40~125°C ±0.3°C · 0~100%RH ±3% · I2C 0x44',
    price: 6.8,
    required: true,
    defaultSelected: true,
    alternativeGroup: 'env-sensor',
    i2cAddress: 0x44,
    size: [2.5, 2.5, 0.9],
    position: [18, 8],
    currentMa: 1.5,
    reason: '默认推荐：精度比 AHT20 高，I2C 地址 0x44 不与其它候选冲突；适合做环境节点。'
  },
  {
    id: 'aht20',
    refs: ['U3'],
    name: 'AHT20 温湿度传感器',
    block: 'sensor',
    category: '温湿度',
    package: 'DFN-8 3×3',
    specs: '-40~85°C ±0.3°C · 0~100%RH ±2% · I2C 0x38',
    price: 2.5,
    required: false,
    defaultSelected: false,
    alternativeGroup: 'env-sensor',
    i2cAddress: 0x38,
    size: [3, 3, 1],
    position: [18, 8],
    currentMa: 1,
    reason: '降本替代：比 SHT30 便宜约 4 元，湿度和长期稳定性略低；与 SHT30 二选一。'
  },
  {
    id: 'bmp280',
    refs: ['U3'],
    name: 'BMP280 气压/温度传感器',
    block: 'sensor',
    category: '气压',
    package: 'LGA-8 2×2',
    specs: '300~1100hPa · I2C 0x76',
    price: 3.2,
    required: false,
    defaultSelected: false,
    alternativeGroup: 'env-sensor',
    i2cAddress: 0x76,
    size: [2, 2, 0.8],
    position: [18, 8],
    currentMa: 1,
    reason: '需要气压/海拔时选它；只有温度没有湿度，和 SHT30/AHT20 三选一。'
  },
  {
    id: 'ao3400',
    refs: ['Q1'],
    name: 'AO3400 N-MOSFET',
    block: 'output',
    category: '驱动',
    package: 'SOT-23',
    specs: '30V/5.7A · Rds(on) 28mΩ',
    price: 0.18,
    required: true,
    defaultSelected: true,
    size: [2.9, 2.4, 1.1],
    position: [12, -10],
    currentMa: 0,
    reason: 'ESP32 GPIO 不能直接灌 LED 电流，用低边 MOSFET 驱动，PWM 调光也留好了。'
  },
  {
    id: 'led-0603',
    refs: ['D1'],
    name: '红色 LED 0603',
    block: 'output',
    category: '指示',
    package: '0603',
    specs: '2.0V · 20mA · 红光',
    price: 0.05,
    required: true,
    defaultSelected: true,
    size: [1.6, 0.8, 0.6],
    position: [22, -12],
    currentMa: 20,
    reason: '状态指示；串 1k 限流，20mA 时亮度足够，也不把 LDO 裕量吃满。'
  },
  {
    id: 'res-1k',
    refs: ['R1'],
    name: '1kΩ 1% 电阻',
    block: 'passive',
    category: '限流',
    package: '0603',
    specs: '1kΩ · 1% · 1/10W',
    price: 0.01,
    required: true,
    defaultSelected: true,
    size: [1.6, 0.8, 0.6],
    position: [8, -12],
    currentMa: 0,
    reason: 'LED 限流：3.3V - 2.0V ≈ 1.3V / 1k ≈ 1.3mA 到 20mA 档，具体亮度可按实测换 220Ω。'
  },
  {
    id: 'res-4k7',
    refs: ['R2', 'R3'],
    name: '4.7kΩ 1% 电阻',
    block: 'passive',
    category: '上拉',
    package: '0603',
    specs: '4.7kΩ · 1% · I2C 上拉',
    price: 0.01,
    required: true,
    defaultSelected: true,
    size: [1.6, 0.8, 0.6],
    position: [8, 8],
    currentMa: 0,
    reason: 'I2C SDA/SCL 各一颗上拉到 3.3V；4.7k 对 100kHz~400kHz 都稳妥。'
  },
  {
    id: 'res-5k1',
    refs: ['R4', 'R5'],
    name: '5.1kΩ 1% 电阻',
    block: 'passive',
    category: 'USB-C CC',
    package: '0603',
    specs: '5.1kΩ · 1% · CC 下拉',
    price: 0.01,
    required: true,
    defaultSelected: true,
    size: [1.6, 0.8, 0.6],
    position: [-22, 5.5],
    currentMa: 0,
    reason: 'USB-C 作为受电端，CC1/CC2 各一颗 5.1k 下拉，才能让 PD/充电器正常输出 5V。'
  },
  {
    id: 'tact-sw',
    refs: ['SW1'],
    name: '6×6×5 轻触开关',
    block: 'input',
    category: '按键',
    package: 'THT 6×6',
    specs: '12V/50mA · 行程 0.25mm',
    price: 0.12,
    required: true,
    defaultSelected: true,
    size: [6, 6, 5],
    position: [-18, -12],
    currentMa: 0,
    reason: '本地消警/配网复用键；内部上拉，按下接地，固件里做 20ms 消抖。'
  },
  {
    id: 'buzzer-5v',
    refs: ['BZ1'],
    name: '5V 有源蜂鸣器',
    block: 'output',
    category: '声音',
    package: 'DIP 9×5.5',
    specs: '5V · 85dB · 30mA',
    price: 0.8,
    required: false,
    defaultSelected: false,
    size: [9, 5.5, 5.5],
    position: [24, 0],
    currentMa: 30,
    reason: '可选：高温报警时响；会增加 30mA 负载和 5.5mm 高度，默认不勾，避免过度设计。'
  }
];

export function catalogView(selectedIds) {
  const selected = new Set(selectedIds || []);
  return CATALOG.map((c) => ({
    id: c.id,
    refs: c.refs,
    name: c.name,
    block: c.block,
    blockLabel: BLOCK_LABELS[c.block] || c.block,
    category: c.category,
    package: c.package,
    specs: c.specs,
    price: c.price,
    required: !!c.required,
    recommended: !!c.defaultSelected,
    selected: selected.has(c.id),
    alternativeGroup: c.alternativeGroup || null,
    reason: c.reason
  }));
}

export function defaultSelection() {
  return CATALOG.filter((c) => c.defaultSelected).map((c) => c.id);
}

export function getCatalogItem(id) {
  return CATALOG.find((c) => c.id === id) || null;
}
