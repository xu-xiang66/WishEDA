import { normalizeMove } from './pro-write.mjs';

export const WRITE_PROPOSAL_SCHEMA = 'wisheda.write-proposal.v1';

const REF_BLACKLIST = new Set([
  'PCB', 'ESP', 'STM', 'USB', 'SMD', 'BOM', 'DRC', 'TYPE', 'GPIO', 'ADC', 'PWM', 'UART', 'I2C', 'SPI'
]);

function cleanText(value, max = 160) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

function readRef(text) {
  const matches = [...String(text || '').matchAll(/\b([A-Za-z]{1,3}\d{1,3})\b/g)];
  for (const match of matches) {
    const ref = String(match[1] || '').toUpperCase();
    const alpha = ref.replace(/\d+$/, '');
    if (!alpha || REF_BLACKLIST.has(alpha)) continue;
    return ref;
  }
  return null;
}

function readExplicit(text, axis) {
  const re = axis === 'x'
    ? /(?:Δx|delta\s*x|dx)\s*[=:：]?\s*([+-]?\d+(?:\.\d+)?)/i
    : /(?:Δy|delta\s*y|dy)\s*[=:：]?\s*([+-]?\d+(?:\.\d+)?)/i;
  const m = String(text || '').match(re);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function readDistanceMm(text) {
  const m = String(text || '').match(/([+-]?\d+(?:\.\d+)?)\s*(mm|毫米|cm|公分)/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  return /cm|公分/i.test(m[2]) ? n * 10 : n;
}

/**
 * 只识别“对真实工程做受控试移”的一句话。
 * 概念层“把屏幕移到正面”没有位号/毫米数，不会命中。
 */
export function detectWriteProbeIntent(input) {
  const s = String(input || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const writeWords = /试移|试挪|挪一下|移动|挪动|偏移|改位置|位置改|碰线|干涉|短路|会不会碰|会不会撞|DRC/i;
  if (!writeWords.test(s)) return null;
  const ref = readRef(s);
  if (!ref) return null;

  const explicitX = readExplicit(s, 'x');
  const explicitY = readExplicit(s, 'y');
  const unitDistance = readDistanceMm(s);
  const distance = unitDistance ?? 1;

  let dxMm = explicitX;
  let dyMm = explicitY;
  const directions = [];
  if (dxMm == null && dyMm == null) {
    if (/往右|向右|右移|朝右/.test(s)) { dxMm = distance; directions.push('右'); }
    else if (/往左|向左|左移|朝左/.test(s)) { dxMm = -distance; directions.push('左'); }
    if (/往上|向上|上移|朝上/.test(s)) { dyMm = distance; directions.push('上'); }
    else if (/往下|向下|下移|朝下/.test(s)) { dyMm = -distance; directions.push('下'); }
    if (dxMm == null && dyMm == null) {
      dxMm = distance;
      directions.push('默认 +X');
    }
  }
  if (dxMm == null) dxMm = 0;
  if (dyMm == null) dyMm = 0;

  return {
    ref,
    dxMm,
    dyMm,
    distanceMm: distance,
    directions,
    explicit: explicitX != null || explicitY != null || unitDistance != null
  };
}

function normPath(value) {
  return String(value || '').replace(/\//g, '\\').trim().toLowerCase();
}

function chooseProject(text, projects, context = null) {
  const list = Array.isArray(projects) ? projects : [];
  if (!list.length) return { project: null, fromContext: false };
  const wantedFile = cleanText(context?.projectFile || context?.projectPath, 500);
  const byContext = wantedFile
    ? list.find((p) => normPath(p?.file) === normPath(wantedFile))
    : null;
  if (byContext) return { project: byContext, fromContext: true };
  const s = String(text || '');
  return {
    project: list.find((p) => p?.name && s.includes(p.name))
      || list.find((p) => /product|产品/i.test(p?.name || ''))
      || list[0],
    fromContext: false
  };
}

function readPcb(text, context = null) {
  const m = String(text || '').match(/\bPCB\s*(\d+)\b/i);
  if (m) return { pcb: `PCB${m[1]}`, fromContext: false };
  const fromContext = cleanText(context?.pcb, 20).toUpperCase();
  if (/^PCB\d+$/.test(fromContext)) return { pcb: fromContext, fromContext: true };
  return { pcb: null, fromContext: false };
}

function compactProjects(projects) {
  return (Array.isArray(projects) ? projects : [])
    .filter((p) => !/^WishEDA (Agent Write|Write Test)/i.test(String(p?.name || '')))
    .slice(0, 12)
    .map((p) => ({
      name: cleanText(p?.name, 80),
      file: cleanText(p?.file, 500),
      dir: cleanText(p?.dir, 500)
    })).filter((p) => p.name && p.file);
}

/**
 * 把“试移”这句话变成一张待确认的提案，不执行写入。
 * 确认动作由 UI 调 /api/tools/write-probe，并显式传 confirm=true。
 */
export function buildWriteProbeResponse({ text, state = null, professional = null, setup = null, context = null } = {}) {
  const intent = detectWriteProbeIntent(text);
  if (!intent) return null;
  const projects = compactProjects(professional?.projects);
  const chosen = chooseProject(text, projects, context);
  const project = chosen.project;
  const pcbChoice = readPcb(text, context);
  const pcb = pcbChoice.pcb;
  const available = Boolean(professional?.available);

  let move = null;
  let error = null;
  try {
    move = normalizeMove(intent);
  } catch (e) {
    error = e?.message || String(e);
  }

  const params = move
    ? { ref: move.designator, dxMm: move.dxMm, dyMm: move.dyMm, pcb }
    : { ref: intent.ref, dxMm: intent.dxMm, dyMm: intent.dyMm, pcb };
  const target = `${params.ref} Δx ${params.dxMm}mm / Δy ${params.dyMm}mm${pcb ? `（${pcb}）` : ''}`;
  const reason = available
    ? `我理解为受控试移：${target}。还没动手；确认后我只复制工程副本、移动、跑 DRC、再回滚，源工程不动。`
    : `我理解为受控试移：${target}。但当前没连上嘉立创EDA专业版；先打开专业版并检测连接，再确认。`;
  const reply = error
    ? `这个试移参数我不能执行：${error}。请在卡片里改小一点，单轴最多 5mm。`
    : reason;

  const prevParts = Array.isArray(state?.components) ? state.components : [];
  const proposal = {
    schema: WRITE_PROPOSAL_SCHEMA,
    required: true,
    tool: 'write-probe',
    available,
    reason,
    error,
    project,
    projects,
    params,
    contextUsed: {
      project: chosen.fromContext,
      pcb: pcbChoice.fromContext
    },
    intent: {
      ref: intent.ref,
      distanceMm: intent.distanceMm,
      directions: intent.directions,
      explicit: intent.explicit
    }
  };
  const spec = {
    schema: 'wisheda.agent-scene.v1',
    reply,
    heard: cleanText(text),
    goal: cleanText(state?.goal || text, 160),
    title: cleanText(state?.title || '受控试移提案', 60),
    product: 'device',
    envelope: state?.envelope || { w: 100, d: 70, h: 40 },
    components: prevParts,
    pcb: null,
    questions: [],
    changes: [
      `+ 受控试移提案：${target}`,
      '~ 等待你确认，暂不写入'
    ],
    writeProposal: proposal,
    professional,
    handoff: null,
    llm: {
      used: false,
      model: setup?.model || '',
      provider: setup?.provider || '',
      ms: 0,
      usage: null
    }
  };
  return {
    ok: true,
    llmUsed: false,
    reply,
    spec,
    professional,
    handoff: null,
    writeProposal: proposal,
    usage: null,
    ms: 0
  };
}
