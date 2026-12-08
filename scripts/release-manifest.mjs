import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from '../src/viewer/obj.mjs';

const root = path.resolve('.');
const statePath = path.join(root, 'viewer', 'product-state.json');
const handoffPath = path.join(root, 'reports', 'real-handoff.md');
const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
const eda = state.edaPlacement || {};
const handoffText = fs.existsSync(handoffPath) ? fs.readFileSync(handoffPath, 'utf8') : '';
const artifacts = [
  ['EDA 证据', 'reports/eda-placement.json'],
  ['Gerber', eda.gerber],
  ['BOM', eda.bom],
  ['坐标', eda.pickAndPlace],
  ['IPC-D-356A', eda.ipc],
  ['交付核对', 'reports/real-handoff.md']
].filter(([, rel]) => rel).map(([name, rel]) => {
  const abs = path.resolve(root, rel);
  return {
    name,
    path: rel.replace(/\\/g, '/'),
    exists: fs.existsSync(abs),
    bytes: fs.existsSync(abs) ? fs.statSync(abs).size : 0,
    sha256: fs.existsSync(abs) ? sha256File(abs) : null
  };
});

const manifest = {
  project: state.productName || 'WishEDA',
  generatedAt: new Date().toISOString(),
  release: 'trial-production-candidate',
  engineeringRelease: eda.engineeringRelease === true,
  productionReady: state.productionReady === true,
  orderPlaced: false,
  handoff: {
    report: 'reports/real-handoff.md',
    passed: /结论：.*齐套/.test(handoffText),
    detail: (handoffText.match(/交付：.*/) || [''])[0]
  },
  gates: {
    placement: eda.status === 'passed' && Number(eda.components) === 15,
    netlist: eda.connected === true && Number(eda.netCount) === 11,
    routing: eda.routed === true && Number(eda.copperLines) >= 100 && Number(eda.vias) >= 8,
    drc: eda.status === 'passed',
    manufacturing: Boolean(eda.gerber && eda.bom && eda.pickAndPlace && eda.ipc),
    handoff: /结论：.*齐套/.test(handoffText),
    ordered: false,
    panelizationReviewed: false,
    physicalTested: false
  },
  blockers: state.productionBlockers || [],
  artifacts,
  note: '证据链达到可报价/可打样候选；未下单、未做拼板与嘉立创工艺复核、未做实物上电/热/EMC/跌落测试，不能写成量产放行。'
};

fs.writeFileSync(path.join(root, 'reports', 'production-release.json'), JSON.stringify(manifest, null, 2), 'utf8');
console.log(JSON.stringify({ release: manifest.release, gates: manifest.gates, blockers: manifest.blockers.length }, null, 2));
