/* WishEDA 许愿画布：把一句话和逐题选择变成可看的“概念包络”。
 * 注意：这是沟通用示意，不是 CAD/B-rep，也不是可制造结构。
 */
(() => {
  'use strict';

  const C = {
    chassis: 0xff8a5c,
    wheel: 0xffb45c,
    battery: 0xf2c14e,
    board: 0x55e0b0,
    sensor: 0x62c9ff,
    shell: 0x7b9aa8,
    ui: 0xb18cff,
    power: 0xf0a35e,
    actuator: 0xff6b6b,
    antenna: 0x7ce0c0,
    connector: 0x9fb3c8
  };

  function textOf(goal, session) {
    return `${goal || ''} ${session?.classification?.id || ''} ${session?.classification?.label || ''}`;
  }

  function kindOf(goal, session) {
    const t = textOf(goal, session);
    if (/mobile-follow|robot|机器人|小车|底盘|跟随|行李架|机械臂|云台/i.test(t)) return 'robot';
    if (/低电压|环境|温湿度|空气|传感|监测|pm2\.?5/i.test(t)) return 'sensor';
    if (/灯|照明|台灯|lamp/i.test(t)) return 'lamp';
    if (/音箱|音频|麦克风|喇叭|语音/i.test(t)) return 'audio';
    if (/屏|显示|display/i.test(t)) return 'display';
    return 'device';
  }

  const TYPE = {
    robot: '运动 / 机器人平台',
    sensor: '环境传感节点',
    lamp: '照明设备',
    audio: '音频 / 语音设备',
    display: '显示 / 交互设备',
    device: '通用电子设备'
  };

  function add(parts, id, label, size, pos, color, role, extra = {}) {
    parts.push({ id, label, size, pos, color, role, ...extra });
  }

  function answer(session, answers, qid) {
    const q = session?.questions?.find((x) => x.id === qid);
    const id = answers?.[qid];
    return q?.options?.find((o) => o.id === id) || null;
  }

  function optionText(session, answers, qid) {
    return answer(session, answers, qid)?.label || '';
  }

  function allAnsweredText(session, answers) {
    if (!session?.questions) return '';
    return session.questions
      .map((q) => answer(session, answers, q.id)?.label || '')
      .filter(Boolean)
      .join(' · ');
  }

  function knownFromGoal(goal) {
    const out = [];
    const addIf = (re, text) => { if (re.test(goal || '') && !out.includes(text)) out.push(text); };
    addIf(/USB-?C/i, 'USB-C 供电');
    addIf(/外部\s*5v|5v\s*电源/i, '外部 5V');
    addIf(/电池|锂电|充电/i, '电池/充电');
    addIf(/WiFi|BLE|无线/i, 'WiFi / BLE');
    addIf(/3D|打印|外壳|盒子/i, '3D 打印外壳');
    addIf(/预算\s*\d+|不超过\s*\d+|控制在\s*\d+/i, '有预算约束');
    addIf(/\d+\s*(?:kg|公斤)/i, '有载重约束');
    addIf(/避障|跟随|遥控|急停/i, '有运动/安全约束');
    return out.length ? out : ['只说了目标，其他还没定'];
  }

  function baseParts(kind, ctx) {
    const { w, d, h, withShell, power, comms, sensorLabel, display, robot } = ctx;
    const parts = [];
    if (kind === 'robot') {
      add(parts, 'chassis', '底盘', [w, d, 30], [0, 0, 45], C.chassis, 'motion', { labelOn: true });
      const wx = w / 2 + 8;
      const wy = d / 2 - 20;
      for (const [id, x, y] of [['wheel-fl', -wx, wy], ['wheel-fr', wx, wy], ['wheel-rl', -wx, -wy], ['wheel-rr', wx, -wy]]) {
        add(parts, id, '轮组', [22, 22, 56], [x, y, 28], C.wheel, 'motion', { shape: 'cylinder', radius: 28, length: 22 });
      }
      add(parts, 'battery', '电池包', robot.batterySize || [96, 62, 48], [-w * 0.22, 0, 90], C.battery, 'power', { labelOn: true });
      add(parts, 'controller', '主控板', [76, 56, 12], [w * 0.2, 0, 75], C.board, 'board');
      add(parts, 'sensor', sensorLabel || '传感器', [46, 38, 22], [0, -d * 0.28, 108], C.sensor, 'sensor', { labelOn: true });
      add(parts, 'mast', '传感器支架', [14, 14, 74], [0, -d * 0.28, 142], C.connector, 'structure');
      if (robot.estop) add(parts, 'estop', '急停', [22, 22, 28], [w * 0.36, d * 0.34, 78], C.actuator, 'safety', { labelOn: true });
      if (robot.lidar) add(parts, 'lidar', '深度/避障', [54, 42, 22], [0, d * 0.3, 150], C.sensor, 'sensor', { labelOn: true });
      if (robot.remote) add(parts, 'remote', '遥控接收', [12, 12, 48], [w * 0.36, d * 0.34, 112], C.antenna, 'radio');
      if (withShell) add(parts, 'shell', '外壳', [w + 8, d + 8, 14], [0, 0, 70], C.shell, 'shell', { opacity: 0.16 });
      return parts;
    }

    if (kind === 'lamp') {
      add(parts, 'base', '底座', [w, d, 18], [0, 0, 9], C.chassis, 'structure', { labelOn: true });
      add(parts, 'stem', '灯杆', [12, 12, h - 55], [0, 0, (h - 55) / 2 + 18], C.connector, 'structure');
      add(parts, 'shade', '灯罩', [w * 0.8, d * 0.8, 34], [0, 0, h - 18], C.shell, 'shell', { opacity: 0.28, labelOn: true });
      add(parts, 'led', 'LED 光源', [w * 0.45, d * 0.45, 5], [0, 0, h - 38], C.battery, 'output');
      add(parts, 'driver', '驱动板', [44, 30, 12], [0, 0, 24], C.board, 'board');
      if (power === 'battery') add(parts, 'battery', '电池', [44, 30, 16], [0, 0, 10], C.battery, 'power');
      if (comms === 'wifi') add(parts, 'antenna', '无线', [8, 8, 26], [w * 0.32, 0, 32], C.antenna, 'radio');
      return parts;
    }

    if (kind === 'audio') {
      if (withShell) add(parts, 'shell', '外壳', [w, d, h], [0, 0, h / 2], C.shell, 'shell', { opacity: 0.16, labelOn: true });
      add(parts, 'board', '主控板', [70, 52, 5], [0, 0, 12], C.board, 'board');
      add(parts, 'speaker', '喇叭', [52, 52, 12], [0, -d * 0.34, h * 0.55], C.connector, 'output', { labelOn: true });
      add(parts, 'mic', '麦克风', [10, 10, 6], [w * 0.28, d * 0.2, h * 0.7], C.sensor, 'sensor');
      if (power === 'battery') add(parts, 'battery', '电池', [46, 30, 18], [0, 0, 10], C.battery, 'power');
      if (comms === 'wifi') add(parts, 'antenna', '无线', [8, 8, 28], [w * 0.3, 0, h * 0.68], C.antenna, 'radio');
      return parts;
    }

    if (kind === 'display') {
      if (withShell) add(parts, 'shell', '外壳', [w, d, h], [0, 0, h / 2], C.shell, 'shell', { opacity: 0.16 });
      add(parts, 'board', '主控板', [80, 58, 5], [0, 0, 12], C.board, 'board');
      add(parts, 'screen', '显示屏', [w * 0.78, d * 0.08, h * 0.58], [0, -d * 0.46, h * 0.55], C.ui, 'ui', { labelOn: true });
      add(parts, 'sensor', sensorLabel || '环境传感', [16, 12, 6], [w * 0.28, d * 0.28, h * 0.28], C.sensor, 'sensor');
      if (power === 'battery') add(parts, 'battery', '电池', [40, 28, 16], [0, 0, 10], C.battery, 'power');
      if (comms === 'wifi') add(parts, 'antenna', '无线', [8, 8, 26], [w * 0.32, 0, h * 0.72], C.antenna, 'radio');
      return parts;
    }

    // sensor / device
    if (withShell) add(parts, 'shell', '外壳', [w, d, h], [0, 0, h / 2], C.shell, 'shell', { opacity: 0.16 });
    add(parts, 'board', '主控板', [w * 0.76, d * 0.72, 5], [0, 0, 12], C.board, 'board', { labelOn: true });
    add(parts, 'sensor', sensorLabel || '传感器', [16, 12, 7], [0, -d * 0.18, 21], C.sensor, 'sensor', { labelOn: true });
    add(parts, 'usb', power === 'usb' ? 'USB-C' : '电源接口', [12, 9, 6], [-w * 0.43, 0, 14], C.power, 'power', { labelOn: false });
    add(parts, 'led', '状态灯', [6, 6, 5], [w * 0.32, d * 0.22, 19], C.ui, 'ui');
    if (display) add(parts, 'screen', '小屏', [w * 0.42, 4, h * 0.55], [0, -d * 0.48, h * 0.55], C.ui, 'ui');
    if (power === 'battery') add(parts, 'battery', '电池', [42, 30, 16], [0, d * 0.2, 10], C.battery, 'power', { labelOn: true });
    if (power === 'dc') add(parts, 'dc', 'DC 输入', [14, 10, 7], [-w * 0.43, 0, 14], C.power, 'power');
    if (comms === 'wifi') add(parts, 'antenna', '无线', [7, 7, 24], [w * 0.32, d * 0.22, h * 0.72], C.antenna, 'radio');
    if (comms === 'wired') add(parts, 'connector', '有线接口', [12, 9, 6], [w * 0.42, 0, 14], C.connector, 'connector');
    return parts;
  }

  function build({ goal = '', session = null, answers = {}, stage = 'goal', pendingLabel = '' } = {}) {
    const kind = kindOf(goal, session);
    const type = TYPE[kind] || TYPE.device;
    const a = (qid) => optionText(session, answers, qid);
    const answeredCount = session?.questions?.filter((q) => answers?.[q.id]).length || 0;
    const total = session?.questions?.length || 0;

    let w = 100;
    let d = 80;
    let h = 46;
    if (kind === 'robot') { w = 220; d = 180; h = 210; }
    if (kind === 'sensor') { w = 90; d = 60; h = 30; }
    if (kind === 'lamp') { w = 120; d = 120; h = 220; }
    if (kind === 'audio') { w = 100; d = 100; h = 80; }
    if (kind === 'display') { w = 120; d = 80; h = 90; }

    const robot = {
      batterySize: [96, 62, 48],
      estop: true,
      lidar: false,
      remote: true
    };

    if (kind === 'robot') {
      const load = a('C-01');
      if (/50\s*kg/.test(load)) { w = 260; d = 210; h = 240; robot.batterySize = [120, 72, 54]; }
      if (/100\s*kg/.test(load)) { w = 320; d = 250; h = 280; robot.batterySize = [150, 86, 60]; }
      const scene = a('C-02');
      if (/机场|车站|人群/.test(scene)) { h += 20; robot.lidar = true; }
      if (/园区|人行道|户外/.test(scene)) { robot.lidar = true; }
      if (/档位保持/.test(a('C-03'))) robot.estop = true;
      if (/两者都要/.test(a('C-03'))) { robot.estop = true; robot.remote = true; }
      if (/36v/.test(a('C-04'))) robot.batterySize = [robot.batterySize[0] + 12, robot.batterySize[1] + 6, robot.batterySize[2] + 6];
      if (/不接受/.test(a('C-06'))) robot.estop = true;
    }

    let power = 'usb';
    const ptext = `${a('W-01')} ${a('G-02')} ${a('C-04')}`;
    if (/电池|锂电/i.test(ptext)) power = 'battery';
    else if (/外部|12v|24v|dc/i.test(ptext)) power = 'dc';
    else if (/市电|高压/i.test(ptext)) power = 'mains';

    let comms = 'offline';
    const ctext = `${a('G-03')} ${goal}`;
    if (/wifi|ble|无线/i.test(ctext)) comms = 'wifi';
    else if (/wired|有线|串口|网口/i.test(ctext)) comms = 'wired';

    const shellText = `${a('W-03')} ${a('G-04')}`;
    const withShell = !/先不做|不做|none|no shell/i.test(shellText) && !(kind === 'robot');
    const sensorLabel = /aht20/i.test(a('W-02')) ? 'AHT20 温湿度'
      : /bmp280/i.test(a('W-02')) ? 'BMP280 气压'
        : /sht30|温湿度/i.test(`${a('W-02')} ${goal}`) ? 'SHT30 温湿度'
          : '传感器';
    const display = /屏|显示|pm2\.?5|空气/i.test(goal) || /display/i.test(kind);

    if (kind === 'robot') {
      // 机器人默认显示轮组/电池/主控/传感器；这是“系统包络”，不是可制造底盘。
      h = Math.max(h, 210);
    }

    const parts = baseParts(kind, { w, d, h, withShell, power, comms, sensorLabel, display, robot });
    const unknown = session?.questions
      ? session.questions.filter((q) => !answers?.[q.id]).map((q) => q.prompt.replace(/[？?。].*$/, '')).slice(0, 4)
      : (kind === 'robot'
        ? ['载重/速度', '使用场景', '遥控安全策略', '供电电压', '是否先做台架']
        : ['供电方式', '传感器/执行器', '通信方式', '外壳', '预算/数量']);

    const known = knownFromGoal(goal);
    if (power === 'dc') {
      for (let i = 0; i < known.length; i += 1) if (known[i] === 'USB-C 供电') known[i] = '外部 5V';
    }
    if (power === 'battery') {
      for (let i = 0; i < known.length; i += 1) if (known[i] === 'USB-C 供电') known[i] = '电池/充电';
    }
    if (!withShell) {
      for (let i = known.length - 1; i >= 0; i -= 1) if (known[i] === '3D 打印外壳') known.splice(i, 1);
    }
    if (withShell && !known.includes('3D 打印外壳')) known.push('3D 打印外壳');
    const selected = allAnsweredText(session, answers);
    if (selected) known.push(selected);
    const title = kind === 'robot' ? '自动跟随底盘（概念包络）'
      : kind === 'sensor' ? '环境传感节点（概念包络）'
        : kind === 'lamp' ? '照明设备（概念包络）'
          : kind === 'audio' ? '音频设备（概念包络）'
            : kind === 'display' ? '显示交互设备（概念包络）'
              : '电子设备（概念包络）';

    const status = stage === 'goal'
      ? '第一版轮廓：只来自你的一句话，待确认'
      : stage === 'question'
        ? `待确认：${pendingLabel || '这一步的选择'}`
        : stage === 'plan'
          ? '设计计划已生成；轮廓只用于检查，不是可制造结构'
          : stage === 'package'
            ? '交付包已生成；概念图不代表生产文件'
            : '需要评估';

    return {
      schema: 'wisheda.wish-concept.v1',
      title,
      kind,
      type,
      envelope: { w: Math.round(w), d: Math.round(d), h: Math.round(h) },
      parts,
      brief: {
        heard: goal || '（还没说目标）',
        type,
        known: Array.from(new Set(known)).slice(0, 5),
        unknown: unknown.length ? unknown : ['关键项已确认'],
        progress: total ? `${answeredCount}/${total} 个关键选择已确认` : '尚未开始问答'
      },
      status,
      stage,
      pendingLabel
    };
  }

  function partKey(p) {
    return `${p.id}|${p.label}|${p.size?.join('x')}`;
  }

  function fromAgent(spec, prev) {
    const product = TYPE[spec?.product] ? spec.product : 'device';
    const envelope = spec?.envelope || { w: 120, d: 90, h: 50 };
    const parts = (spec?.components || []).map((c, i) => ({
      id: c.id || `part-${i + 1}`,
      label: c.label || c.kind || `元件 ${i + 1}`,
      kind: c.kind || 'generic',
      size: c.size || [10, 10, 5],
      pos: c.pos || [0, 0, (c.size?.[2] || 5) / 2],
      color: c.color || '#62c9ff',
      role: c.role || 'part',
      labelOn: Boolean(c.labelOn)
    }));
    const major = parts.filter((p) => p.labelOn).slice(0, 4).map((p) => p.label);
    const concept = {
      schema: 'wisheda.wish-concept.v2',
      source: 'agent',
      title: spec?.title || '对话中的产品',
      kind: product,
      type: TYPE[product] || TYPE.device,
      envelope,
      parts,
      pcb: spec?.pcb || null,
      brief: {
        heard: spec?.heard || '（还没说目标）',
        type: TYPE[product] || TYPE.device,
        known: (major.length ? major : parts.slice(0, 4).map((p) => p.label)).slice(0, 5),
        unknown: spec?.questions?.length ? spec.questions : ['下一步由你决定'],
        progress: `Agent 场景 · ${parts.length} 个元件`
      },
      status: '视觉仿真 · 由对话生成；不是可制造结构',
      stage: 'chat',
      pendingLabel: ''
    };
    concept.changes = spec?.changes?.length
      ? spec.changes.map((s) => String(s || '').replace(/^\s*([+\-~])\s*[+\-~]?\s*/, '$1 ').trim()).filter(Boolean).slice(0, 6)
      : diff(prev, concept);
    return concept;
  }

  function diff(prev, next) {
    if (!prev) {
      const major = (next.parts || []).filter((p) => p.labelOn).slice(0, 4).map((p) => p.label);
      return [`新建设计：${next.title}`, `加入：${major.join(' / ') || '主体轮廓'}`, `包络：${next.envelope.w} × ${next.envelope.d} × ${next.envelope.h} mm`];
    }
    const out = [];
    const oldMap = new Map((prev.parts || []).map((p) => [p.id, p]));
    const newMap = new Map((next.parts || []).map((p) => [p.id, p]));
    for (const [id, p] of newMap) {
      const old = oldMap.get(id);
      if (!old) { out.push(`+ ${p.label}`); continue; }
      if (partKey(old) !== partKey(p)) out.push(`~ ${p.label}：${old.size?.join('×')} → ${p.size?.join('×')}`);
    }
    for (const [id, p] of oldMap) if (!newMap.has(id)) out.push(`- ${p.label}`);
    const a = prev.envelope || {};
    const b = next.envelope || {};
    if (a.w !== b.w || a.d !== b.d || a.h !== b.h) out.push(`~ 包络：${a.w}×${a.d}×${a.h} → ${b.w}×${b.d}×${b.h} mm`);
    if (JSON.stringify(prev.pcb || null) !== JSON.stringify(next.pcb || null)) out.push('~ PCB 排版 / 走线已更新');
    if (!out.length) out.push(`= ${next.pendingLabel || '形状不变'}：只更新说明/状态`);
    return out.slice(0, 6);
  }

  window.WishEDAConcept = { build, fromAgent, diff, kindOf, TYPE };
})();
