// 许愿式目标分类：先判断“这句话属于哪个域”，再决定能不能进入已验证块库。
// 这里故意保守：混合域、移动机器人、带电/高压/显示/射频等一律不冒充低压板。

import { detectMobileGoal } from './assess.mjs';

const LOW_VOLTAGE_HITS = [
  { re: /温湿度|温度|湿度|环境监测|气压|海拔/i, label: '环境传感' },
  { re: /esp32|mcu|单片机|主控|微控制器/i, label: 'MCU 主控' },
  { re: /usb-?c|5v|3\.3v|ldo|低压电源/i, label: '低压供电' },
  { re: /led|指示灯|按键|按钮|蜂鸣器/i, label: '指示/交互' },
  { re: /wifi|wi-fi|联网|上报|物联网|ble/i, label: '联网' },
  { re: /pcb|电路板|控制板|传感器板/i, label: '板级硬件' }
];

const OUT_OF_DOMAIN_HITS = [
  { re: /电机|舵机|步进|轮子|轮组|底盘|驱动/i, label: '电机/运动' },
  { re: /继电器|220\s*v|市电|交流电|高压|强电/i, label: '高压/强电' },
  { re: /锂电|电池|充电|bms/i, label: '电池/充电' },
  { re: /显示屏|屏幕|oled|lcd|触摸屏/i, label: '显示' },
  { re: /摄像头|视觉|雷达|激光|tof|深度相机/i, label: '感知/视觉' },
  { re: /射频|天线|\brf\b|音频|喇叭|麦克风/i, label: '射频/音频' },
  { re: /机械臂|机器人|小车|行李|载物|折叠|结构件/i, label: '机械/移动' }
];

function labels(items) {
  return [...new Set(items.map((item) => item.label))];
}

export function classifyGoal(goal) {
  const text = String(goal || '').trim();
  const mobile = detectMobileGoal(text);
  if (mobile.matched) {
    return {
      id: 'mobile-follow-cart',
      label: mobile.productClass.label,
      confidence: 0.95,
      evidence: ['轮组/驱动/跟随/避障/遥控等移动平台语义同时出现', '不是单块低压传感器板'],
      unknowns: ['载重/速度/场景/电池/遥控安全策略'],
      mixed: false,
      mobile: true
    };
  }

  const lowHits = LOW_VOLTAGE_HITS.filter((item) => item.re.test(text));
  const riskHits = OUT_OF_DOMAIN_HITS.filter((item) => item.re.test(text));
  const lowLabels = labels(lowHits);
  const riskLabels = labels(riskHits);

  if (lowHits.length && riskHits.length === 0) {
    return {
      id: 'low-voltage-mcu-sensor',
      label: '低压 MCU 传感器/控制板',
      confidence: 0.86,
      evidence: lowLabels,
      unknowns: [],
      mixed: false,
      mobile: false
    };
  }

  if (lowHits.length && riskHits.length) {
    return {
      id: 'unknown',
      label: '混合/未验证域',
      confidence: 0.42,
      evidence: [...lowLabels, ...riskLabels],
      unknowns: riskLabels,
      mixed: true,
      mobile: false
    };
  }

  return {
    id: 'unknown',
    label: riskLabels.length ? `未验证域：${riskLabels.join('、')}` : (text ? '未分类目标' : '空目标'),
    confidence: text ? (riskLabels.length ? 0.36 : 0.24) : 0,
    evidence: riskLabels,
    unknowns: riskLabels.length ? riskLabels : ['产品功能', '输入/输出', '供电与环境', '尺寸/成本/数量'],
    mixed: false,
    mobile: false
  };
}

export { LOW_VOLTAGE_HITS, OUT_OF_DOMAIN_HITS };
