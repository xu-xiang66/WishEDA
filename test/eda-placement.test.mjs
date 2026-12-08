import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { verifyPlacement } from '../src/lceda/placement.mjs';
import { sha256File } from '../src/viewer/obj.mjs';

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wisheda-eda-'));
  const stage = path.join(root, 'stage');
  fs.mkdirSync(path.join(stage, 'pcb'), { recursive: true });
  fs.mkdirSync(path.join(stage, 'sch'), { recursive: true });
  fs.mkdirSync(path.join(stage, 'viewer'), { recursive: true });
  fs.mkdirSync(path.join(stage, 'manufacturing'), { recursive: true });
  fs.mkdirSync(path.join(root, 'reports'), { recursive: true });
  fs.writeFileSync(path.join(stage, 'pcb', 'PCB4.epcb2'), 'pcb-bytes', 'utf8');
  fs.writeFileSync(path.join(stage, 'sch', 'P1.esch2'), 'sch-bytes', 'utf8');
  fs.writeFileSync(path.join(stage, 'viewer', 'product.zip'), 'zip-bytes', 'utf8');
  fs.writeFileSync(path.join(stage, 'viewer', 'product.obj'), 'obj-bytes', 'utf8');
  fs.writeFileSync(path.join(stage, 'manufacturing', 'gerber.zip'), 'gerber-bytes', 'utf8');
  fs.writeFileSync(path.join(stage, 'manufacturing', 'bom.xlsx'), 'bom-bytes', 'utf8');
  fs.writeFileSync(path.join(stage, 'manufacturing', 'pnp.xlsx'), 'pnp-bytes', 'utf8');
  fs.writeFileSync(path.join(stage, 'manufacturing', 'ipc.ipc'), 'ipc-bytes', 'utf8');

  const mfg = (name, rows) => ({
    path: `manufacturing/${name}`,
    bytes: fs.statSync(path.join(stage, 'manufacturing', name)).size,
    sha256: sha256File(path.join(stage, 'manufacturing', name))
  });

  const components = Array.from({ length: 15 }, (_, i) => ({
    designator: `X${i + 1}`,
    supplierId: `C${1000 + i}`,
    footprint: `FP-${i + 1}`
  }));
  const evidence = {
    ok: true,
    stage: 'eda-placement',
    project: { stagingProject: stage },
    board: 'WishEDA Product V1',
    schematic: 'Schematic4',
    pcb: 'PCB4',
    componentCount: 15,
    components,
    drc: { state: 'passed', totalCount: 0 },
    netlist: { connected: true, netCount: 11 },
    routing: {
      lines: 140,
      vias: 16,
      drcState: 'passed',
      byNet: {
        GND: 45, VBUS: 11, '3V3': 27, I2C_SDA: 11, I2C_SCL: 8,
        LED_CTRL: 7, LED_A: 6, LED_K: 2, BUTTON: 4, USB_CC1: 10, USB_CC2: 9
      }
    },
    manufacturing: {
      gerber: {
        ...mfg('gerber.zip'),
        entries: [
          'Gerber_TopLayer.GTL', 'Gerber_BottomLayer.GBL', 'Gerber_TopSilkscreenLayer.GTO',
          'Gerber_BottomSilkscreenLayer.GBO', 'Gerber_TopSolderMaskLayer.GTS',
          'Gerber_BottomSolderMaskLayer.GBS', 'Gerber_TopPasteMaskLayer.GTP',
          'Gerber_BoardOutlineLayer.GKO', 'Gerber_DocumentLayer.GDL',
          'Gerber_DrillDrawingLayer.GDD', 'Drill_PTH_Through.DRL',
          'Drill_NPTH_Through.DRL', 'Drill_PTH_Through_Via.DRL',
          'FlyingProbeTesting.json', 'PCB下单必读.txt'
        ]
      },
      bom: { ...mfg('bom.xlsx'), sheetRows: 14 },
      pickAndPlace: { ...mfg('pnp.xlsx'), sheetRows: 16 },
      ipcD356A: mfg('ipc.ipc')
    },
    engineeringRelease: true,
    release: {
      netlistConnected: true,
      copperRouted: true,
      drcPassed: true,
      gerberReady: true,
      physicalTested: false
    },
    files: {
      pcb: 'pcb/PCB4.epcb2',
      pcbBytes: 9,
      pcbSha256: sha256File(path.join(stage, 'pcb', 'PCB4.epcb2')),
      schematic: 'sch/P1.esch2',
      schematicBytes: 9,
      schematicSha256: sha256File(path.join(stage, 'sch', 'P1.esch2'))
    },
    threed: {
      zip: 'viewer/product.zip',
      zipBytes: 9,
      zipSha256: sha256File(path.join(stage, 'viewer', 'product.zip')),
      obj: 'viewer/product.obj',
      objBytes: 9,
      objSha256: sha256File(path.join(stage, 'viewer', 'product.obj'))
    },
    productionReady: false
  };
  const evidencePath = path.join(root, 'reports', 'eda-placement.json');
  fs.writeFileSync(evidencePath, JSON.stringify(evidence), 'utf8');
  return { root, stage, evidencePath };
}

test('EDA-V10 证据链一致：落位+连网+铜箔+Gerber/BOM/坐标/IPC 哈希全对', () => {
  const { root, stage, evidencePath } = fixture();
  const result = verifyPlacement({ stageDir: stage, evidencePath });
  assert.equal(result.ok, true);
  assert.equal(result.checks.length, 15);
  assert.ok(result.checks.every((c) => c.status === 'pass'));
  assert.equal(result.productionReady, false);
  fs.rmSync(root, { recursive: true, force: true });
});

test('EDA-T02 文件被改动：哈希不符必须失败，不沿用旧 DRC pass', () => {
  const { root, stage, evidencePath } = fixture();
  fs.writeFileSync(path.join(stage, 'pcb', 'PCB4.epcb2'), 'tampered', 'utf8');
  const result = verifyPlacement({ stageDir: stage, evidencePath });
  assert.equal(result.ok, false);
  assert.ok(result.checks.some((c) => c.id === 'EDA-V06' && c.status === 'fail'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('EDA-T03 证据缺失：明确失败，不返回假通过', () => {
  const result = verifyPlacement({ evidencePath: path.join(os.tmpdir(), 'no-such-eda-evidence.json') });
  assert.equal(result.ok, false);
  assert.equal(result.checks[0].id, 'EDA-V01');
  assert.equal(result.productionReady, false);
});

test('EDA-T04 Gerber 缺失：制造证据链必须失败', () => {
  const { root, stage, evidencePath } = fixture();
  fs.rmSync(path.join(stage, 'manufacturing', 'gerber.zip'));
  const result = verifyPlacement({ stageDir: stage, evidencePath });
  assert.equal(result.ok, false);
  assert.ok(result.checks.some((c) => c.id === 'EDA-V11' && c.status === 'fail'));
  fs.rmSync(root, { recursive: true, force: true });
});
