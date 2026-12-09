// 开放式设计的第一层：目标解析与“有边界的候选库”。
// 这里只允许进入已经过真实 EDA 证据验证的块；未验证的块必须显式拒绝，
// 不能像旧版 applyWish 那样静默返回 noop。

import { CATALOG, BLOCK_LABELS, catalogView, defaultSelection, getCatalogItem } from '../product/catalog.mjs';

export const OPEN_DOMAIN = {
  id: 'low-voltage-mcu-sensor',
  label: '低压 MCU 传感器/控制板',
  power: 'USB-C 5V 输入 → AMS1117-3.3 → 3.3V 主轨',
  verifiedBlocks: [
    'USB-C 受电与 CC 下拉',
    'AMS1117-3.3 LDO',
    'ESP32-C3-MINI-1 主控',
    'SHT30 / AHT20 / BMP280 传感器',
    'LED + AO3400 低边驱动',
    '6×6 轻触按键',
    '0603 阻容'
  ],
  unverifiedBlocks: [
    'ESP32-S3（缺已验证符号/封装/参考板/DRC）',
    '继电器/电机/市电/高压（缺隔离、安规与验证块）',
    '锂电池与充电管理（缺充电、保护与热验证）',
    '显示屏/射频前端/多板背板（缺布局与接口验证）',
    '5V 有源蜂鸣器（缺 GPIO 驱动/三极管/续流，当前网表会常响）'
  ]
};

export const UNVERIFIED_CANDIDATES = [
  {
    id: 'esp32-s3',
    name: 'ESP32-S3',
    status: 'unverified',
    reason: '当前仓库没有 ESP32-S3 的已验证符号、封装、参考原理图、真实落位与 DRC 证据；不能拿“看起来能选”冒充可用。'
  },
  {
    id: 'relay-2ch',
    name: '两路继电器',
    status: 'unverified',
    reason: '继电器涉及线圈驱动、隔离、安规与市电爬电距离；当前没有验证块，也没有高压测试台。'
  },
  {
    id: 'buzzer-5v',
    name: '5V 有源蜂鸣器',
    status: 'unverified',
    reason: '当前 BOM 有蜂鸣器，但网表把 BZ1 直接接 VBUS/GND，没有 GPIO 驱动/三极管/续流；选它会导致常响或灌流不足。先补驱动块再开放。'
  },
  {
    id: 'battery-charger',
    name: '锂电池与充电管理',
    status: 'unverified',
    reason: '缺少充电 IC、保护、热设计与电池测试证据；不能作为新手默认电源。'
  },
  {
    id: 'display',
    name: '显示屏/OLED',
    status: 'unverified',
    reason: '缺少屏幕排线、背光、EMI 与结构开窗的验证块。'
  }
];

const UNSUPPORTED_RULES = [
  {
    re: /esp32[\s-]?s3|\bs3\b/i,
    code: 'UNVERIFIED_MCU',
    message: 'ESP32-S3 还没有经过真实验证的符号、封装、参考板与 DRC 证据。',
    nextStep: '先用 ESP32-C3 跑通；或新增 S3 验证块，完成真实落位/连网/DRC/生产资料后再开放。'
  },
  {
    re: /继电器|\brelay\b/i,
    code: 'UNVERIFIED_BLOCK',
    message: '两路继电器不在当前已验证块库中。',
    nextStep: '需要先补继电器驱动、隔离、安规间距和高压测试证据；不要直接把继电器线圈接到 GPIO。'
  },
  {
    re: /蜂鸣器|\bbuzzer\b/i,
    code: 'UNVERIFIED_BLOCK',
    message: '5V 有源蜂鸣器不在当前已验证块库中。',
    nextStep: '现有网表把 BZ1 直接接 VBUS/GND，没有 GPIO 驱动/三极管/续流，会常响或灌流不足；先补驱动块，再开放选件。'
  },
  {
    re: /电机|\bmotor\b|舵机|步进/i,
    code: 'UNVERIFIED_BLOCK',
    message: '电机/舵机负载不在当前已验证块库中。',
    nextStep: '需要补驱动、续流、电流裕量和热设计验证块。'
  },
  {
    re: /220\s*v|市电|交流电|高压|强电/i,
    code: 'UNSAFE_DOMAIN',
    message: '当前域只做低压 USB-C / 3.3V，不接市电或高压。',
    nextStep: '高压必须换用有安规认证的模块与隔离方案，并由具备资质的人复核；本工具不生成高压板。'
  },
  {
    re: /锂电|电池|充电管理|charger/i,
    code: 'UNVERIFIED_BLOCK',
    message: '锂电池与充电管理不在当前已验证块库中。',
    nextStep: '需要补充电 IC、保护、热设计与电池测试证据；当前请用 USB-C 5V 受电。'
  },
  {
    re: /显示屏|屏幕|oled|lcd|触摸屏/i,
    code: 'UNVERIFIED_BLOCK',
    message: '显示屏/OLED 不在当前已验证块库中。',
    nextStep: '需要补屏幕排线、背光、EMI 与结构开窗验证块。'
  },
  {
    re: /射频前端|\brf\b|天线布局|多板|背板/i,
    code: 'UNVERIFIED_BLOCK',
    message: '射频前端/天线布局/多板背板不在当前已验证块库中。',
    nextStep: '先做单板 ESP32-C3 的参考布局；射频与多板需要额外的阻抗、净空和连接器验证。'
  }
];

function uniqueBy(items, keyFn) {
  const seen = new Set();
  return items.filter((item) => {
    const key = keyFn(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function unsupportedFor(goal) {
  const text = String(goal || '');
  return uniqueBy(
    UNSUPPORTED_RULES.filter((rule) => rule.re.test(text)).map(({ re, ...rest }) => rest),
    (item) => `${item.code}:${item.message}`
  );
}

export function parseGoal(goal) {
  const text = String(goal || '').trim();
  const lower = text.toLowerCase();
  const unsupported = unsupportedFor(text);

  let sensor = 'sht30';
  if (/气压|海拔|bmp280/.test(lower)) sensor = 'bmp280';
  else if (/aht20|降本|便宜/.test(lower)) sensor = 'aht20';
  else if (/温湿度|温度|湿度|环境/.test(lower)) sensor = 'sht30';

  const wantsBuzzer = /蜂鸣器|\bbuzzer\b/.test(lower);
  const wantsEnclosure = /外壳|3d|打印|盒子|结构/.test(lower);
  const wireless = /wifi|wi-fi|无线|联网|上报|物联网/.test(lower);
  const budgetMatch = lower.match(/(?:预算|成本|不超过|控制在)\s*(\d+(?:\.\d+)?)\s*元?/);
  const qtyMatch = lower.match(/(\d+)\s*(?:件|台|套)/);

  return {
    goal: text,
    spec: {
      goal: text,
      domain: OPEN_DOMAIN.id,
      domainLabel: OPEN_DOMAIN.label,
      mcu: 'esp32-c3-mini',
      sensor,
      power: 'usb-c-5v',
      input: 'tact-sw',
      outputs: wantsBuzzer ? ['led-0603', 'buzzer-5v'] : ['led-0603'],
      enclosure: wantsEnclosure,
      wireless,
      budgetCny: budgetMatch ? Number(budgetMatch[1]) : null,
      targetQty: qtyMatch ? Number(qtyMatch[1]) : 1,
      requested: [
        /esp32[\s-]?c3|\bc3\b|esp32/.test(lower) ? 'ESP32 系列主控' : null,
        sensor === 'bmp280' ? '气压/海拔' : sensor === 'aht20' ? '降本温湿度' : '温湿度',
        wantsBuzzer ? '蜂鸣器报警' : null,
        wantsEnclosure ? '3D 打印外壳' : null,
        wireless ? 'WiFi 联网' : null
      ].filter(Boolean)
    },
    unsupported
  };
}

function altGroups() {
  const groups = new Map();
  for (const item of CATALOG) {
    if (!item.alternativeGroup) continue;
    if (!groups.has(item.alternativeGroup)) groups.set(item.alternativeGroup, []);
    groups.get(item.alternativeGroup).push(item);
  }
  return groups;
}

function chooseFromGroup(groupItems, wantedId, fallbackId) {
  if (wantedId && groupItems.some((item) => item.id === wantedId)) return wantedId;
  if (fallbackId && groupItems.some((item) => item.id === fallbackId)) return fallbackId;
  return groupItems.find((item) => item.defaultSelected)?.id || groupItems[0]?.id || null;
}

export function resolveSelection({ goal, selected } = {}) {
  const parsed = parseGoal(goal);
  if (parsed.unsupported.length) {
    return {
      ok: false,
      error: {
        code: parsed.unsupported[0].code,
        message: parsed.unsupported[0].message,
        nextStep: parsed.unsupported[0].nextStep
      },
      parsed,
      selectedIds: []
    };
  }

  const explicit = Array.isArray(selected) && selected.length > 0;
  const unverified = (selected || []).filter((id) => UNVERIFIED_CANDIDATES.some((item) => item.id === id));
  if (unverified.length) {
    const item = UNVERIFIED_CANDIDATES.find((candidate) => candidate.id === unverified[0]);
    return {
      ok: false,
      error: {
        code: 'UNVERIFIED_COMPONENT',
        message: `${item?.name || unverified[0]} 不在已验证块库中。`,
        nextStep: item?.reason || '先补验证块，再开放选择。'
      },
      parsed,
      selectedIds: []
    };
  }

  const unknown = (selected || []).filter((id) => !getCatalogItem(id));
  if (unknown.length) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_COMPONENT',
        message: `不认识的元件 id：${unknown.join(', ')}`,
        nextStep: `可选 id：${CATALOG.map((item) => item.id).join(', ')}`
      },
      parsed,
      selectedIds: []
    };
  }

  const groups = altGroups();
  const ids = new Set(explicit ? CATALOG.filter((item) => item.required).map((item) => item.id) : defaultSelection());

  if (explicit) {
    for (const id of selected) ids.add(id);
  } else {
    // 目标里的传感器偏好；默认 SHT30，明确说气压/降本则切到对应候选。
    const sensorGroup = groups.get('env-sensor') || [];
    const sensorId = chooseFromGroup(sensorGroup, parsed.spec.sensor, 'sht30');
    for (const item of sensorGroup) ids.delete(item.id);
    if (sensorId) ids.add(sensorId);
    if (parsed.spec.outputs.includes('buzzer-5v')) ids.add('buzzer-5v');
  }

  // 显式选择替代组时，先清掉同组旧默认，再做冲突检查。
  for (const groupItems of groups.values()) {
    const explicitInGroup = groupItems.filter((item) => (selected || []).includes(item.id));
    if (explicitInGroup.length > 1) {
      return {
        ok: false,
        error: {
          code: 'ALTERNATIVE_CONFLICT',
          message: `同一替代组只能选一个：${explicitInGroup.map((item) => item.name).join(' / ')}`,
          nextStep: `请只保留 ${groupItems.map((item) => `${item.id}(${item.name})`).join('、')} 中的一个。`
        },
        parsed,
        selectedIds: []
      };
    }
    if (explicitInGroup.length === 1) {
      for (const item of groupItems) {
        if (item.id !== explicitInGroup[0].id) ids.delete(item.id);
      }
    }
  }

  // 同一替代组只能留一个；显式选择优先，否则留默认。
  for (const groupItems of groups.values()) {
    const chosen = groupItems.filter((item) => ids.has(item.id));
    if (chosen.length > 1) {
      return {
        ok: false,
        error: {
          code: 'ALTERNATIVE_CONFLICT',
          message: `同一替代组只能选一个：${chosen.map((item) => item.name).join(' / ')}`,
          nextStep: `请只保留 ${groupItems.map((item) => `${item.id}(${item.name})`).join('、')} 中的一个。`
        },
        parsed,
        selectedIds: []
      };
    }
    if (!chosen.length) {
      const fallback = groupItems.find((item) => item.defaultSelected) || groupItems[0];
      if (fallback) ids.add(fallback.id);
    }
  }

  // 必需的非替代件永远补齐；新手可以少选，但不能少电源/主控。
  for (const item of CATALOG) {
    if (item.required && !item.alternativeGroup) ids.add(item.id);
  }

  const selectedIds = CATALOG.filter((item) => ids.has(item.id)).map((item) => item.id);
  const warnings = [];
  if (!explicit && parsed.spec.sensor === 'aht20' && !selectedIds.includes('aht20')) {
    warnings.push('目标提到降本，但 AHT20 未进入选择；请显式 --select aht20。');
  }
  if (parsed.spec.budgetCny != null) {
    const total = CATALOG.filter((item) => selectedIds.includes(item.id))
      .reduce((sum, item) => sum + item.price * item.refs.length, 0);
    if (total > parsed.spec.budgetCny) warnings.push(`当前默认 BOM 约 ¥${total.toFixed(2)}，超过目标预算 ¥${parsed.spec.budgetCny}。`);
  }

  return { ok: true, parsed, selectedIds, warnings };
}

export function candidatesFor(selectedIds = []) {
  const selected = new Set(selectedIds);
  const unverified = new Map(UNVERIFIED_CANDIDATES.map((item) => [item.id, item]));
  return catalogView(selectedIds).map((item) => {
    const blocked = unverified.get(item.id);
    return {
      ...item,
      selected: selected.has(item.id),
      status: blocked ? 'unverified' : 'verified',
      selectable: !blocked,
      reason: blocked?.reason || item.reason
    };
  });
}

export function selectedItems(selectedIds) {
  const set = new Set(selectedIds);
  return CATALOG.filter((item) => set.has(item.id));
}

export function groupSummary() {
  return {
    domain: OPEN_DOMAIN,
    unverified: UNVERIFIED_CANDIDATES,
    groups: Object.fromEntries(
      Array.from(altGroups().entries()).map(([key, items]) => [
        key,
        items.map((item) => ({ id: item.id, name: item.name, selectedByDefault: !!item.defaultSelected }))
      ])
    )
  };
}

export const OPEN_BLOCK_LABELS = BLOCK_LABELS;
