/**
 * 许愿式口语 → FeaturePlan（V1.1 增量解析器）
 *
 * 这一层只负责“把一句话翻译成参数补丁”，不直接生成几何。
 * 几何必须由确定性内核（src/cad/kernel.mjs）执行，写后读回并校验。
 *
 * V1.1 的关键变化：
 * - 第一次许愿：从默认参数开始；
 * - 后续许愿：在上一版 params 上做增量修改，不再把没说到的参数重置成默认值；
 * - 支持“撤销 / 重新开始 / 就这样”，由 apply.mjs 执行状态回退或收尾。
 */

const DEFAULTS = {
  wall: 2,
  clearance: 1,
  floor: 2,
  height: 18,
  standoff: { count: 4, outerD: 6, holeD: 3.2, height: null },
  vents: { face: 'front', count: 5, diameter: 3, z: 6 },
  port: null
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function numAfter(text, patterns, fallback = null) {
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

function countPair(text, patterns) {
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const n = Number(m[1] ?? m[2]);
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function defaultParams(board) {
  const minHeight = Math.max(10, (board?.bounds?.size?.[2] || 0) + DEFAULTS.floor + DEFAULTS.clearance + 8);
  return {
    wall: DEFAULTS.wall,
    clearance: DEFAULTS.clearance,
    floor: DEFAULTS.floor,
    height: Math.max(DEFAULTS.height, minHeight),
    standoff: clone(DEFAULTS.standoff),
    vents: clone(DEFAULTS.vents),
    port: null
  };
}

function normalizeParams(input, board) {
  const p = clone(input);
  const size = board?.bounds?.size || [0, 0, 0];
  const minHeight = Math.max(10, size[2] + p.floor + p.clearance + 8);
  p.wall = clamp(Number(p.wall) || DEFAULTS.wall, 0.6, 8);
  p.clearance = clamp(Number(p.clearance) || 0, 0, 10);
  p.floor = clamp(Number(p.floor) || DEFAULTS.floor, 0.8, 10);
  p.height = clamp(Number(p.height) || minHeight, minHeight, 200);

  p.standoff = {
    count: clamp(Math.round(Number(p.standoff?.count) || 0), 0, 12),
    holeD: clamp(Number(p.standoff?.holeD) || DEFAULTS.standoff.holeD, 1, 12),
    outerD: clamp(Number(p.standoff?.outerD) || DEFAULTS.standoff.outerD, 1, 16),
    height: null
  };
  p.standoff.outerD = clamp(p.standoff.outerD, p.standoff.holeD + 1.2, 16);

  p.vents = {
    face: ['front', 'back', 'right'].includes(p.vents?.face) ? p.vents.face : 'front',
    count: clamp(Math.round(Number(p.vents?.count) || 0), 0, 24),
    diameter: clamp(Number(p.vents?.diameter) || DEFAULTS.vents.diameter, 0.8, 12),
    z: clamp(Number(p.vents?.z) || DEFAULTS.vents.z, 0, Math.max(0, p.height - p.wall))
  };

  if (p.port) {
    p.port = {
      face: ['front', 'back'].includes(p.port.face) ? p.port.face : 'front',
      width: clamp(Number(p.port.width) || 9, 4, 30),
      height: clamp(Number(p.port.height) || 3.5, 1.5, 20),
      z: clamp(Number(p.port.z) || 4, 0, Math.max(0, p.height - 2))
    };
  } else {
    p.port = null;
  }
  return p;
}

function featuresFor(p) {
  return [
    { type: 'shell', wall: p.wall, floor: p.floor, clearance: p.clearance, height: p.height },
    ...(p.standoff.count > 0 ? [{ type: 'standoff', ...p.standoff }] : []),
    ...(p.vents.count > 0 ? [{ type: 'vent', ...p.vents }] : []),
    ...(p.port ? [{ type: 'port', ...p.port }] : [])
  ];
}

function summaryFor(p, board) {
  const size = board.bounds.size;
  return `外壳 ${(size[0] + 2 * (p.wall + p.clearance)).toFixed(2)} × ${(size[1] + 2 * (p.wall + p.clearance)).toFixed(2)} × ${p.height.toFixed(2)} mm；壁厚 ${p.wall}，间隙 ${p.clearance}，支撑柱 ${p.standoff.count} 个，散热孔 ${p.vents.count} 个${p.port ? '，带接口口' : ''}。`;
}

function makePlan(p, board, wish, warnings) {
  return {
    version: 1,
    kind: 'board-enclosure',
    units: 'mm',
    name: 'board-enclosure',
    createdAt: new Date().toISOString(),
    wish,
    board: board.bounds,
    params: p,
    features: featuresFor(p),
    warnings
  };
}

function isPlainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function diffParams(before, after, prefix = '') {
  const ops = [];
  const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
  for (const key of keys) {
    const path = prefix ? `${prefix}.${key}` : key;
    const a = before?.[key];
    const b = after?.[key];
    if (isPlainObject(a) && isPlainObject(b)) {
      ops.push(...diffParams(a, b, path));
    } else if (JSON.stringify(a) !== JSON.stringify(b)) {
      ops.push({ path, from: a ?? null, to: b ?? null });
    }
  }
  return ops;
}

function parseVentCount(text) {
  return countPair(text, [
    /(\d+)\s*个\s*(?:散热孔|通风孔|孔)/i,
    /(?:散热孔|通风孔)\s*(?:改成|改到|调到|设为|到)?\s*(\d+)\s*个/i
  ]);
}

function parseStandoffCount(text) {
  return countPair(text, [
    /(\d+)\s*个\s*(?:M\d\s*)?(?:支撑柱|螺柱|standoff)/i,
    /(?:支撑柱|螺柱)\s*(?:改成|改到|调到|设为|到)?\s*(\d+)\s*个/i
  ]);
}

/**
 * 兼容旧调用：第一次许愿，从默认参数开始。
 */
export function parseWish(text, board) {
  return parseWishPatch(text, board, null, { initial: true });
}

/**
 * 增量许愿。basePlan 为上一版 plan；为空表示第一次。
 * 返回 action: update / undo / reset / finalize / noop。
 */
export function parseWishPatch(text, board, basePlan = null, opts = {}) {
  const raw = String(text || '').trim();
  const size = board?.bounds?.size;
  if (!Array.isArray(size) || size.length < 3 || !size.every((n) => Number.isFinite(n))) {
    return {
      ok: false,
      error: { code: 'NO_BOARD_BOUNDS', message: '缺少真实板级包围盒：先跑 wisheda 3d，或传 --scene。' }
    };
  }
  if (!raw) {
    return { ok: true, action: 'noop', reason: 'empty', plan: basePlan || null, summary: '没有收到许愿。' };
  }

  if (/(撤销|退回|上一步|回退|undo)/i.test(raw) && !/(撤销.*再|恢复)/.test(raw)) {
    return { ok: true, action: 'undo', plan: basePlan || null, summary: '撤销上一步。' };
  }
  if (/(重新开始|重来|重置|从头做|重新做|清空)/i.test(raw)) {
    return { ok: true, action: 'reset', plan: basePlan || null, summary: '重新开始。' };
  }
  if (/(就这样|定稿|先这样|可以了|收工|保存当前)/.test(raw) && !/\d/.test(raw)) {
    return { ok: true, action: 'finalize', plan: basePlan || null, summary: '保持当前模型，标记为定稿。' };
  }

  const before = basePlan?.params ? normalizeParams(basePlan.params, board) : defaultParams(board);
  const p = clone(before);
  const warnings = [];
  const initial = !basePlan || opts.initial;

  // 壁厚：支持“壁厚2”“壁厚改成2.5”“加厚0.5”
  const wallSet = numAfter(raw, [
    /(?:壁厚|壳厚|侧壁厚)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i,
    /(?:厚度)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ]);
  if (wallSet != null) p.wall = wallSet;
  else {
    const wallAdd = numAfter(raw, [/(?:加厚|增厚)[^0-9]{0,6}(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i]);
    if (wallAdd != null) p.wall = p.wall + wallAdd;
    else if (/做薄一点|薄一点|薄些/.test(raw)) warnings.push('“薄一点”没有给毫米数：先不改壁厚，可以说“壁厚改成1.5mm”。');
  }

  // 间隙
  const clearanceSet = numAfter(raw, [
    /(?:间隙|留边|clearance)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i,
    /留\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i
  ]);
  if (clearanceSet != null) p.clearance = clearanceSet;

  // 底板厚
  const floorSet = numAfter(raw, [
    /(?:底板厚|底厚)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ]);
  if (floorSet != null) p.floor = floorSet;

  // 高度：支持“高20”“高度改成25”“加高5”
  const heightAdd = numAfter(raw, [/(?:加高|增高)(?!\s*到)[^0-9]{0,4}(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i]);
  if (heightAdd != null) {
    p.height = p.height + heightAdd;
  } else {
    const heightSet = numAfter(raw, [
      /(?:外壳高|盒高|总高|内高|高度|(?<!柱)高|加高|增高)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
    ]);
    if (heightSet != null) p.height = heightSet;
  }

  // 支撑柱
  if (/(不要|不用|无|去掉|取消).{0,6}(支撑柱|螺柱|standoff)/i.test(raw)) {
    p.standoff.count = 0;
  } else {
    const add = numAfter(raw, [/(?:多加|增加|再加)\s*(\d+)\s*个?\s*(?:支撑柱|螺柱)/i]);
    const sub = numAfter(raw, [/(?:少|减少|去掉)\s*(\d+)\s*个?\s*(?:支撑柱|螺柱)/i]);
    const set = parseStandoffCount(raw);
    if (add != null) p.standoff.count += add;
    else if (sub != null) p.standoff.count -= sub;
    else if (set != null) p.standoff.count = set;
  }

  const metric = raw.match(/\bM(\d(?:\.\d)?)\b/i);
  if (metric) p.standoff.holeD = Number(metric[1]) + 0.2;
  const holeSet = numAfter(raw, [
    /(?:螺柱孔|支撑柱孔|孔径)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ]);
  if (holeSet != null) p.standoff.holeD = holeSet;
  const outerSet = numAfter(raw, [
    /(?:支撑柱外径|柱径|外径)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ]);
  if (outerSet != null) p.standoff.outerD = outerSet;

  // 散热孔
  if (/(不要|不用|无|去掉|取消).{0,6}(散热孔|通风孔|开孔)/i.test(raw)) {
    p.vents.count = 0;
  } else {
    const add = numAfter(raw, [/(?:多加|增加|再加)\s*(\d+)\s*个?\s*(?:散热孔|通风孔|孔)/i]);
    const sub = numAfter(raw, [/(?:少|减少|去掉)\s*(\d+)\s*个?\s*(?:散热孔|通风孔|孔)/i]);
    const set = parseVentCount(raw);
    if (add != null) p.vents.count += add;
    else if (sub != null) p.vents.count -= sub;
    else if (set != null) p.vents.count = set;
  }
  const ventD = numAfter(raw, [
    /(\d+(?:\.\d+)?)\s*(?:mm|毫米)\s*(?:散热孔|通风孔)/i,
    /(?:散热孔|通风孔|孔径|孔直径)\s*(?:改成|改到|调到|设为|变成|到|为|做|是)?\s*[:：]?\s*(?:φ|Φ)?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i,
    /(?:φ|Φ)\s*(\d+(?:\.\d+)?)/i
  ]);
  if (ventD != null) p.vents.diameter = ventD;
  if (/(后面|后侧|背面)/.test(raw)) p.vents.face = 'back';
  else if (/(侧面|侧边)/.test(raw)) p.vents.face = 'right';
  else if (/(前面|前侧|正面)/.test(raw)) p.vents.face = 'front';

  // 接口口
  const removePort = /(不要|不用|去掉|取消|删掉|封掉).{0,8}(USB|Type-?C|接口|开孔)/i.test(raw);
  const moveOnly = /(左移|右移|前移|后移|移到|挪到)/.test(raw);
  const wantsPort = /(USB|Type-?C|接口口|开个口|开口)/i.test(raw) && !removePort && !moveOnly;
  if (removePort) {
    p.port = null;
  } else if (wantsPort) {
    const existing = p.port || { face: 'front', width: 9, height: 3.5, z: 4 };
    const width = numAfter(raw, [/(?:USB|Type-?C)[^0-9]{0,10}(\d+(?:\.\d+)?)\s*(?:mm|毫米)\s*宽/i]);
    const height = numAfter(raw, [/(?:USB|Type-?C)[^0-9]{0,10}高\s*(\d+(?:\.\d+)?)/i]);
    const z = numAfter(raw, [/(?:USB|Type-?C)[^0-9]{0,10}(?:高|位置)\s*(\d+(?:\.\d+)?)/i]);
    p.port = {
      face: /(后面|后侧|背面)/.test(raw) ? 'back' : existing.face || 'front',
      width: width ?? existing.width,
      height: height ?? existing.height,
      z: z ?? existing.z
    };
  }

  if (/圆角|倒角|fillet|chamfer/i.test(raw)) {
    warnings.push('V1 暂不做圆角/倒角：Manifold 能做布尔与抽壳，但真实倒角需要额外特征；先记录，不假装已实现。');
  }
  if (/卡扣|螺纹|螺牙|snap/i.test(raw)) {
    warnings.push('卡扣/螺纹属于后续特征，V1 只做抽壳、支撑柱、散热孔和矩形接口。');
  }
  if (/STEP|step/i.test(raw)) {
    warnings.push('V1 输出 OBJ/STL 级网格；STEP 需要 OCCT/build123d 内核，当前不冒充 B-rep。');
  }
  if (/左移|右移|前移|后移|移到|挪到/.test(raw)) {
    warnings.push('孔位移动还没有进入 FeaturePlan；当前只支持数量/尺寸/面别，不假装能挪孔。');
  }

  const normalized = normalizeParams(p, board);
  const ops = diffParams(before, normalized);
  const plan = makePlan(normalized, board, raw, warnings);
  return {
    ok: true,
    action: ops.length ? 'update' : 'noop',
    params: normalized,
    plan,
    patch: { ops },
    summary: summaryFor(normalized, board),
    warnings,
    initial
  };
}

/**
 * 由已有 params 重建 plan（撤销/回退时用，不重新解析口语）。
 */
export function planFromParams(params, board, wish = '回退') {
  const normalized = normalizeParams(params, board);
  return {
    plan: makePlan(normalized, board, wish, []),
    params: normalized,
    summary: summaryFor(normalized, board)
  };
}

export { defaultParams };
