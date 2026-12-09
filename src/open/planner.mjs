// 开放式设计规划器（v0.4 MVP）。
// 它负责把“目标”变成可检查的设计计划：规格、候选、选择、BOM、网表草案、
// 规划检查、EDA 执行计划和放行门。它不会伪造原理图/PCB/DRC/生产资料。

import fs from 'node:fs';
import path from 'node:path';
import { CATALOG, getCatalogItem } from '../product/catalog.mjs';
import { buildBom, buildNetplan, pinsFor } from '../product/build.mjs';
import {
  OPEN_DOMAIN,
  UNVERIFIED_CANDIDATES,
  candidatesFor,
  groupSummary,
  resolveSelection,
  selectedItems
} from './library.mjs';
import { assessMobileGoal, renderAssessmentMarkdown } from './assess.mjs';

const REFERENCES = [
  {
    title: '嘉立创EDA专业版用户指南：扩展 API 参考',
    url: 'https://prodocs.lceda.cn/cn/api/reference/pro-api.html'
  },
  {
    title: '嘉立创EDA专业版用户指南：命令行客户端（原理图放件、连网、PCB 自动布线）',
    url: 'https://prodocs.lceda.cn/cn/api/guide/cli.html'
  },
  {
    title: 'PCB_Document.autoRouting()（BETA，900 秒硬上限）',
    url: 'https://prodocs.easyeda.com/cn/api/reference/pro-api.pcb_document.autorouting.html'
  },
  {
    title: 'PCB_Document.startAutoRouting()（作业模型）',
    url: 'https://prodocs.lceda.cn/cn/api/reference/pro-api.pcb_document.startautorouting.html'
  },
  {
    title: 'SKiDL：用 Python 描述电路、ERC、生成可编辑原理图',
    url: 'https://devbisme.github.io/skidl/'
  },
  {
    title: 'PCBSchemaGen：LLM + 数据手册知识图谱 + 子图同构校验',
    url: 'https://arxiv.org/pdf/2602.00510v1'
  },
  {
    title: 'IoTGen：LLM 驱动的 IoT PCB 生成（分阶段人工确认）',
    url: 'https://dl.acm.org/doi/pdf/10.1145/3745756.3809239'
  },
  {
    title: 'SchGen：面向 PCB 原理图的语义化代码表示',
    url: 'https://arxiv.org/pdf/2605.30345'
  }
];

function check(id, title, status, detail, extra = {}) {
  return { id, title, status, detail, ...extra };
}

function round(n, digits = 2) {
  const p = 10 ** digits;
  return Math.round((Number(n) || 0) * p) / p;
}

function sumBom(bom) {
  return {
    lines: bom.length,
    qty: bom.reduce((sum, line) => sum + line.qty, 0),
    totalCny: round(bom.reduce((sum, line) => sum + line.extended, 0), 2),
    currency: 'CNY'
  };
}

function requiredMissing(items) {
  const set = new Set(items.map((item) => item.id));
  const missing = [];
  const groups = new Map();
  for (const item of CATALOG) {
    if (!item.alternativeGroup) continue;
    if (!groups.has(item.alternativeGroup)) groups.set(item.alternativeGroup, []);
    groups.get(item.alternativeGroup).push(item);
  }
  for (const item of CATALOG) {
    if (!item.required) continue;
    if (item.alternativeGroup) {
      if (!groups.get(item.alternativeGroup).some((candidate) => set.has(candidate.id))) {
        const names = groups.get(item.alternativeGroup).map((candidate) => candidate.name).join(' / ');
        if (!missing.includes(names)) missing.push(names);
      }
    } else if (!set.has(item.id)) {
      missing.push(item.name);
    }
  }
  return missing;
}

function planningChecks({ parsed, items, bom, bomSummary, netplan, pins }) {
  const checks = [];
  const missing = requiredMissing(items);
  checks.push(check(
    'OPEN-01',
    '关键块齐全',
    missing.length ? 'fail' : 'pass',
    missing.length ? `缺少：${missing.join('、')}` : '电源、主控、传感、输出、输入与阻容均有已验证块。'
  ));

  const malformed = bom.filter((line) => !line.refs?.length || !line.package || !Number.isFinite(line.unitPrice));
  checks.push(check(
    'OPEN-02',
    'BOM 结构可用',
    malformed.length ? 'fail' : 'pass',
    malformed.length
      ? `以下行缺位号/封装/价格：${malformed.map((line) => line.name).join('、')}`
      : `${bomSummary.lines} 行 / ${bomSummary.qty} 个器件，均有位号、封装和单价。`,
    { value: bomSummary }
  ));

  const ldo = items.find((item) => item.id === 'ams1117-3.3');
  const loadMa = round(items.reduce((sum, item) => sum + (item.currentMa || 0), 0), 1);
  const ratedMa = 800;
  const loadOk = !!ldo && loadMa <= ratedMa * 0.8;
  checks.push(check(
    'OPEN-03',
    '3.3V 负载裕量',
    loadOk ? 'pass' : 'fail',
    ldo
      ? `估算负载 ${loadMa} mA / LDO ${ratedMa} mA，占 ${round(loadMa / ratedMa * 100, 1)}%；门限 80%。`
      : '没有 3.3V LDO，无法建立主电源轨。',
    { value: { loadMa, ratedMa } }
  ));

  const sensors = items.filter((item) => item.alternativeGroup === 'env-sensor' && item.i2cAddress != null);
  const addressSet = new Set(sensors.map((item) => item.i2cAddress));
  checks.push(check(
    'OPEN-04',
    'I2C 地址不冲突',
    sensors.length === 1 && addressSet.size === 1 ? 'pass' : 'fail',
    sensors.length === 1
      ? `${sensors[0].name} 使用 0x${sensors[0].i2cAddress.toString(16)}；同组只选一颗。`
      : `期望恰好一颗环境传感器，实际 ${sensors.length} 颗。`
  ));

  const endpoints = netplan.flatMap((net) => net.endpoints);
  const duplicateEndpoints = endpoints.filter((endpoint, index) => endpoints.indexOf(endpoint) !== index);
  checks.push(check(
    'OPEN-05',
    '网表草案自洽',
    netplan.length >= 9 && endpoints.length >= 30 && duplicateEndpoints.length === 0 ? 'pass' : 'fail',
    `${netplan.length} 条网络 / ${endpoints.length} 个端点；重复端点 ${duplicateEndpoints.length} 个。`,
    { value: { nets: netplan.length, endpoints: endpoints.length, duplicateEndpoints: [...new Set(duplicateEndpoints)] } }
  ));

  checks.push(check(
    'OPEN-06',
    'GPIO 映射存在',
    Object.keys(pins || {}).length >= 4 ? 'pass' : 'fail',
    `已生成 ${Object.keys(pins || {}).length} 组 GPIO 映射；仍需在真实固件与 EDA 引脚坐标中复核。`
  ));

  if (parsed.spec.budgetCny == null) {
    checks.push(check(
      'OPEN-07',
      '预算',
      'not-applicable',
      '目标没有给出预算；已输出 BOM 估算，采购前需按实时库存/价格复核。',
      { applicable: false }
    ));
  } else {
    const over = bomSummary.totalCny > parsed.spec.budgetCny;
    checks.push(check(
      'OPEN-07',
      '预算',
      over ? 'fail' : 'pass',
      `BOM 估算 ¥${bomSummary.totalCny} / 目标 ¥${parsed.spec.budgetCny}。`,
      { value: { totalCny: bomSummary.totalCny, budgetCny: parsed.spec.budgetCny } }
    ));
  }

  if (parsed.spec.enclosure) {
    checks.push(check(
      'OPEN-08',
      '外壳/装配',
      'planned',
      '目标包含外壳；需要 scene.json、板级 bounds 和真实 3D 导出后才能做板壳干涉检查。',
      { gate: '3d' }
    ));
  } else {
    checks.push(check(
      'OPEN-08',
      '外壳/装配',
      'not-applicable',
      '目标未要求外壳；仍建议在打样前补板框、接口开口和装配检查。',
      { applicable: false }
    ));
  }

  return checks;
}

function buildEdaPlan() {
  const items = [
    ['EDA-01', '打开/新建工程并锁定副本', 'lceda-pro open / DMT_Project', '不直接改源工程；先复制 staging。'],
    ['EDA-02', '放器件、写位号与属性', 'SCH_PrimitiveComponent.create / modify', '符号、封装、LCSC 料号必须来自已验证库。'],
    ['EDA-03', '按网表连导线', 'SCH_PrimitiveWire.create', '导线端点必须与引脚坐标完全一致；网络名要读回复核。'],
    ['EDA-04', '读回网表', 'SCH_Netlist.getNetlist("Protel2")', '网络数、端点数、重复端点必须与设计计划一致。'],
    ['EDA-05', '导入 PCB 变更', 'PCB_Document.importChanges', '导入后先确认器件仍在板内。'],
    ['EDA-06', '自动布局/布线', 'PCB_Document.startAutoRouting', 'BETA；autoRouting 有 900 秒硬上限，优先用作业模型。'],
    ['EDA-07', '带网络 DRC', 'PCB_Drc.checkDetailed', '以本次真实返回为准，不能沿用旧结论。'],
    ['EDA-08', '导出生产资料', 'PCB_ManufactureData.getGerberFile / getBomFile / getPickAndPlaceFile', 'Gerber、BOM、坐标、IPC 必须同板同版本。'],
    ['EDA-09', '证据核验', 'wisheda eda-verify', '核对哈希、网络、铜箔、过孔、DRC 与交付包。']
  ];
  return items.map(([id, action, api, note]) => ({
    id,
    action,
    api,
    status: 'planned',
    execution: 'not-run',
    note,
    gate: '真实 EDA 会话 + 已验证符号/封装 + 本次证据'
  }));
}

function renderCandidates(design) {
  const lines = [
    '| 组 | 候选 | 状态 | 当前选择 | 说明 |',
    '|---|---|---|---|---|'
  ];
  for (const group of ['mcu', 'power', 'sensor', 'output', 'input', 'passive']) {
    const items = design.candidates.filter((item) => item.block === group);
    for (const item of items) {
      lines.push(`| ${item.blockLabel} | ${item.name} | ${item.status} | ${item.selected ? '是' : '否'} | ${item.reason || ''} |`);
    }
  }
  for (const item of UNVERIFIED_CANDIDATES) {
    if (design.candidates.some((candidate) => candidate.id === item.id)) continue;
    lines.push(`| 未开放 | ${item.name} | ${item.status} | 否 | ${item.reason} |`);
  }
  return lines.join('\n');
}

function renderDesignMarkdown(design) {
  const candidateTable = renderCandidates(design);
  const bomRows = design.bom.map((line) => (
    `| ${line.refs.join(', ')} | ${line.name} | ${line.package} | ${line.qty} | ¥${line.unitPrice.toFixed(2)} | ¥${line.extended.toFixed(2)} |`
  )).join('\n');
  const netRows = design.netplan.map((net) => `| ${net.net} | ${net.endpoints.join(', ')} | ${net.note} |`).join('\n');
  const checkRows = design.checks.map((item) => (
    `| ${item.id} | ${item.title} | ${item.status} | ${item.detail} |`
  )).join('\n');
  const edaRows = design.edaPlan.map((step) => (
    `| ${step.id} | ${step.action} | \`${step.api}\` | ${step.execution} | ${step.note} |`
  )).join('\n');
  const refs = REFERENCES.map((ref) => `- [${ref.title}](${ref.url})`).join('\n');
  const unsupported = design.unsupported.length
    ? design.unsupported.map((item) => `- **${item.code}**：${item.message} 下一步：${item.nextStep}`).join('\n')
    : '- 本次目标未命中未验证块。';

  return `# WishEDA 开放式设计计划：${design.spec.goal}

> 阶段：**设计计划（plan-only）**，不是已生成的原理图/PCB，也不是可打样结论。
> 生成时间：${design.generatedAt}
> 领域：${design.domain.label}（${design.domain.id}）

## 1. 目标与规格

- 原始目标：${design.spec.goal}
- 主控：${design.spec.mcuName}
- 供电：${design.domain.power}
- 传感器：${design.spec.sensorName}
- 输出：${design.spec.outputNames.join('、')}
- 联网：${design.spec.wireless ? 'WiFi/BLE 由 ESP32-C3 承担' : '未要求'}
- 外壳：${design.spec.enclosure ? '需要 3D 打印外壳/结构检查' : '未要求'}
- 目标数量：${design.spec.targetQty}

## 2. 选件建议（用户可改）

${candidateTable}

> 只能从 \`verified\` 的块中选；\`--select aht20\` 这类显式选择会替换同组默认件。未验证块不会静默变成默认件。

## 3. 已选 BOM（估算）

| 位号 | 器件 | 封装 | 数量 | 单价 | 小计 |
|---|---|---|---:|---:|---:|
${bomRows}

**合计：¥${design.bomSummary.totalCny} / ${design.bomSummary.qty} 个器件 / ${design.bomSummary.lines} 行 BOM。**
价格是仓库内估算，不是实时立创商城价格；下单前必须按库存和阶梯价复核。

## 4. 网表草案

| 网络 | 端点 | 说明 |
|---|---|---|
${netRows}

这是**设计计划网表**，尚未写入 EDA；真实落位后必须用 \`SCH_Netlist.getNetlist\` 读回核对。

## 5. 规划检查

| 检查 | 项目 | 结果 | 说明 |
|---|---|---|---|
${checkRows}

规划检查全部通过只代表“计划自洽”，不代表电气、热、EMC、安规或可制造性通过。

## 6. EDA 执行计划（尚未执行）

| 步骤 | 动作 | API | 状态 | 说明 |
|---|---|---|---|---|
${edaRows}

自动布线注意：\`PCB_Document.autoRouting()\` 当前是 BETA，内部有固定 900 秒硬上限，CLI \`--timeout\` 不能覆盖；优先用 \`startAutoRouting\` 作业模型查询进度/取消/读日志。

## 7. 放行门

- 规划：${design.gates.planning}
- 原理图：${design.gates.schematic}
- PCB：${design.gates.pcb}
- DRC：${design.gates.drc}
- 生产资料：${design.gates.manufacturing}
- 量产：${design.gates.production}

**当前结论：${design.gates.reason}**

## 8. 未验证/拒绝

${unsupported}

## 9. 参考

${refs}
`;
}

function renderChecklistMarkdown(design) {
  const choices = design.bom.map((line) => `- [ ] ${line.refs.join(', ')}：${line.name}（${line.package}）`).join('\n');
  return `# 选件确认清单：${design.spec.goal}

在进入真实 EDA 前，请逐项确认：

${choices}

- [ ] 供电只走 USB-C 5V，确认不接市电/高压。
- [ ] 传感器量程/接口符合场景（${design.spec.sensorName}）。
- [ ] 外壳有 USB-C 开口、传感器透气孔和按键/指示灯位置。
- [ ] 接受“计划阶段”，不把本文件当成已生成 PCB 或可打样结论。

确认后再执行 \`docs/WishEDA_开放式设计_v0.1.md\` 中的 EDA 执行计划；每一步都要有真实读回证据。
`;
}

function defaultOutDir(goal) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
  const ascii = String(goal || '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return path.resolve(process.cwd(), 'designs', `${ascii || 'open'}-${stamp}`);
}

function defaultAssessmentDir(goal) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
  const ascii = String(goal || '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return path.resolve(process.cwd(), 'assessments', `${ascii || 'mobile-goal'}-${stamp}`);
}

export function planOpenDesign({ goal, selected, outDir } = {}) {
  const assessment = assessMobileGoal(goal);
  if (assessment) {
    const absOut = outDir ? path.resolve(process.cwd(), outDir) : defaultAssessmentDir(goal);
    const stale = ['design.json', 'bom.csv'].filter((file) => fs.existsSync(path.join(absOut, file)));
    if (stale.length) {
      return {
        ok: false,
        stage: 'refused',
        error: {
          code: 'OUT_DIR_HAS_STALE_DESIGN',
          message: `目标目录里已有旧设计文件：${stale.join(', ')}；移动类评估不会覆盖或混用旧 BOM。`,
          nextStep: '换一个空目录重新评估，避免把旧 BOM/设计计划误当成这次移动平台的结果。'
        },
        assessment: null,
        outDir: absOut,
        parsed: null,
        design: null
      };
    }
    fs.mkdirSync(absOut, { recursive: true });
    fs.writeFileSync(path.join(absOut, 'assessment.json'), JSON.stringify(assessment, null, 2), 'utf8');
    fs.writeFileSync(path.join(absOut, 'assessment.md'), renderAssessmentMarkdown(assessment), 'utf8');
    return {
      ok: false,
      stage: 'needs-system-design',
      error: {
        code: assessment.verdict.code,
        message: assessment.verdict.summary,
        nextStep: assessment.nextStep
      },
      assessment,
      outDir: absOut,
      parsed: null,
      design: null,
      summary: {
        goal: assessment.goal,
        productClass: assessment.productClass,
        verdict: assessment.verdict,
        missingSubsystems: assessment.missingSubsystems,
        files: ['assessment.json', 'assessment.md']
      }
    };
  }

  const resolved = resolveSelection({ goal, selected });
  if (!resolved.ok) {
    return {
      ok: false,
      stage: 'refused',
      error: resolved.error,
      parsed: resolved.parsed,
      design: null
    };
  }

  const parsed = resolved.parsed;
  const items = selectedItems(resolved.selectedIds);
  const bom = buildBom(items);
  const bomSummary = sumBom(bom);
  const netplan = buildNetplan(items);
  const pins = pinsFor(items);
  const checks = planningChecks({ parsed, items, bom, bomSummary, netplan, pins });
  const planningReady = checks.every((item) => ['pass', 'planned', 'not-applicable'].includes(item.status));
  const generatedAt = new Date().toISOString();
  const absOut = outDir ? path.resolve(process.cwd(), outDir) : defaultOutDir(goal);
  const selectedSensor = items.find((item) => item.alternativeGroup === 'env-sensor');
  const selectedOutputs = items.filter((item) => item.block === 'output');

  const design = {
    schema: 'wisheda.open-design.v1',
    generatedAt,
    stage: 'design-plan',
    goal: parsed.goal,
    domain: OPEN_DOMAIN,
    spec: {
      ...parsed.spec,
      sensor: selectedSensor?.id || parsed.spec.sensor,
      outputs: selectedOutputs.map((item) => item.id),
      outputNames: selectedOutputs.map((item) => item.name),
      mcuName: getCatalogItem('esp32-c3-mini')?.name || 'ESP32-C3-MINI-1',
      sensorName: selectedSensor?.name || getCatalogItem(parsed.spec.sensor)?.name || parsed.spec.sensor
    },
    selectedIds: resolved.selectedIds,
    candidates: candidatesFor(resolved.selectedIds),
    unverifiedCandidates: UNVERIFIED_CANDIDATES,
    groups: groupSummary(),
    bom,
    bomSummary,
    netplan,
    pins,
    checks,
    gates: {
      planning: planningReady ? 'pass' : 'blocked',
      schematic: 'not-run',
      pcb: 'not-run',
      drc: 'not-run',
      manufacturing: 'not-run',
      production: 'no-go',
      reason: planningReady
        ? '设计计划自洽；原理图/PCB/DRC/生产资料尚未执行，不能宣称可打样或可量产。'
        : '规划检查有失败项；先修正选件/约束，不进入 EDA。'
    },
    edaPlan: buildEdaPlan(),
    unsupported: parsed.unsupported,
    warnings: resolved.warnings,
    references: REFERENCES,
    hardBoundary: '本命令只产出设计计划，不写 .eprj3，不生成原理图/PCB，不跑 DRC，不导出生产资料。'
  };

  fs.mkdirSync(absOut, { recursive: true });
  fs.writeFileSync(path.join(absOut, 'design.json'), JSON.stringify(design, null, 2), 'utf8');
  fs.writeFileSync(path.join(absOut, 'design.md'), renderDesignMarkdown(design), 'utf8');
  fs.writeFileSync(path.join(absOut, 'checklist.md'), renderChecklistMarkdown(design), 'utf8');
  const csvHeader = 'refs,name,package,qty,unit_price_cny,extended_cny,reason\n';
  const csv = design.bom.map((line) => [
    line.refs.join('|'),
    line.name,
    line.package,
    line.qty,
    line.unitPrice,
    line.extended,
    String(line.reason || '').replace(/"/g, '""')
  ].map((value) => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
  fs.writeFileSync(path.join(absOut, 'bom.csv'), csvHeader + csv + '\n', 'utf8');

  return {
    ok: true,
    stage: 'design-plan',
    outDir: absOut,
    summary: {
      goal: design.goal,
      selectedIds: design.selectedIds,
      bom: design.bomSummary,
      checks: design.checks.map((item) => ({ id: item.id, status: item.status, title: item.title })),
      planningReady,
      gates: design.gates,
      warningCount: design.warnings.length
    },
    design
  };
}

export { REFERENCES };
