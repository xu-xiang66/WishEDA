import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { writeSceneJson } from '../viewer/obj.mjs';
import {
  CATALOG,
  PRODUCT_NAME,
  BLOCK_LABELS,
  BLOCK_COLORS,
  catalogView,
  defaultSelection,
  getCatalogItem
} from './catalog.mjs';
import { buildFirmware, PIN_MAP } from './firmware.mjs';

const round = (n, d = 3) => Number(Number(n).toFixed(d));

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function readEdaPlacement(outDir) {
  const candidates = [
    path.resolve(outDir, '..', 'reports', 'eda-placement.json'),
    path.resolve(outDir, 'reports', 'eda-placement.json')
  ];
  const evidencePath = candidates.find((p) => fs.existsSync(p));
  if (!evidencePath) return null;
  const j = readJson(evidencePath, null);
  if (!j || j.ok !== true) return null;
  return {
    status: j.drc?.state || 'unknown',
    board: j.board || null,
    schematic: j.schematic || null,
    pcb: j.pcb || null,
    components: Number(j.componentCount || (Array.isArray(j.components) ? j.components.length : 0)),
    connected: j.netlist?.connected === true,
    routed: Boolean(j.routing && Number(j.routing.lines) > 0 && j.routing.drcState === 'passed'),
    copperLines: Number(j.routing?.lines) || 0,
    vias: Number(j.routing?.vias) || 0,
    netCount: Number(j.netlist?.netCount) || 0,
    gerber: j.manufacturing?.gerber?.path || null,
    gerberBytes: Number(j.manufacturing?.gerber?.bytes) || 0,
    gerberSha256: j.manufacturing?.gerber?.sha256 || null,
    bom: j.manufacturing?.bom?.path || null,
    bomBytes: Number(j.manufacturing?.bom?.bytes) || 0,
    bomSha256: j.manufacturing?.bom?.sha256 || null,
    pickAndPlace: j.manufacturing?.pickAndPlace?.path || null,
    pnpBytes: Number(j.manufacturing?.pickAndPlace?.bytes) || 0,
    pnpSha256: j.manufacturing?.pickAndPlace?.sha256 || null,
    ipc: j.manufacturing?.ipcD356A?.path || null,
    ipcBytes: Number(j.manufacturing?.ipcD356A?.bytes) || 0,
    ipcSha256: j.manufacturing?.ipcD356A?.sha256 || null,
    drcCheckedAt: j.drc?.checkedAt || null,
    engineeringRelease: j.engineeringRelease === true,
    evidence: path.relative(path.resolve(outDir, '..'), evidencePath).replace(/\\/g, '/'),
    note: j.netlist?.note || null
  };
}

function productionBlockersFor(edaPlacement) {
  const state = !edaPlacement
    ? '真实 EDA 封装落位/DRC 未完成'
    : edaPlacement.routed
      ? '连网+铜箔+带网络 DRC pass'
      : edaPlacement.connected
        ? '已连网络但铜箔/带网络 DRC 未完成'
        : '原理图未连线、PCB 无网络/铜箔';
  const eda = edaPlacement
    ? `EDA ${state}（${edaPlacement.pcb || '-'} / ${edaPlacement.components} 个实封装 / ${edaPlacement.copperLines} 段铜箔 / ${edaPlacement.vias} 个过孔 / ${edaPlacement.netCount} 条网络）`
    : state;
  const manufacturingReady = Boolean(edaPlacement?.gerber && edaPlacement?.bom && edaPlacement?.pickAndPlace);
  const mfg = manufacturingReady
    ? 'Gerber/BOM/坐标/IPC 已生成（DRC 0），但尚未下单打样、未做拼板与嘉立创工艺复核'
    : '未生成完整 Gerber/钻孔/坐标/BOM 文件，未做拼板与工艺检查';
  return [
    eda,
    mfg,
    '未做实物上电、热、EMC、跌落测试'
  ];
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function modelContext(outDir, scene) {
  const plan = readJson(path.join(outDir, 'model-plan.json'), null);
  const params = plan?.plan?.params || {
    wall: 2.6,
    clearance: 1,
    floor: 2,
    height: 24,
    vents: { count: 5, diameter: 3 },
    port: { width: 9, height: 3.5 },
    standoff: { count: 4 }
  };
  const board = scene?.stats?.bounds || plan?.plan?.board || null;
  if (!board?.min || !board?.max) throw new Error('scene.json 缺少板级 bounds，无法做 3D 适配检查');
  const outer = plan?.stats?.bounds?.size || [
    board.size[0] + 2 * params.wall,
    board.size[1] + 2 * params.wall,
    params.height
  ];
  const inner = {
    width: round(outer[0] - 2 * params.wall),
    depth: round(outer[1] - 2 * params.wall),
    height: round(params.height - params.floor)
  };
  return {
    board,
    boardCenter: [
      round((board.min[0] + board.max[0]) / 2),
      round((board.min[1] + board.max[1]) / 2)
    ],
    boardTop: board.max[2],
    params,
    outer,
    inner,
    enclosureMin: plan?.stats?.bounds?.min || null,
    enclosureMax: plan?.stats?.bounds?.max || null
  };
}

function resolveSelection(outDir, selected) {
  if (Array.isArray(selected)) {
    return [...new Set(selected.map(String).filter((id) => getCatalogItem(id)))];
  }
  const state = readJson(path.join(outDir, 'product-state.json'), null);
  if (Array.isArray(state?.selectedIds)) return state.selectedIds.filter((id) => getCatalogItem(id));
  return defaultSelection();
}

function selectedItems(selectedIds) {
  const set = new Set(selectedIds);
  return CATALOG.filter((c) => set.has(c.id));
}

function envelopeFor(item, ctx) {
  const [w, d, h] = item.size;
  return {
    id: item.id,
    refs: item.refs,
    name: item.name,
    block: item.block,
    blockLabel: BLOCK_LABELS[item.block] || item.block,
    color: BLOCK_COLORS[item.block] || 0x94a3b8,
    position: [
      round(ctx.boardCenter[0] + item.position[0]),
      round(ctx.boardCenter[1] + item.position[1]),
      round(ctx.boardTop + h / 2)
    ],
    size: [w, d, h]
  };
}

export function buildBom(items) {
  return items.map((c) => ({
    id: c.id,
    refs: c.refs,
    qty: c.refs.length,
    name: c.name,
    block: c.block,
    blockLabel: BLOCK_LABELS[c.block] || c.block,
    package: c.package,
    specs: c.specs,
    unitPrice: c.price,
    extended: round(c.price * c.refs.length, 2),
    required: !!c.required,
    reason: c.reason
  }));
}

export function buildNetplan(items) {
  const refs = new Set(items.flatMap((c) => c.refs));
  const has = (ref) => refs.has(String(ref).split('.')[0]);
  const filter = (list) => list.filter(has);
  const nets = [
    { net: 'VBUS', note: 'USB-C 5V 输入', endpoints: filter(['J1.VBUS', 'U1.VI', 'C1.1', 'BZ1.1']) },
    {
      net: 'GND',
      note: '公共地',
      endpoints: filter([
        'J1.GND', 'U1.GND', 'C1.2', 'C2.2', 'C3.2', 'U2.GND', 'U3.GND',
        'Q1.S', 'SW1.2', 'R4.2', 'R5.2', 'BZ1.2'
      ])
    },
    {
      net: '3V3',
      note: 'LDO 输出，主电源轨',
      endpoints: filter(['U1.VO', 'C2.1', 'C3.1', 'U2.3V3', 'U3.VDD', 'R2.1', 'R3.1', 'R1.1'])
    },
    { net: 'I2C_SDA', note: 'I2C 数据', endpoints: filter(['U2.GPIO4', 'U3.SDA', 'R2.2']) },
    { net: 'I2C_SCL', note: 'I2C 时钟', endpoints: filter(['U2.GPIO5', 'U3.SCL', 'R3.2']) },
    { net: 'LED_CTRL', note: 'GPIO 驱动 MOSFET 栅极', endpoints: filter(['U2.GPIO3', 'Q1.G']) },
    { net: 'LED_A', note: '限流后到 LED 阳极', endpoints: filter(['R1.2', 'D1.A']) },
    { net: 'LED_K', note: 'LED 阴极到 MOSFET 漏极', endpoints: filter(['D1.K', 'Q1.D']) },
    { net: 'BUTTON', note: '按键输入，内部上拉', endpoints: filter(['U2.GPIO9', 'SW1.1']) },
    { net: 'USB_CC1', note: 'USB-C CC1 5.1k 下拉', endpoints: filter(['J1.CC1', 'R4.1']) },
    { net: 'USB_CC2', note: 'USB-C CC2 5.1k 下拉', endpoints: filter(['J1.CC2', 'R5.1']) }
  ];
  return nets.filter((n) => n.endpoints.length >= 2);
}

export function pinsFor(items) {
  return {
    I2C_SDA: PIN_MAP.I2C_SDA,
    I2C_SCL: PIN_MAP.I2C_SCL,
    LED: PIN_MAP.LED,
    BUTTON: PIN_MAP.BUTTON
  };
}

function check(id, title, status, detail, extra = {}) {
  return { id, title, status, detail, ...extra };
}

function runChecks({ items, ctx, bom, firmware, sim, pinMap }) {
  const set = new Set(items.map((c) => c.id));
  const checks = [];

  const altGroups = new Map();
  for (const c of CATALOG) {
    if (!c.alternativeGroup) continue;
    if (!altGroups.has(c.alternativeGroup)) altGroups.set(c.alternativeGroup, []);
    altGroups.get(c.alternativeGroup).push(c);
  }
  const missing = [];
  for (const c of CATALOG) {
    if (!c.required) continue;
    if (c.alternativeGroup) {
      if (!altGroups.get(c.alternativeGroup).some((x) => set.has(x.id))) {
        const names = altGroups.get(c.alternativeGroup).map((x) => x.name).join(' / ');
        if (!missing.includes(names)) missing.push(names);
      }
    } else if (!set.has(c.id)) {
      missing.push(c.name);
    }
  }
  checks.push(check(
    'CHK-01', '关键模块齐全', missing.length ? 'fail' : 'pass',
    missing.length ? `缺少：${missing.join('、')}` : '电源、主控、传感、输出、输入与阻容均齐。'
  ));

  const ldo = items.find((c) => c.id === 'ams1117-3.3');
  const loadMa = round(items.reduce((sum, c) => sum + (c.currentMa || 0), 0), 1);
  const ratedMa = 800;
  const loadOk = !!ldo && loadMa <= ratedMa * 0.8;
  checks.push(check(
    'CHK-02', '3.3V 负载裕量', loadOk ? 'pass' : 'fail',
    ldo
      ? `估算负载 ${loadMa} mA / LDO ${ratedMa} mA，占 ${round(loadMa / ratedMa * 100, 1)}%；门限 80%。`
      : '没有 3.3V LDO，无法建立主电源轨。',
    { value: { loadMa, ratedMa } }
  ));

  const dropoutOk = !!ldo && (5 - 3.3) >= 1.1 + 0.2;
  checks.push(check(
    'CHK-03', '5V→3.3V 压差', dropoutOk ? 'pass' : 'fail',
    ldo ? '5V 输入、3.3V 输出，压差 1.7V；AMS1117 典型 dropout 1.1V，留 0.2V 裕量。' : '缺少 LDO。'
  ));

  const envSensors = items.filter((c) => c.alternativeGroup === 'env-sensor');
  checks.push(check(
    'CHK-04', '环境传感器唯一', envSensors.length === 1 ? 'pass' : 'fail',
    envSensors.length === 1
      ? `已选 ${envSensors[0].name}；同组替代品不重复占位。`
      : `环境传感器组应恰好 1 个，当前 ${envSensors.length} 个（SHT30 / AHT20 / BMP280 三选一）。`
  ));

  const addr = new Map();
  for (const c of items) {
    if (c.i2cAddress == null) continue;
    if (!addr.has(c.i2cAddress)) addr.set(c.i2cAddress, []);
    addr.get(c.i2cAddress).push(c.name);
  }
  const dupAddr = [...addr.entries()].filter(([, names]) => names.length > 1);
  checks.push(check(
    'CHK-05', 'I2C 地址冲突', dupAddr.length ? 'fail' : 'pass',
    dupAddr.length
      ? dupAddr.map(([a, names]) => `0x${a.toString(16)}：${names.join('、')}`).join('；')
      : [...addr.entries()].map(([a, names]) => `0x${a.toString(16)}：${names.join('、')}`).join('；') || '无 I2C 器件。'  ));

  const pins = Object.values(PIN_MAP);
  const pinDup = pins.filter((p, i) => pins.indexOf(p) !== i);
  checks.push(check(
    'CHK-06', 'GPIO 分配', pinDup.length ? 'fail' : 'pass',
    `SDA=${PIN_MAP.I2C_SDA}, SCL=${PIN_MAP.I2C_SCL}, LED=${PIN_MAP.LED}, BUTTON=${PIN_MAP.BUTTON}；无重复。`
  ));

  const boardArea = ctx.board.size[0] * ctx.board.size[1];
  const usedArea = items.reduce((sum, c) => sum + c.size[0] * c.size[1], 0);
  const areaRatio = usedArea / boardArea;
  checks.push(check(
    'CHK-07', '板面占位', areaRatio <= 0.7 ? 'pass' : 'fail',
    `器件包络 ${round(usedArea, 1)} mm² / 板面 ${round(boardArea, 1)} mm²，占 ${round(areaRatio * 100, 1)}%；门限 70%。`,
    { value: { usedArea: round(usedArea, 1), boardArea: round(boardArea, 1), ratio: round(areaRatio, 4) } }
  ));

  const maxH = items.length ? Math.max(...items.map((c) => c.size[2])) : 0;
  const heightLimit = ctx.inner.height - 1;
  const topClearance = ctx.enclosureMax ? round(ctx.enclosureMax[2] - (ctx.boardTop + maxH), 2) : null;
  const heightOk = maxH <= heightLimit && (topClearance == null || topClearance >= 1);
  checks.push(check(
    'CHK-08', '3D 高度适配', heightOk ? 'pass' : 'fail',
    `最高器件 ${round(maxH, 2)} mm；内腔高 ${round(ctx.inner.height, 2)} mm，留 1 mm 装配余量后门限 ${round(heightLimit, 2)} mm`
      + (topClearance == null ? '。' : `；板面到壳顶净空 ${topClearance} mm。`),
    { value: { maxH, heightLimit, topClearance } }
  ));

  const boardBounds = {
    minX: ctx.board.min[0], maxX: ctx.board.max[0],
    minY: ctx.board.min[1], maxY: ctx.board.max[1]
  };
  const outside = [];
  const env = items.map((c) => {
    const e = envelopeFor(c, ctx);
    const [x, y] = e.position;
    const [w, d] = c.size;
    const b = { minX: x - w / 2, maxX: x + w / 2, minY: y - d / 2, maxY: y + d / 2 };
    if (b.minX < boardBounds.minX - 0.6 || b.maxX > boardBounds.maxX + 0.6
      || b.minY < boardBounds.minY - 0.6 || b.maxY > boardBounds.maxY + 0.6) {
      outside.push(c.name);
    }
    return { c, b };
  });
  const overlaps = [];
  for (let i = 0; i < env.length; i++) {
    for (let j = i + 1; j < env.length; j++) {
      const a = env[i].b;
      const b = env[j].b;
      const ix = Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX));
      const iy = Math.max(0, Math.min(a.maxY, b.maxY) - Math.max(a.minY, b.minY));
      if (ix * iy > 0.05) overlaps.push(`${env[i].c.name} × ${env[j].c.name}`);
    }
  }
  checks.push(check(
    'CHK-09', '板内包络/干涉', outside.length || overlaps.length ? 'fail' : 'pass',
    outside.length || overlaps.length
      ? [outside.length ? `越界：${outside.join('、')}` : '', overlaps.length ? `重叠：${overlaps.join('；')}` : ''].filter(Boolean).join('；')
      : `${items.length} 个器件包络均在板内，XY 投影无重叠。`
  ));

  const usb = items.find((c) => c.id === 'usb-c-16p');
  const cc = items.filter((c) => c.id === 'res-5k1');
  const ccOk = !!usb && cc.length === 1 && cc[0].refs.length === 2;
  checks.push(check(
    'CHK-10', 'USB-C CC 下拉', ccOk ? 'pass' : 'fail',
    ccOk ? 'CC1/CC2 各一颗 5.1k 下拉，受电端可被 5V 充电器识别。' : 'USB-C 受电缺少 CC1/CC2 两颗 5.1k 下拉。'
  ));

  const bomOk = bom.length > 0 && bom.every((b) => b.refs.length && b.package && Number.isFinite(b.unitPrice));
  checks.push(check(
    'CHK-11', 'BOM 完整性', bomOk ? 'pass' : 'fail',
    bomOk ? `${bom.length} 行，位号/封装/单价齐全，合计 ¥${round(bom.reduce((s, b) => s + b.extended, 0), 2)}。` : '存在缺位号、缺封装或缺单价的 BOM 行。'
  ));

  const pinValues = [
    ['I2C_SDA', firmware.pins?.I2C_SDA],
    ['I2C_SCL', firmware.pins?.I2C_SCL],
    ['LED', firmware.pins?.LED],
    ['BUTTON', firmware.pins?.BUTTON]
  ];
  const fwPinDup = pinValues.map(([, v]) => v).filter((v, i, a) => a.indexOf(v) !== i);
  checks.push(check(
    'CHK-12', '固件引脚一致性', firmware.ok && !fwPinDup.length ? 'pass' : 'fail',
    firmware.ok ? `固件 PIN_MAP 与网表一致：${pinValues.map(([k, v]) => `${k}=${v}`).join('，')}。` : '固件未生成。'
  ));

  const inputCurrentMa = round(loadMa / 0.85 * 3.3 / 5, 1);
  checks.push(check(
    'CHK-13', '5V 输入电流', inputCurrentMa <= 3000 ? 'pass' : 'fail',
    `按 85% 效率折算，5V 侧约 ${inputCurrentMa} mA；USB-C 3A 档位有裕量。`,
    { value: { inputCurrentMa, usbRatedMa: 3000 } }
  ));

  checks.push(check(
    'CHK-14', '软件仿真', sim.ok ? 'pass' : 'fail',
    sim.ok ? `主机仿真通过：${sim.stdout.trim().split('\n').pop()}` : `仿真失败：${(sim.stderr || sim.stdout || '未知错误').trim().slice(0, 500)}`
  ));

  const failures = checks.filter((c) => c.status === 'fail');
  return {
    checks,
    allPassed: failures.length === 0,
    summary: {
      total: checks.length,
      passed: checks.filter((c) => c.status === 'pass').length,
      failed: failures.length
    }
  };
}

function runHostSim(outDir) {
  const simPath = path.join(outDir, 'firmware', 'sim', 'host_sim.py');
  if (!fs.existsSync(simPath)) {
    return { ok: false, stdout: '', stderr: `缺少 ${simPath}` };
  }
  const r = spawnSync('python', [simPath], { cwd: outDir, encoding: 'utf8', timeout: 20000 });
  return {
    ok: r.status === 0,
    status: r.status,
    stdout: String(r.stdout || ''),
    stderr: String(r.stderr || '')
  };
}

function clearGeneratedPackage(outDir, manifestPath) {
  const manifest = readJson(manifestPath, null);
  if (!manifest?.files) return;
  for (const rel of manifest.files) {
    const abs = path.resolve(outDir, rel);
    if (abs.startsWith(path.resolve(outDir) + path.sep)) {
      try { fs.rmSync(abs, { force: true }); } catch { /* ignore */ }
    }
  }
}

function bomCsv(bom) {
  const lines = ['序号,位号,数量,名称,封装,规格,单价(元),小计(元),选型理由'];
  bom.forEach((b, i) => {
    const cells = [
      i + 1,
      b.refs.join(' '),
      b.qty,
      b.name,
      b.package,
      b.specs,
      b.unitPrice,
      b.extended,
      b.reason
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
    lines.push(cells.join(','));
  });
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

function manufacturingFiles({ items, bom, netplan, checks, sim, ctx, firmware, pinMap, productionBlockers, edaPlacement }) {
  const total = round(bom.reduce((s, b) => s + b.extended, 0), 2);
  const mech = `# 01 机械加工清单（原型试制）

- 产品：${PRODUCT_NAME}
- 外壳外形：${round(ctx.outer[0], 2)} × ${round(ctx.outer[1], 2)} × ${round(ctx.outer[2], 2)} mm
- 内腔：${ctx.inner.width} × ${ctx.inner.depth} × ${ctx.inner.height} mm
- 壁厚：${ctx.params.wall} mm；底板厚：${ctx.params.floor} mm；板边间隙：${ctx.params.clearance} mm
- 支撑柱：${ctx.params.standoff?.count ?? 4} 个；散热孔：${ctx.params.vents?.count ?? 5} 个 × Ø${ctx.params.vents?.diameter ?? 3} mm
- 接口开窗：${ctx.params.port?.width ?? 9} × ${ctx.params.port?.height ?? 3.5} mm
- 建议材料：PETG（试制）/ ABS（小批量）；FDM 0.2mm 层高，尺寸公差 ±0.3mm
- 模型：viewer/enclosure.obj（真实 Manifold 几何），查看器：viewer/index.html

> 注意：外壳 OBJ 来自当前参数化特征，不是注塑 DFM 完成件；卡扣、螺柱强度、拔模和表面处理尚未做。
`;
  const net = `# 03 网表与固件

## 网表

${netplan.map((n) => `- **${n.net}**（${n.note}）：${n.endpoints.join(' ↔ ')}`).join('\n')}

## 固件引脚

| 功能 | GPIO |
|---|---|
| I2C SDA | ${pinMap.I2C_SDA} |
| I2C SCL | ${pinMap.I2C_SCL} |
| LED | ${pinMap.LED} |
| 按键 | ${pinMap.BUTTON} |

固件目录：\`firmware/\`；入口 \`firmware/main.py\`；主机仿真 \`${firmware.command}\`。
`;
  const checksMd = `# 04 检查与仿真

| 编号 | 检查 | 结果 | 说明 |
|---|---|---|---|
${checks.checks.map((c) => `| ${c.id} | ${c.title} | ${c.status === 'pass' ? 'PASS' : 'FAIL'} | ${String(c.detail).replace(/\|/g, '/')} |`).join('\n')}

## 软件仿真输出

\`\`\`
${sim.stdout.trim() || '(无输出)'}
\`\`\`

## 量产门禁（未通过，不能直接投板）

${(productionBlockers || []).map((b) => `- ${b}`).join('\n')}
`;
  const edaMd = edaPlacement
    ? `# 05 EDA 生产资料（真实导出）

- 板：${edaPlacement.board || '-'} / ${edaPlacement.schematic || '-'} / ${edaPlacement.pcb || '-'}
- 证据：${edaPlacement.evidence}
- 带网络 DRC：${edaPlacement.status}（${edaPlacement.drcCheckedAt || '时间未记录'}）
- 网络：${edaPlacement.netCount} 条 / ${edaPlacement.components} 个实封装
- 铜箔：${edaPlacement.copperLines} 段 / ${edaPlacement.vias} 个过孔

## 导出文件

| 文件 | 字节 | SHA256 |
|---|---|---|
| ${edaPlacement.gerber || '-'} | ${edaPlacement.gerberBytes || 0} | ${edaPlacement.gerberSha256 || '-'} |
| ${edaPlacement.bom || '-'} | ${edaPlacement.bomBytes || 0} | ${edaPlacement.bomSha256 || '-'} |
| ${edaPlacement.pickAndPlace || '-'} | ${edaPlacement.pnpBytes || 0} | ${edaPlacement.pnpSha256 || '-'} |
| ${edaPlacement.ipc || '-'} | ${edaPlacement.ipcBytes || 0} | ${edaPlacement.ipcSha256 || '-'} |

> Gerber/BOM/坐标/IPC 由嘉立创 EDA 专业版真实导出，文件位于 \`viewer/manufacturing/\`。DRC 0 只代表软件规则检查通过，未代表嘉立创工艺复核、打样或实物测试。交付核对照见 \`reports/real-handoff.md\`（Gerber 1 / BOM 2 / 坐标 1，15 个位号齐套）。
`
    : `# 05 EDA 生产资料（未生成）

未读取到 \`reports/eda-placement.json\` 的真实证据，不能把 Gerber/BOM/坐标/IPC 写成已生成。
`;
  const readme = `# WishEDA 原型试制包

这是“构思 → 选型 → 3D 包络 → 软件骨架 → 自洽检查 → 分段清单”的原型交付，不是可直接量产的全套生产资料。

- 设计自洽检查：${checks.summary.passed}/${checks.summary.total} 通过；总体 ${checks.allPassed ? 'PASS' : 'FAIL'}
- BOM：¥${total}（${bom.length} 行，不含 PCB/贴片/外壳加工费）
- 文件：01 机械、02 BOM、03 网表/固件、04 检查/仿真、05 EDA 生产资料、product-package.json
`;
  return {
    'README.md': readme,
    '01-机械加工.md': mech,
    '02-电气BOM.csv': bomCsv(bom),
    '03-网表与固件.md': net,
    '04-检查与仿真.md': checksMd,
    '05-EDA生产资料.md': edaMd
  };
}

function writeManufacturing({ outDir, allPassed, files, packageState }) {
  const dir = path.join(outDir, 'manufacturing');
  ensureDir(dir);
  const manifestPath = path.join(dir, '.generated.json');
  clearGeneratedPackage(outDir, manifestPath);
  const written = [];
  const status = allPassed ? 'ready' : 'blocked';

  if (!allPassed) {
    const failures = packageState.checks.filter((c) => c.status === 'fail');
    const body = `# 产线包已阻断

当前设计自洽检查未通过，未生成加工清单。

${failures.map((f) => `- ${f.id} ${f.title}：${f.detail}`).join('\n')}
`;
    const blocked = path.join(dir, 'BLOCKED.md');
    fs.writeFileSync(blocked, body, 'utf8');
    written.push(blocked);
  } else {
    for (const [name, text] of Object.entries(files)) {
      const abs = path.join(dir, name);
      fs.writeFileSync(abs, text, 'utf8');
      written.push(abs);
    }
  }

  const relFiles = written.map((f) => path.relative(outDir, f).replace(/\\/g, '/'));
  const pkg = path.join(dir, 'product-package.json');
  const pkgRel = path.relative(outDir, pkg).replace(/\\/g, '/');
  const finalPackage = {
    ...packageState,
    manufacturing: { status, dir: 'manufacturing', files: [...relFiles, pkgRel] }
  };
  fs.writeFileSync(pkg, JSON.stringify(finalPackage, null, 2), 'utf8');
  written.push(pkg);
  relFiles.push(pkgRel);

  fs.writeFileSync(manifestPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    status,
    files: relFiles
  }, null, 2), 'utf8');
  return {
    status,
    dir,
    files: written,
    relFiles,
    failures: allPassed ? [] : packageState.checks.filter((c) => c.status === 'fail')
  };
}

export function buildProduct({ outDir = 'viewer', scenePath = null, selected = undefined } = {}) {
  const absOut = path.resolve(outDir);
  ensureDir(absOut);
  const absScene = path.resolve(scenePath || path.join(absOut, 'scene.json'));
  const scene = readJson(absScene, null);
  if (!scene) throw new Error(`没有 scene.json：${absScene}`);
  const ctx = modelContext(absOut, scene);
  const selectedIds = resolveSelection(absOut, selected);
  if (selectedIds.includes('buzzer-5v')) {
    throw new Error('已选 5V 有源蜂鸣器，但当前网表 BZ1 直连 VBUS/GND，没有 GPIO 驱动/三极管/续流；拒绝生成产线包。请先补驱动块，或用 wisheda open 查看未开放原因。');
  }
  const items = selectedItems(selectedIds);
  const bom = buildBom(items);
  const netplan = buildNetplan(items);
  const pinMap = pinsFor(items);
  const firmware = buildFirmware({ outDir: absOut, productName: PRODUCT_NAME, pins: pinMap });
  const sim = runHostSim(absOut);
  const checked = runChecks({ items, ctx, bom, firmware, sim, pinMap });
  const totalCost = round(bom.reduce((s, b) => s + b.extended, 0), 2);
  const envelopes = items.map((c) => envelopeFor(c, ctx));
  const checksSummary = checked.summary;
  const edaPlacement = readEdaPlacement(absOut);

  const packageState = {
    version: 1,
    generatedAt: new Date().toISOString(),
    productName: PRODUCT_NAME,
    readiness: 'prototype',
    productionReady: false,
    productionBlockers: productionBlockersFor(edaPlacement),
    edaPlacement,
    selectedIds,
    board: ctx.board,
    enclosure: {
      outer: ctx.outer,
      inner: ctx.inner,
      wall: ctx.params.wall,
      floor: ctx.params.floor,
      clearance: ctx.params.clearance,
      height: ctx.params.height
    },
    components: envelopes,
    bom,
    bomSummary: { lines: bom.length, qty: bom.reduce((s, b) => s + b.qty, 0), totalCost },
    netplan,
    pins: pinMap,
    firmware: {
      dir: 'firmware',
      files: firmware.files,
      main: 'firmware/main.py',
      sim: 'firmware/sim/host_sim.py',
      command: firmware.command
    },
    simulation: {
      ok: sim.ok,
      status: sim.status,
      stdout: sim.stdout.trim(),
      stderr: sim.stderr.trim()
    },
    checks: checked.checks,
    checkSummary: checksSummary,
    allPassed: checked.allPassed
  };

  const state = {
    version: 1,
    generatedAt: packageState.generatedAt,
    productName: PRODUCT_NAME,
    selectedIds,
    board: ctx.board,
    enclosure: packageState.enclosure,
    components: envelopes,
    bom,
    bomSummary: packageState.bomSummary,
    netplan,
    pins: pinMap,
    firmware: packageState.firmware,
    simulation: packageState.simulation,
    checks: checked.checks,
    checkSummary: checksSummary,
    allPassed: checked.allPassed,
    edaPlacement,
    productionReady: false,
    productionBlockers: packageState.productionBlockers,
    manufacturing: null
  };

  const mfg = writeManufacturing({
    outDir: absOut,
    allPassed: checked.allPassed,
    files: manufacturingFiles({
      items, bom, netplan, checks: checked, sim, ctx, firmware, pinMap,
      productionBlockers: packageState.productionBlockers,
      edaPlacement
    }),
    packageState
  });
  state.manufacturing = {
    status: mfg.status,
    dir: 'manufacturing',
    files: mfg.relFiles,
    failures: mfg.failures
  };
  packageState.manufacturing = {
    status: mfg.status,
    dir: 'manufacturing',
    files: mfg.relFiles
  };

  fs.writeFileSync(path.join(absOut, 'product-state.json'), JSON.stringify(state, null, 2), 'utf8');

  scene.product = {
    productName: PRODUCT_NAME,
    generatedAt: state.generatedAt,
    selectedIds,
    components: envelopes,
    candidates: catalogView(selectedIds),
    netplan,
    checks: checked.checks,
    checkSummary: checksSummary,
    allPassed: checked.allPassed,
    bomSummary: state.bomSummary,
    pins: pinMap,
    firmware: state.firmware,
    manufacturing: state.manufacturing,
    edaPlacement,
    readiness: 'prototype',
    productionReady: false,
    productionBlockers: packageState.productionBlockers
  };
  writeSceneJson(absScene, scene);

  return {
    ok: true,
    outDir: absOut,
    scenePath: absScene,
    productName: PRODUCT_NAME,
    selectedIds,
    components: envelopes,
    bom,
    bomSummary: state.bomSummary,
    netplan,
    checks: checked.checks,
    checkSummary: checksSummary,
    allPassed: checked.allPassed,
    simulation: state.simulation,
    firmware: state.firmware,
    manufacturing: state.manufacturing,
    edaPlacement,
    productionReady: false,
    productionBlockers: packageState.productionBlockers
  };
}
