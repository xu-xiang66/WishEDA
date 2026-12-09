import test from 'node:test';
import assert from 'node:assert/strict';
import { makeFidelity } from '../src/viewer/pro-render.mjs';

function comp(overrides = {}) {
  return {
    designator: 'U1',
    footprint: 'QFN-32',
    model3D: 'ESP32-C3-MINI-1',
    addIntoBom: true,
    nets: ['3V3', 'GND'],
    ...overrides
  };
}

test('FID-01 全部元件有真实 3D/封装/BOM/网络时，覆盖率为 100%', () => {
  const f = makeFidelity(Array.from({ length: 15 }, (_, i) => comp({ designator: `U${i + 1}` })));
  assert.equal(f.total, 15);
  assert.equal(f.model3d, 15);
  assert.equal(f.model3dPct, 100);
  assert.equal(f.footprintPct, 100);
  assert.equal(f.bomPct, 100);
  assert.equal(f.netsPct, 100);
});

test('FID-02 缺 3D/封装/网络/未进 BOM 时，按真实数量降级，不伪造 100%', () => {
  const f = makeFidelity([
    comp(),
    comp({ designator: 'U2', model3D: null }),
    comp({ designator: 'U3', footprint: null }),
    comp({ designator: 'U4', nets: [] }),
    comp({ designator: 'U5', addIntoBom: false })
  ]);
  assert.equal(f.total, 5);
  assert.equal(f.model3d, 4);
  assert.equal(f.model3dPct, 80);
  assert.equal(f.footprint, 4);
  assert.equal(f.footprintPct, 80);
  assert.equal(f.bom, 4);
  assert.equal(f.bomPct, 80);
  assert.equal(f.nets, 4);
  assert.equal(f.netsPct, 80);
});

test('FID-03 空板不产生 NaN/100%，明确为 0', () => {
  const f = makeFidelity([]);
  assert.equal(f.total, 0);
  assert.equal(f.model3dPct, 0);
  assert.equal(f.footprintPct, 0);
  assert.equal(f.bomPct, 0);
  assert.equal(f.netsPct, 0);
  assert.match(f.note, /不是逐元件外观相似度评分/);
});
