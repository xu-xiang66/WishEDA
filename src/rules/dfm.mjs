const SEVERITY_ORDER = { blocker: 0, high: 1, medium: 2, low: 3 };

function add(findings, row) {
  findings.push({
    id: row.id,
    severity: row.severity || 'medium',
    title: row.title,
    detail: row.detail || '',
    evidence: row.evidence || '',
    suggestion: row.suggestion || ''
  });
}

export function runDfm(project) {
  const findings = [];
  const stats = project.stats;

  if (project.indexError) {
    add(findings, {
      id: 'DFM001', severity: 'blocker', title: '工程索引缺失或损坏',
      detail: project.indexError, evidence: project.indexPath || '(没有 *.eprj3)',
      suggestion: '用嘉立创EDA专业版另存为 .eprj3 文件夹工程，确认索引文件在工程根目录。'
    });
  }
  if (!stats.schematics) {
    add(findings, {
      id: 'DFM002', severity: 'high', title: '没有原理图文档',
      detail: '工程里没有找到 .esch2 图页，无法做连接关系与器件核对。',
      evidence: project.root, suggestion: '在专业版中新建原理图并保存到工程。'
    });
  }
  if (!stats.pcbs) {
    add(findings, {
      id: 'DFM003', severity: 'high', title: '没有 PCB 文档',
      detail: '工程里没有找到 .epcb2，无法做布局/DRC/制造文件检查。',
      evidence: project.root, suggestion: '在专业版中新建 PCB 并导入原理图变更。'
    });
  }

  for (const d of project.duplicates || []) {
    add(findings, {
      id: 'DFM010', severity: 'medium', title: '位号重复',
      detail: `位号 ${d.designator || d.key} 在工程内出现多次，BOM 与贴片坐标会冲突。`,
      evidence: `${d.firstDocument} ↔ ${d.duplicateDocument}`,
      suggestion: '统一重新编号，保证位号全局唯一。'
    });
  }

  const seen = new Set();
  for (const c of project.components) {
    const key = c.designator || `${c.name}@${c.document}`;
    seen.add(key);

    if (!c.designator) {
      add(findings, {
        id: 'DFM011', severity: 'high', title: '元件缺少位号',
        detail: `元件 ${c.name || '(未命名)'} 没有 designator，BOM/坐标文件无法定位。`,
        evidence: c.document, suggestion: '为元件分配 R/C/U/J/TP 等位号。'
      });
    }
    if (!c.footprint) {
      add(findings, {
        id: 'DFM012', severity: 'high', title: '元件缺少封装',
        detail: `${c.designator || c.name || '(未命名)'} 没有封装，无法进入 PCB。`,
        evidence: c.document, suggestion: '在器件属性里绑定封装，或从立创商城库重新选型。'
      });
    }
    if (!c.manufacturer || !c.partNumber) {
      add(findings, {
        id: 'DFM013', severity: 'medium', title: 'BOM 关键字段不完整',
        detail: `${c.designator || c.name || '(未命名)'} 缺少制造商或料号，采购与替代料无法自动核对。`,
        evidence: c.document, suggestion: '补齐 manufacturer / partNumber，优先使用立创商城编号。'
      });
    }
  }

  const testPoints = project.components.filter((c) => /^(TP|TEST)/i.test(c.designator) || /test\s*point|测试点/i.test(c.name));
  if (project.components.length >= 8 && testPoints.length === 0) {
    add(findings, {
      id: 'DFM020', severity: 'medium', title: '没有测试点',
      detail: `工程有 ${project.components.length} 个元件，但没有 TP/TEST 位号或测试点元件。`,
      evidence: project.documents.map((d) => d.path).join(', '),
      suggestion: '给电源、地、关键通信线加测试点，方便首件调试。'
    });
  }

  for (const w of project.warnings.slice(0, 20)) {
    add(findings, {
      id: 'DFM030', severity: 'low', title: '工程记录无法解析',
      detail: `第 ${w.line} 行的记录不是合法 JSON，已跳过。`,
      evidence: `${w.file}:${w.line}`,
      suggestion: '用专业版重新保存该图页；不要用脚本直接改盘上的 .esch2/.epcb2。'
    });
  }

  findings.sort((a, b) => (SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]) || a.id.localeCompare(b.id));
  return findings;
}

export function summarizeFindings(findings) {
  const counts = { blocker: 0, high: 0, medium: 0, low: 0 };
  for (const f of findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
  return counts;
}
