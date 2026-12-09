import fs from 'node:fs';
import path from 'node:path';
import { displayPath } from '../util/paths.mjs';
import { unzipSync, strFromU8 } from 'fflate';

const GERBER_EXT = new Set(['.gbr', '.ger', '.gtl', '.gbl', '.gts', '.gbs', '.gto', '.gbo', '.drl', '.xln']);
const GERBER_ZIP_HINT = /(gerber|pcb|制板|嘉立创)/i;
const BOM_HINT = /(bom|物料|用料)/i;
const POS_HINT = /(坐标|pick|place|pos|cpn|centroid|cpl)/i;
const DESIGNATOR_RE = /\b[A-Z]{1,4}\d{1,4}\b/g;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '.cache') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function unzipEntries(file) {
  try {
    return unzipSync(new Uint8Array(fs.readFileSync(file)));
  } catch {
    return null;
  }
}

function isGerberZip(file) {
  if (path.extname(file).toLowerCase() !== '.zip') return false;
  if (!GERBER_ZIP_HINT.test(path.basename(file))) return false;
  const entries = unzipEntries(file);
  if (!entries) return false;
  return Object.keys(entries).some((name) => GERBER_EXT.has(path.extname(name).toLowerCase()));
}

function readText(file) {
  if (path.extname(file).toLowerCase() === '.xlsx') {
    const entries = unzipEntries(file);
    if (!entries) return '';
    return Object.entries(entries)
      .filter(([name]) => /^xl\/(sharedStrings|worksheets\/.*)\.xml$/i.test(name))
      .map(([, data]) => strFromU8(data))
      .join('\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }
  return fs.readFileSync(file, 'utf8');
}

function readDesignators(file, known) {
  const text = readText(file);
  const found = new Set();
  for (const m of text.matchAll(DESIGNATOR_RE)) {
    const d = m[0].toUpperCase();
    if (known.has(d)) found.add(d);
  }
  return found;
}

export function checkHandoff(project, opts = {}) {
  const root = path.resolve(opts.dir || project.root);
  const files = walk(root);
  const standaloneGerbers = files.filter((f) => GERBER_EXT.has(path.extname(f).toLowerCase()));
  const gerberZips = files.filter((f) => isGerberZip(f));
  const gerbers = [...standaloneGerbers, ...gerberZips];
  const boms = files.filter((f) => /\.(csv|xlsx|xls)$/i.test(f) && BOM_HINT.test(path.basename(f)));
  const positions = files.filter((f) => /\.(csv|xlsx|txt)$/i.test(f) && POS_HINT.test(path.basename(f)));
  const known = new Set((project.components || []).map((c) => String(c.designator || '').toUpperCase()).filter(Boolean));
  const findings = [];
  const add = (id, severity, title, detail, evidence, suggestion) => findings.push({ id, severity, title, detail, evidence, suggestion });

  if (!gerbers.length) {
    add('HND001', 'blocker', '未找到 Gerber/钻孔文件', '打样厂无法只靠工程源文件生产，必须有 Gerber 与钻孔文件。', root, '从嘉立创EDA导出 Gerber 与钻孔文件到工程目录。');
  }
  if (!boms.length) {
    add('HND002', 'high', '未找到 BOM 文件', '无法核对物料、位号与料号。', root, '导出 BOM（含位号、料号、封装、数量）。');
  }
  if (!positions.length) {
    add('HND003', 'high', '未找到坐标文件', 'SMT 贴片需要坐标文件定位每个位号。', root, '导出 Pick&Place/坐标文件（含位号、X、Y、旋转角）。');
  }

  const knownList = [...known];
  for (const [label, list] of [['BOM', boms], ['坐标', positions]]) {
    if (!list.length || !knownList.length) continue;
    const union = new Set();
    for (const f of list) for (const d of readDesignators(f, known)) union.add(d);
    if (!union.size) {
      add('HND004', 'medium', `${label} 文件里识别不到位号`, `工程有 ${knownList.length} 个位号，但 ${label} 文件里一个都没匹配到，可能是表头/编码格式不同。`, list.join('; '), '人工确认列名与编码；必要时把位号列导出为纯文本 CSV。');
      continue;
    }
    const missing = knownList.filter((d) => !union.has(d));
    if (missing.length) {
      add('HND005', 'high', `${label} 缺少 ${missing.length} 个位号`, `缺失：${missing.slice(0, 40).join(', ')}${missing.length > 40 ? ' …' : ''}`, list.join('; '), '补齐缺失位号，或确认这些器件不参与贴片/采购。');
    }
  }

  return {
    ok: findings.length === 0,
    project: { name: project.name, root: project.root, components: knownList.length },
    artifacts: { gerbers, boms, positions },
    findings
  };
}

export function renderHandoff(result) {
  const rows = result.findings.map((f) => `| ${f.id} | ${f.severity} | ${f.title} | ${String(f.detail).replace(/\|/g, '\\|')} |`);
  return `# WishEDA 交付核对报告

- 工程：**${result.project.name}**
- 目录：\`${displayPath(result.project.root)}\`
- 元件位号：${result.project.components} 个
- Gerber/钻孔：${result.artifacts.gerbers.length} 个
- BOM：${result.artifacts.boms.length} 个
- 坐标文件：${result.artifacts.positions.length} 个
- 结论：${result.ok ? '交付包齐套，未发现缺项' : `发现 ${result.findings.length} 个缺项，先补齐再打样`}

## 缺项

${rows.length ? `| 编号 | 等级 | 问题 | 说明 |\n| --- | --- | --- | --- |\n${rows.join('\n')}` : '未发现缺项。'}

## 文件清单

${['gerbers', 'boms', 'positions'].map((k) => `### ${k}\n\n${result.artifacts[k].length ? result.artifacts[k].map((f) => `- \`${f}\``).join('\n') : '（空）'}`).join('\n\n')}
`;
}
