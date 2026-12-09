import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMove, MIL_PER_MM, MAX_MOVE_MM } from '../src/viewer/pro-write.mjs';

test('WRITE-01 受控试移参数归一化：位号大写、mm 转 mil', () => {
  const move = normalizeMove({ ref: ' c1 ', dxMm: 1, dyMm: -0.5 });
  assert.equal(move.designator, 'C1');
  assert.equal(move.dxMm, 1);
  assert.equal(move.dyMm, -0.5);
  assert.ok(Math.abs(move.dxMil - MIL_PER_MM) < 1e-9);
  assert.ok(Math.abs(move.dyMil + MIL_PER_MM / 2) < 1e-9);
});

test('WRITE-02 缺少位号直接拒绝', () => {
  assert.throws(() => normalizeMove({ dxMm: 1 }), /缺少位号/);
});

test('WRITE-03 非数字位移直接拒绝', () => {
  assert.throws(() => normalizeMove({ ref: 'C1', dxMm: 'abc' }), /必须是数字/);
});

test('WRITE-04 单轴超过 5mm 直接拒绝', () => {
  assert.throws(() => normalizeMove({ ref: 'C1', dxMm: MAX_MOVE_MM + 0.01 }), /最多 5 mm/);
});

test('WRITE-05 位移同时为 0 直接拒绝', () => {
  assert.throws(() => normalizeMove({ ref: 'C1', dxMm: 0, dyMm: 0 }), /不能同时为 0/);
});

test('WRITE-06 边界 5mm 可用', () => {
  const move = normalizeMove({ ref: 'R1', dxMm: MAX_MOVE_MM, dyMm: 0 });
  assert.equal(move.dxMm, MAX_MOVE_MM);
});
