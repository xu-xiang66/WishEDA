const PIN_ALIASES = {
  'J1.VBUS': { name: 'VBUS', number: 'C2' },
  'J1.GND': { name: 'GND', number: 'C1' },
  'J1.CC1': { name: 'CC1', number: 'C4' },
  'J1.CC2': { name: 'CC2', number: 'C10' },
  'U1.VI': { name: 'VIN', number: '3' },
  'U1.VO': { name: 'VOUT', number: '2' },
  'U1.GND': { name: 'ADJ(GND)', number: '1' },
  'U2.3V3': { name: '3V3', number: '3' },
  'U2.GND': { name: 'GND', number: '1' },
  'U2.GPIO3': { name: 'IO3', number: '6' },
  'U2.GPIO4': { name: 'IO4', number: '18' },
  'U2.GPIO5': { name: 'IO5', number: '19' },
  'U2.GPIO9': { name: 'IO9', number: '23' },
  'U3.VDD': { name: 'VDD', number: '5' },
  'U3.GND': { name: 'VSS', number: '8' },
  'U3.SDA': { name: 'SDA', number: '1' },
  'U3.SCL': { name: 'SCL', number: '4' },
  'Q1.G': { name: 'G', number: '1' },
  'Q1.D': { name: 'D', number: '3' },
  'Q1.S': { name: 'S', number: '2' },
  'D1.A': { name: 'A', number: '2' },
  'D1.K': { name: 'K', number: '1' },
  'SW1.1': { name: '1', number: '1' },
  'SW1.2': { name: '2', number: '2' }
};

export function parseEndpoint(endpoint) {
  const s = String(endpoint || '');
  const i = s.lastIndexOf('.');
  if (i <= 0 || i === s.length - 1) throw new Error(`端点格式不是 REF.PIN：${endpoint}`);
  return { ref: s.slice(0, i), suffix: s.slice(i + 1) };
}

export function findPin(pins, endpoint) {
  const { ref, suffix } = parseEndpoint(endpoint);
  const alias = PIN_ALIASES[endpoint] || { name: suffix, number: suffix };
  const list = Array.isArray(pins?.[ref]) ? pins[ref] : [];
  const byNumber = list.find((p) => String(p.pinNumber) === String(alias.number));
  if (byNumber) return byNumber;
  const byName = list.find((p) => String(p.pinName) === String(alias.name));
  if (byName) return byName;
  throw new Error(`找不到引脚：${endpoint}（期望 pinNumber=${alias.number} / pinName=${alias.name}）`);
}

export function stubForPin(pin, length = 15) {
  const x = Number(pin.x);
  const y = Number(pin.y);
  const r = Number(pin.rotation);
  if (r === 0) return [x, y, x + length, y];
  if (r === 90) return [x, y, x, y + length];
  if (r === 180) return [x, y, x - length, y];
  if (r === 270) return [x, y, x, y - length];
  throw new Error(`引脚方向不是 0/90/180/270：${pin.pinNumber} rotation=${pin.rotation}`);
}

function overlap1d(a1, a2, b1, b2) {
  return Math.min(Math.max(a1, a2), Math.max(b1, b2)) - Math.max(Math.min(a1, a2), Math.min(b1, b2)) > 0;
}

function pointOnSegment(px, py, seg) {
  const [x1, y1, x2, y2] = seg;
  if (x1 === x2) return px === x1 && py >= Math.min(y1, y2) && py <= Math.max(y1, y2);
  if (y1 === y2) return py === y1 && px >= Math.min(x1, x2) && px <= Math.max(x1, x2);
  return false;
}

function segmentsConflict(a, b) {
  if (a.net === b.net) return false;
  const [ax1, ay1, ax2, ay2] = a.segment;
  const [bx1, by1, bx2, by2] = b.segment;
  const aH = ay1 === ay2;
  const bH = by1 === by2;
  if (aH && bH && ay1 === by1 && overlap1d(ax1, ax2, bx1, bx2)) return '共线重叠';
  if (!aH && !bH && ax1 === bx1 && overlap1d(ay1, ay2, by1, by2)) return '共线重叠';
  if (pointOnSegment(ax1, ay1, b.segment) || pointOnSegment(ax2, ay2, b.segment)) return '端点落在另一网络导线上';
  if (pointOnSegment(bx1, by1, a.segment) || pointOnSegment(bx2, by2, a.segment)) return '端点落在另一网络导线上';
  return null;
}

/**
 * 把逻辑网表端点映射到真实原理图引脚，生成同网名短桩。
 * 只生成数据，不调用 EDA；调用方负责 create。
 */
export function buildNetStubs({ netplan, pins, length = 15 }) {
  const stubs = [];
  const problems = [];
  const seenEndpoints = new Map();
  const seenPins = new Map();

  for (const net of netplan || []) {
    for (const endpoint of net.endpoints || []) {
      if (seenEndpoints.has(endpoint)) {
        problems.push(`端点重复出现：${endpoint}（${seenEndpoints.get(endpoint)} / ${net.net}）`);
        continue;
      }
      seenEndpoints.set(endpoint, net.net);
      try {
        const pin = findPin(pins, endpoint);
        const pinId = `${parseEndpoint(endpoint).ref}.${pin.pinNumber}`;
        if (seenPins.has(pinId)) {
          problems.push(`同一物理引脚被两个端点占用：${pinId}（${seenPins.get(pinId)} / ${endpoint}）`);
          continue;
        }
        seenPins.set(pinId, endpoint);
        stubs.push({
          net: net.net,
          endpoint,
          ref: parseEndpoint(endpoint).ref,
          pinNumber: pin.pinNumber,
          pinName: pin.pinName,
          x: pin.x,
          y: pin.y,
          rotation: pin.rotation,
          segment: stubForPin(pin, length)
        });
      } catch (e) {
        problems.push(e.message);
      }
    }
  }

  const conflicts = [];
  for (let i = 0; i < stubs.length; i++) {
    for (let j = i + 1; j < stubs.length; j++) {
      const reason = segmentsConflict(stubs[i], stubs[j]);
      if (reason) conflicts.push(`${reason}：${stubs[i].net}/${stubs[i].endpoint} ↔ ${stubs[j].net}/${stubs[j].endpoint}`);
    }
  }

  return {
    ok: problems.length === 0 && conflicts.length === 0,
    length,
    stubs,
    problems,
    conflicts
  };
}
