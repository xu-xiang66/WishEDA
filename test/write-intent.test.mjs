import test from 'node:test';
import assert from 'node:assert/strict';
import { detectWriteProbeIntent, buildWriteProbeResponse } from '../src/viewer/write-intent.mjs';

const professional = {
  available: true,
  sessions: [{ id: 's1' }],
  projects: [{ name: 'WishEDA Product 20261208', file: 'D:\\WishEDA\\WishEDA Smoke 20261208.eprj3', dir: 'D:\\WishEDA\\WishEDA Product 20261208' }]
};

test('WRITEINT-01 右移 1mm 识别为 C1 +X 1mm', () => {
  const r = detectWriteProbeIntent('把 C1 往右挪 1mm，看看会不会碰线');
  assert.equal(r.ref, 'C1');
  assert.equal(r.dxMm, 1);
  assert.equal(r.dyMm, 0);
  assert.deepEqual(r.directions, ['右']);
});

test('WRITEINT-02 左移 0.5mm 识别为 -X', () => {
  const r = detectWriteProbeIntent('R2 向左移动 0.5 毫米，跑一下 DRC');
  assert.equal(r.ref, 'R2');
  assert.equal(r.dxMm, -0.5);
  assert.equal(r.dyMm, 0);
});

test('WRITEINT-03 下移识别为 -Y', () => {
  const r = detectWriteProbeIntent('把 U3 往下挪 2mm，看看会不会短路');
  assert.equal(r.ref, 'U3');
  assert.equal(r.dxMm, 0);
  assert.equal(r.dyMm, -2);
});

test('WRITEINT-04 显式 dx/dy 优先', () => {
  const r = detectWriteProbeIntent('试移 C1 dx=1.5 dy=-0.25，PCB4 跑 DRC');
  assert.equal(r.dxMm, 1.5);
  assert.equal(r.dyMm, -0.25);
  assert.equal(r.explicit, true);
});

test('WRITEINT-05 没有位号的概念移动不命中', () => {
  assert.equal(detectWriteProbeIntent('把屏幕移到外壳正面'), null);
});

test('WRITEINT-06 PCB4 不会被当成位号', () => {
  assert.equal(detectWriteProbeIntent('把 PCB4 移到右边'), null);
});

test('WRITEINT-07 有试移意图但没写距离时默认 1mm，仍待确认', () => {
  const r = detectWriteProbeIntent('试移 C1，看看 DRC');
  assert.equal(r.ref, 'C1');
  assert.equal(r.dxMm, 1);
});

test('WRITEINT-08 生成提案但不执行写入', () => {
  const r = buildWriteProbeResponse({
    text: '把 C1 往右挪 1mm，看看会不会碰线，PCB4',
    professional,
    setup: { model: 'qwen', provider: 'local' }
  });
  assert.equal(r.ok, true);
  assert.equal(r.llmUsed, false);
  assert.equal(r.writeProposal.tool, 'write-probe');
  assert.equal(r.writeProposal.params.ref, 'C1');
  assert.equal(r.writeProposal.params.pcb, 'PCB4');
  assert.equal(r.writeProposal.available, true);
  assert.equal(r.spec.handoff, null);
  assert.match(r.reply, /还没动手/);
});

test('WRITEINT-09 超过 5mm 生成阻断提案，不抛异常', () => {
  const r = buildWriteProbeResponse({
    text: '把 C1 往右挪 8mm 看看会不会碰线',
    professional
  });
  assert.equal(r.ok, true);
  assert.ok(r.writeProposal.error);
  assert.match(r.writeProposal.error, /最多 5 mm/);
  assert.match(r.reply, /不能执行/);
});

test('WRITEINT-10 不把 Agent 自己生成的 Write 副本当默认工程', () => {
  const r = buildWriteProbeResponse({
    text: '把 C1 往右挪 1mm，看看会不会碰线，PCB4',
    professional: {
      available: true,
      projects: [
        { name: 'WishEDA Agent Write 20261209083832', file: 'D:\\tmp\\a.eprj3', dir: 'D:\\tmp\\a' },
        { name: 'WishEDA Product 20261208', file: 'D:\\tmp\\p.eprj3', dir: 'D:\\tmp\\p' }
      ]
    }
  });
  assert.equal(r.writeProposal.project.name, 'WishEDA Product 20261208');
  assert.equal(r.writeProposal.projects.length, 1);
});

test('WRITEINT-11 沿用用户在专业工具卡里选中的工程与 PCB', () => {
  const r = buildWriteProbeResponse({
    text: '把 C1 往右挪 1mm，看看会不会碰线',
    professional: {
      available: true,
      projects: [
        { name: 'A 工程', file: 'D:\\tmp\\a.eprj3', dir: 'D:\\tmp\\a' },
        { name: 'B 工程', file: 'D:\\tmp\\b.eprj3', dir: 'D:\\tmp\\b' }
      ]
    },
    context: { projectFile: 'D:\\tmp\\b.eprj3', pcb: 'PCB4' }
  });
  assert.equal(r.writeProposal.project.name, 'B 工程');
  assert.equal(r.writeProposal.params.pcb, 'PCB4');
  assert.equal(r.writeProposal.contextUsed.project, true);
  assert.equal(r.writeProposal.contextUsed.pcb, true);
});

test('WRITEINT-12 用户这句话点名 PCB 时覆盖上下文 PCB', () => {
  const r = buildWriteProbeResponse({
    text: '把 C1 往右挪 1mm，看看 PCB3 的 DRC',
    professional: {
      available: true,
      projects: [{ name: 'A 工程', file: 'D:\\tmp\\a.eprj3', dir: 'D:\\tmp\\a' }]
    },
    context: { projectFile: 'D:\\tmp\\a.eprj3', pcb: 'PCB4' }
  });
  assert.equal(r.writeProposal.params.pcb, 'PCB3');
  assert.equal(r.writeProposal.contextUsed.pcb, false);
});
