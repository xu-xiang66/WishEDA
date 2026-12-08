/**
 * 许愿式口语 → FeaturePlan（V1 规则解析器）
 *
 * 这一层只负责“把话翻译成参数”，不直接生成几何。
 * 几何必须由确定性内核（src/cad/kernel.mjs）执行，写后读回并校验。
 * 将来接 LLM 时，LLM 也只允许输出同一份 FeaturePlan JSON。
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

function numberAfter(text, patterns, fallback) {
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function feature(type, params = {}) {
  return { type, ...params };
}

/**
 * @param {string} text 用户许愿原话
 * @param {{bounds:{min:number[],max:number[],size:number[]}}} board 真实板级包围盒（mm）
 */
export function parseWish(text, board) {
  const raw = String(text || '').trim();
  const size = board?.bounds?.size;
  if (!Array.isArray(size) || size.length < 3 || !size.every((n) => Number.isFinite(n))) {
    return {
      ok: false,
      error: { code: 'NO_BOARD_BOUNDS', message: '缺少真实板级包围盒：先跑 wisheda 3d，或传 --scene。' }
    };
  }

  const warnings = [];
  const wall = clamp(numberAfter(raw, [
    /(?:壁厚|壳厚|侧壁厚)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i,
    /(?:厚度)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ], DEFAULTS.wall), 0.6, 8);

  const clearance = clamp(numberAfter(raw, [
    /(?:间隙|留边|clearance)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i,
    /留\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i
  ], DEFAULTS.clearance), 0, 10);

  const floor = clamp(numberAfter(raw, [
    /(?:底板厚|底厚)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ], DEFAULTS.floor), 0.8, 10);

  const minHeight = Math.max(10, size[2] + floor + clearance + 8);
  let height = numberAfter(raw, [
    /(?:外壳高|盒高|总高|内高|高度|(?<!柱)高)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ], Math.max(DEFAULTS.height, minHeight));
  height = clamp(height, minHeight, 200);

  const noStandoff = /(不要|不用|无|去掉).{0,4}(支撑柱|螺柱|standoff)/i.test(raw);
  const standoffCount = noStandoff ? 0 : clamp(numberAfter(raw, [
    /(\d+)\s*个\s*(?:M\d\s*)?(?:支撑柱|螺柱|standoff)/i,
    /(?:支撑柱|螺柱)\s*(\d+)\s*个/i
  ], DEFAULTS.standoff.count), 0, 12);

  const metric = raw.match(/\bM(\d(?:\.\d)?)\b/i);
  const holeD = metric ? Number(metric[1]) + 0.2 : numberAfter(raw, [
    /(?:螺柱孔|支撑柱孔|孔径)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ], DEFAULTS.standoff.holeD);
  const outerD = clamp(numberAfter(raw, [
    /(?:支撑柱外径|柱径|外径)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i
  ], DEFAULTS.standoff.outerD), holeD + 1.2, 16);

  const noVents = /(不要|不用|无|去掉).{0,4}(散热孔|通风孔|开孔)/i.test(raw);
  const ventCount = noVents ? 0 : clamp(numberAfter(raw, [
    /(\d+)\s*个\s*(?:散热孔|通风孔|孔)/i,
    /(?:散热孔|通风孔)\s*(\d+)\s*个/i
  ], DEFAULTS.vents.count), 0, 24);
  const ventD = clamp(numberAfter(raw, [
    /(?:散热孔|通风孔|孔径|孔直径)\s*[:：]?\s*(?:φ|Φ)?\s*(\d+(?:\.\d+)?)\s*(?:mm|毫米)?/i,
    /(?:φ|Φ)\s*(\d+(?:\.\d+)?)/i
  ], DEFAULTS.vents.diameter), 1, 12);
  const ventFace = /(后面|后侧|背面)/.test(raw) ? 'back' : /(侧面|侧边)/.test(raw) ? 'right' : 'front';

  const wantsPort = /(USB|Type-?C|type-?c|接口口|开个口)/i.test(raw);
  const port = wantsPort ? {
    face: /(后面|后侧|背面)/.test(raw) ? 'back' : 'front',
    width: clamp(numberAfter(raw, [/(?:USB|Type-?C).{0,8}?(\d+(?:\.\d+)?)\s*(?:mm|毫米)/i], 9), 4, 30),
    height: clamp(numberAfter(raw, [/(?:USB|Type-?C).{0,8}?高\s*(\d+(?:\.\d+)?)/i], 3.5), 1.5, 20),
    z: clamp(numberAfter(raw, [/(?:USB|Type-?C).{0,8}?(?:高|位置)\s*(\d+(?:\.\d+)?)/i], 4), 0, height - 2)
  } : null;

  if (/圆角|倒角|fillet|chamfer/i.test(raw)) {
    warnings.push('V1 暂不做圆角/倒角：Manifold 能做布尔与抽壳，但真实倒角需要额外特征；先记录，不假装已实现。');
  }
  if (/卡扣|螺纹|螺牙|snap/i.test(raw)) {
    warnings.push('卡扣/螺纹属于后续特征，V1 只做抽壳、支撑柱、散热孔和矩形接口。');
  }
  if (/STEP|step/i.test(raw)) {
    warnings.push('V1 输出 OBJ/STL 级网格；STEP 需要 OCCT/build123d 内核，当前不冒充 B-rep。');
  }

  const params = {
    wall,
    clearance,
    floor,
    height,
    standoff: { count: standoffCount, outerD, holeD, height: null },
    vents: { face: ventFace, count: ventCount, diameter: ventD, z: clamp(DEFAULTS.vents.z, 0, height - wall) },
    port
  };

  const features = [
    feature('shell', { wall, floor, clearance, height }),
    ...(standoffCount > 0 ? [feature('standoff', params.standoff)] : []),
    ...(ventCount > 0 ? [feature('vent', params.vents)] : []),
    ...(port ? [feature('port', port)] : [])
  ];

  return {
    ok: true,
    plan: {
      version: 1,
      kind: 'board-enclosure',
      units: 'mm',
      name: 'board-enclosure',
      createdAt: new Date().toISOString(),
      wish: raw,
      board: board.bounds,
      params,
      features,
      warnings
    },
    summary: `外壳 ${(size[0] + 2 * (wall + clearance)).toFixed(2)} × ${(size[1] + 2 * (wall + clearance)).toFixed(2)} × ${height.toFixed(2)} mm；壁厚 ${wall}，间隙 ${clearance}，支撑柱 ${standoffCount} 个，散热孔 ${ventCount} 个${port ? '，带接口口' : ''}。`
  };
}
