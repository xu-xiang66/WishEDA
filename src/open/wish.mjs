// 许愿式会话（v0.6）：把一次性的 open 变成可续跑的目标会话。
// 目标 -> 分类/置信度 -> 建议问题与默认值 -> 决策记录 -> 设计计划/系统评估/发现报告。
// 关键原则：会话可以推进，但产物边界不能推进；没有验证证据就不生成 BOM/PCB。

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { classifyGoal } from './classify.mjs';
import { planOpenDesign } from './planner.mjs';
import { renderAssessmentMarkdown } from './assess.mjs';
import { OPEN_DOMAIN, UNVERIFIED_CANDIDATES } from './library.mjs';

export const WISH_VERSION = '0.15.0';
const SCHEMA = 'wisheda.wish.v1';
const DISCOVERY_SCHEMA = 'wisheda.wish-discovery.v1';

const WISH_REFERENCES = [
  {
    title: 'pcbGPT: Automatic PCB Schematic Synthesis from Natural Language Requirements',
    url: 'https://arxiv.org/html/2606.01188'
  },
  {
    title: 'PCBSchemaGen: Constraint-Guided Schematic Design via LLM for PCB',
    url: 'https://arxiv.org/pdf/2602.00510v1'
  },
  {
    title: 'IoTGen: Towards LLM-Driven IoT Hardware PCB Generation',
    url: 'https://dl.acm.org/doi/pdf/10.1145/3745756.3809239'
  },
  {
    title: 'ChatEDA: A Large Language Model Powered Autonomous Agent for EDA',
    url: 'https://arxiv.org/abs/2308.10204'
  }
];

function option(id, label, description = '') {
  return { id, label, description };
}

function question(id, prompt, options, { defaultId, why, blocking = false } = {}) {
  const fallback = options.find((item) => item.id === defaultId) || options[0];
  return {
    id,
    prompt,
    options,
    defaultId: fallback?.id || null,
    blocking,
    why: why || '',
    recommendation: fallback?.label || ''
  };
}

function lowVoltageQuestions(goal) {
  const text = String(goal || '');
  const auto = {};
  const questions = [
    question('W-01', '这块板怎么供电？', [
      option('usb-c', 'USB-C 5V（推荐）', '已验证的 USB-C 受电、CC 下拉和 AMS1117-3.3 主轨。'),
      option('ext-5v', '外部 5V 电源', '仍走已验证的 5V 受电与 3.3V LDO；不接市电。'),
      option('battery', '锂电池/充电（未验证）', '当前没有充电 IC、保护、热测试块；会被门禁拒绝。')
    ], {
      defaultId: 'usb-c',
      blocking: true,
      why: '电源决定板级拓扑和安全边界；电池不是“接两根线”就能给新手用。'
    }),
    question('W-02', '第一版用哪颗环境传感器？', [
      option('sht30', 'SHT30 温湿度（推荐）', '已验证的 I2C 温湿度块，默认选件。'),
      option('aht20', 'AHT20 降本替代', '同组替代，BOM 更低；仍需自己复核精度和长期漂移。'),
      option('bmp280', 'BMP280 气压/海拔', '适合气压/海拔场景；不是温湿度替代。')
    ], {
      defaultId: 'sht30',
      why: '传感器决定 I2C 地址、开孔和量程；先选一颗，不要同组堆两颗。'
    }),
    question('W-03', '要不要 3D 打印外壳？', [
      option('no', '先不做外壳', '先跑通板级功能；外壳后面再加。'),
      option('yes', '需要 3D 打印外壳', '会生成外壳/装配检查计划，但板壳干涉仍未执行。')
    ], {
      defaultId: 'no',
      why: '外壳会影响 USB-C 开口、传感器透气孔、按键和板框；不是画完板再随便套一个盒子。'
    }),
    question('W-04', 'BOM 预算上限大概多少？', [
      option('none', '暂不设预算', '先看默认选件的估算，再决定是否降本。'),
      option('50', '¥50 以内', '适合单件打样；不含外壳和运费。'),
      option('100', '¥100 以内', '留出替代件和返工余量。'),
      option('200', '¥200 以内', '可覆盖更多替代件，但仍不是量产价。')
    ], {
      defaultId: 'none',
      why: '预算是选件约束，不是“越便宜越好”；低于 BOM 成本时规划检查会直接 fail。'
    }),
    question('W-05', '这次做多少件？', [
      option('1', '1 件（打样）', '手工焊接/验证优先。'),
      option('10', '10 件（小批）', '需要考虑位号、BOM 合并和测试夹具。'),
      option('100', '100 件（试产）', '需要拼板、钢网、测试和来料复核；当前计划不覆盖。')
    ], {
      defaultId: '1',
      why: '数量决定打样还是试产；当前版本只做到设计计划，不覆盖产线。'
    })
  ];

  if (/usb-?c/i.test(text)) auto['W-01'] = 'usb-c';
  else if (/外部\s*5v|5v\s*电源/i.test(text)) auto['W-01'] = 'ext-5v';
  else if (/电池|锂电|充电/i.test(text)) auto['W-01'] = 'battery';

  if (/aht20|降本|便宜/i.test(text)) auto['W-02'] = 'aht20';
  else if (/bmp280|气压|海拔/i.test(text)) auto['W-02'] = 'bmp280';
  else if (/温湿度|温度|湿度|环境/i.test(text)) auto['W-02'] = 'sht30';

  if (/外壳|3d|打印|盒子|结构/i.test(text)) auto['W-03'] = 'yes';

  const budget = text.match(/(?:预算|成本|不超过|控制在)\s*(\d+(?:\.\d+)?)\s*元?/);
  if (budget) {
    const value = Number(budget[1]);
    const exact = ['50', '100', '200'].find((item) => Number(item) === value);
    if (exact) auto['W-04'] = exact;
  }

  const qty = text.match(/(\d+)\s*(?:件|台|套)/);
  if (qty && ['1', '10', '100'].includes(qty[1])) auto['W-05'] = qty[1];

  return { questions, auto };
}

function mobileQuestions(goal) {
  const text = String(goal || '');
  const auto = {};
  const questions = [
    question('C-01', '载重和速度要到多少？', [
      option('20kg', '20 kg 以内 / 步行速度', '轻载、室内优先；轮组和制动裕量更保守。'),
      option('50kg', '50 kg 左右 / 步行速度', '需要更强驱动、制动和车架转接。'),
      option('100kg', '100 kg 以上 / 需要更强驱动与制动', '已接近载人/重载边界，必须做完整台架。')
    ], {
      defaultId: '20kg',
      blocking: true,
      why: '载重和速度决定电机、轮径、制动和电池，不是先选板子。'
    }),
    question('C-02', '主要场景是室内、园区还是机场/车站？', [
      option('indoor', '室内平整地面', '先排除台阶、坡道和雨水；悬空障碍仍需测。'),
      option('campus', '园区/人行道', '有坡道、门槛、碎石和日晒雨淋。'),
      option('airport', '机场/车站/电梯/人群', '人机共融、无线干扰和认证边界最复杂。')
    ], {
      defaultId: 'indoor',
      blocking: true,
      why: '场景决定悬空障碍、台阶、地面材质、无线干扰和认证边界。'
    }),
    question('C-03', '遥控钥匙要“松手即停”还是“档位保持”？', [
      option('deadman', '失能开关（松手即停）', '新手默认；松手/断联必须进入制动。'),
      option('hold', '档位保持 + 物理急停', '必须保留独立物理急停和失联停车。'),
      option('both', '两者都要，可切换', '需要明确切换条件和默认安全态。')
    ], {
      defaultId: 'deadman',
      blocking: true,
      why: '这是安全策略，不是交互偏好；新手默认应选松手即停。'
    }),
    question('C-04', '电池选 24V 还是 36V？', [
      option('24v', '24V LiFePO4（更保守）', '同功率电流更大，线束和接触器要复核。'),
      option('36v', '36V LiFePO4（同功率电流更小）', '电压更高，BMS/驱动器/安规要匹配。'),
      option('defer', '先不选，等驱动/电机定型', '推荐；不要在电机未定时先买电池。')
    ], {
      defaultId: 'defer',
      blocking: false,
      why: '电压影响电机、驱动器、BMS 和线束；不要在电机未定时先买电池。'
    }),
    question('C-05', '预算上限是多少？', [
      option('defer', '先做台架，预算后定', '台架阶段先验证驱动/制动，不先买整机件。'),
      option('5000', '5000 元以内', '3D 深度/多高度避障和双通道安全件会显著影响成本。'),
      option('10000', '10000 元以上', '可覆盖更完整的冗余和场景测试。')
    ], {
      defaultId: 'defer',
      blocking: false,
      why: '预算决定传感器和安全件的取舍，但不能先于安全门。'
    }),
    question('C-06', '是否接受“先台架、后画板”？', [
      option('yes', '接受：先做 P1 台架，暂不画板', '没有驱动/制动/急停数据，画板只是把风险固化。'),
      option('no', '不接受：我现在就要 PCB', '本工具会拒绝；这会把未验证的移动平台伪装成可制造包。')
    ], {
      defaultId: 'yes',
      blocking: true,
      why: '这是本版本的核心安全门：移动平台的 PCB 必须晚于台架和场景验证。'
    })
  ];

  const load = text.match(/(\d+)\s*(?:kg|公斤)/i);
  if (load) {
    const kg = Number(load[1]);
    auto['C-01'] = kg <= 20 ? '20kg' : kg <= 50 ? '50kg' : '100kg';
  }
  if (/机场|车站|电梯|人群/.test(text)) auto['C-02'] = 'airport';
  else if (/园区|人行道|户外|马路/.test(text)) auto['C-02'] = 'campus';
  else if (/室内|家里|办公室|商场/.test(text)) auto['C-02'] = 'indoor';
  if (/松手即停|失能开关/.test(text)) auto['C-03'] = 'deadman';
  else if (/档位保持/.test(text)) auto['C-03'] = 'hold';
  else if (/两者都要|可切换/.test(text)) auto['C-03'] = 'both';
  if (/24v/i.test(text)) auto['C-04'] = '24v';
  else if (/36v/i.test(text)) auto['C-04'] = '36v';
  if (/5000|五千/.test(text)) auto['C-05'] = '5000';
  else if (/10000|一万/.test(text)) auto['C-05'] = '10000';

  return { questions, auto };
}

function discoveryQuestions() {
  return {
    questions: [
      question('G-01', '这个产品主要属于哪一类？', [
        option('sensing', '传感器/数据采集', '温度、湿度、气压、光照、电流等。'),
        option('control', '执行/控制', '开关、继电器、电机、阀门等。'),
        option('motion', '运动/机器人', '轮组、底盘、机械臂、云台等。'),
        option('audio', '音频/声学', '麦克风、喇叭、语音交互。'),
        option('vision', '视觉/显示', '摄像头、屏幕、激光/深度感知。'),
        option('other', '其他/说不清', '先用一句话描述输入、输出和动作。')
      ], {
        defaultId: 'other',
        blocking: true,
        why: '不同类别的验证块和安全边界完全不同；先分类，避免把电机目标误判成温湿度计。'
      }),
      question('G-02', '它怎么供电？', [
        option('usb-c', 'USB-C 5V', '当前唯一完整验证的低压受电域。'),
        option('ext-dc', '外部直流（12V/24V 等）', '需要额外的降压、浪涌和反接保护块。'),
        option('battery', '电池/充电', '需要 BMS、充电、保护和热测试块；当前未验证。'),
        option('mains', '市电/高压', '本工具不生成高压板；必须由具备资质的人做安规设计。')
      ], {
        defaultId: 'usb-c',
        blocking: true,
        why: '供电是安全边界；市电/高压和电池不能按低压板处理。'
      }),
      question('G-03', '它怎么连接/通信？', [
        option('wifi', 'WiFi/BLE 无线', 'ESP32-C3 可承担，但射频布局和天线净空仍需验证。'),
        option('wired', '有线（USB/串口/网口）', '连接器、ESD 和线缆固定要单独验证。'),
        option('offline', '离线，不联网', '最简单；仍需按键/指示灯/调试口。')
      ], {
        defaultId: 'offline',
        blocking: false,
        why: '通信方式决定主控、射频、连接器和认证边界。'
      }),
      question('G-04', '外壳/结构要做到什么程度？', [
        option('none', '先不做外壳', '先验证板级功能。'),
        option('3d', '3D 打印外壳', '需要板框、开口、按键/传感器位置和装配检查。'),
        option('sheet', '钣金/型材', '需要折弯、公差和绝缘/接地设计。'),
        option('injection', '注塑/量产外壳', '需要模具、拔模、卡扣和 DFM；当前不覆盖。')
      ], {
        defaultId: 'none',
        blocking: false,
        why: '结构决定接口位置和装配顺序，不是最后套壳。'
      }),
      question('G-05', '大概做多少件？', [
        option('1', '1 件（验证）', '手工焊接/飞线可接受。'),
        option('10', '10 件（小批）', '需要 BOM 合并、测试夹具和一致性。'),
        option('100', '100 件以上（试产）', '需要拼板、钢网、测试和来料/工艺复核。')
      ], {
        defaultId: '1',
        blocking: false,
        why: '数量决定验证深度和制造边界；当前只做前期发现。'
      })
    ],
    auto: {}
  };
}

function buildQuestions(classification, goal) {
  if (classification.id === 'low-voltage-mcu-sensor') return lowVoltageQuestions(goal);
  if (classification.id === 'mobile-follow-cart') return mobileQuestions(goal);
  return discoveryQuestions();
}

function initialAnswers(questions, auto, now) {
  const answers = {};
  const decisions = [];
  for (const q of questions) {
    const optionId = auto[q.id] || q.defaultId;
    const chosen = q.options.find((item) => item.id === optionId);
    if (!chosen) continue;
    const source = auto[q.id] ? 'goal' : 'default';
    answers[q.id] = {
      optionId: chosen.id,
      label: chosen.label,
      source,
      at: now
    };
    decisions.push({
      at: now,
      questionId: q.id,
      value: chosen.id,
      label: chosen.label,
      source
    });
  }
  return { answers, decisions };
}

function countDefaults(session) {
  return Object.values(session.answers).filter((item) => item.source === 'default' || item.source === 'accepted-default').length;
}

function buildBrief(session) {
  const defaults = session.decisions.filter((item) => item.source === 'default' || item.source === 'accepted-default');
  return {
    goal: session.goal,
    classLabel: session.classification.label,
    confidence: session.classification.confidence,
    evidence: session.classification.evidence,
    unknowns: session.classification.unknowns,
    assumptions: defaults.map((item) => `${item.questionId}: ${item.label}`),
    userDecisions: session.decisions.filter((item) => item.source === 'user').map((item) => `${item.questionId}: ${item.label}`)
  };
}

function gatesFor(session) {
  const confidencePass = session.classification.confidence >= 0.5;
  const design = session.stage === 'design-plan';
  const assessment = session.stage === 'system-gap-assessment';
  const discovery = session.stage === 'discovery';
  const blocked = session.stage === 'blocked';
  const stale = session.planStale === true;

  return [
    {
      id: 'G0',
      name: '目标与场景',
      status: confidencePass ? 'pass' : 'needs-answer',
      detail: confidencePass
        ? `分类为「${session.classification.label}」，置信度 ${session.classification.confidence}。`
        : `分类不确定（置信度 ${session.classification.confidence}），先补功能/供电/输入输出。`
    },
    {
      id: 'G1',
      name: '架构与选件',
      status: design ? 'pass' : assessment ? 'assessment-only' : discovery ? 'needs-discovery' : blocked ? 'blocked' : 'not-started',
      detail: design
        ? '已有已验证块选件与 BOM 草案；不是实时库存价。'
        : assessment
          ? '已有系统级参考架构，但不是 BOM。'
          : discovery
            ? '还在发现阶段，不能选件。'
            : blocked
              ? (session.error?.message || '被门禁拒绝。')
              : '还没进入选件。'
    },
    {
      id: 'G2',
      name: '设计计划',
      status: design ? (stale ? 'stale' : session.planSummary?.planningReady ? 'pass' : 'blocked') : 'not-run',
      detail: design
        ? stale
          ? '答案已变更，旧计划已过期；重跑 --plan。'
          : session.planSummary?.planningReady
            ? '规划检查通过；原理图/PCB 仍未执行。'
            : '规划检查有失败项。'
        : '没有设计计划。'
    },
    {
      id: 'G3',
      name: '原理图/PCB',
      status: 'not-run',
      detail: '没有真实 EDA 会话，不得标记为已生成。'
    },
    {
      id: 'G4',
      name: 'DRC/生产资料',
      status: 'not-run',
      detail: '没有本次 DRC、Gerber、BOM 交付包或坐标文件。'
    },
    {
      id: 'G5',
      name: '台架/实物验证',
      status: 'not-run',
      detail: '没有台架、负载、干扰或场景测试数据。'
    }
  ];
}

function checksFor(session) {
  const gates = gatesFor(session);
  const hasBom = !!session.artifacts?.bom;
  const designReady = session.stage === 'design-plan' && !!session.artifacts?.design && hasBom;
  const assessmentReady = session.stage === 'system-gap-assessment' && !!session.artifacts?.assessment && !hasBom;
  const discoveryReady = session.stage === 'discovery' && !!session.artifacts?.discovery && !hasBom;
  const boundaryPass = designReady || assessmentReady || discoveryReady
    || ['wish-clarify', 'blocked'].includes(session.stage);

  return [
    {
      id: 'WISH-01',
      title: '目标分类可解释',
      status: session.classification.confidence >= 0.5 ? 'pass' : 'needs-answer',
      detail: `置信度 ${session.classification.confidence}；依据：${session.classification.evidence.join('、') || '无'}；不确定：${session.classification.unknowns.join('、') || '无'}。`
    },
    {
      id: 'WISH-02',
      title: '关键假设可见',
      status: countDefaults(session) ? 'assumption' : 'pass',
      detail: countDefaults(session)
        ? `${countDefaults(session)} 个问题仍采用建议默认值；已写入决策记录，可在 --answer 覆盖。`
        : '所有问题都有用户显式回答或目标中已给出的约束。'
    },
    {
      id: 'WISH-03',
      title: '产物边界',
      status: boundaryPass ? 'pass' : 'fail',
      detail: designReady
        ? '设计计划有 design.json 与 bom.csv。'
        : assessmentReady
          ? '系统评估有 assessment 两文件，没有 BOM。'
          : discoveryReady
            ? '发现报告有 discovery 两文件，没有 BOM。'
            : '当前阶段没有越界产物。'
    },
    {
      id: 'WISH-04',
      title: '决策可追溯',
      status: session.decisions.length ? 'pass' : 'fail',
      detail: `${session.decisions.length} 条决策；每条记录来源（目标/默认/用户）和时间。`
    },
    {
      id: 'WISH-05',
      title: 'EDA 诚实门',
      status: gates.find((item) => item.id === 'G3')?.status === 'not-run'
        && gates.find((item) => item.id === 'G4')?.status === 'not-run' ? 'pass' : 'fail',
      detail: 'G3/G4 均为 not-run；会话不会因为“聊完了”就宣称有原理图、PCB 或 Gerber。'
    }
  ];
}

function nextActionFor(session) {
  if (session.planStale) {
    return '答案已变更，旧计划已过期；运行 wisheda wish --session <本目录> --plan 重新生成，再复核门禁。';
  }
  if (session.stage === 'design-plan') {
    return '人工审阅 plan/design.md 与 plan/checklist.md；需要真实 EDA 时再执行 plan 里的 9 步，当前仍未生成原理图/PCB。';
  }
  if (session.stage === 'system-gap-assessment') {
    return '先回答 C-01～C-06，再做 P0 安全门和 P1 台架；不要先买电池或画板。';
  }
  if (session.stage === 'discovery') {
    return '先回答 G-01～G-05，把功能/供电/通信/结构/数量说清；当前只做发现，不选件、不画板。';
  }
  if (session.stage === 'blocked') {
    return session.error?.nextStep || '先修正被拒绝的约束，再重跑会话。';
  }
  if (session.classification.id === 'low-voltage-mcu-sensor') {
    return '先复核 W-01～W-05 的建议默认值，再运行 wisheda wish --session <本目录> --plan。';
  }
  if (session.classification.id === 'mobile-follow-cart') {
    return '先回答 C-01～C-06，尤其是载重/场景/遥控安全策略；本版本不会给移动平台生成 BOM。';
  }
  return '先回答 G-01～G-05；如果产品能落到低压 MCU 传感器域，再补充传感器/接口信息，改用 open 或新建会话。';
}

function refreshSession(session) {
  session.brief = buildBrief(session);
  session.gates = gatesFor(session);
  session.checks = checksFor(session);
  session.nextAction = nextActionFor(session);
  return session;
}

function sessionId(goal, now) {
  const hash = crypto.createHash('sha256').update(`${goal}\n${now}`).digest('hex').slice(0, 8);
  return `wish-${now.replace(/[-:.TZ]/g, '').slice(0, 14)}-${hash}`;
}

function createSession(goal, now) {
  const classification = classifyGoal(goal);
  const { questions, auto } = buildQuestions(classification, goal);
  const { answers, decisions } = initialAnswers(questions, auto, now);
  const session = {
    schema: SCHEMA,
    version: WISH_VERSION,
    id: sessionId(goal, now),
    createdAt: now,
    updatedAt: now,
    goal,
    stage: 'wish-clarify',
    planStale: false,
    classification,
    questions,
    answers,
    decisions,
    brief: {},
    gates: [],
    checks: [],
    artifacts: {},
    planSummary: null,
    assessmentSummary: null,
    discoverySummary: null,
    error: null,
    nextAction: '',
    hardBoundary: '会话可以继续，但没有验证证据就不生成 BOM/原理图/PCB/DRC/Gerber；移动平台和未知域只做评估/发现。',
    references: WISH_REFERENCES
  };
  return refreshSession(session);
}

function defaultWishDir(goal) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
  const ascii = String(goal || '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24);
  return path.resolve(process.cwd(), 'wish-sessions', `${ascii || 'wish'}-${stamp}`);
}

function sessionMarkdown(session) {
  const cell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const qRows = session.questions.map((q) => {
    const answer = session.answers[q.id];
    const chosen = q.options.find((item) => item.id === answer?.optionId);
    return `| ${q.id} | ${cell(q.prompt)} | ${cell(chosen?.label || '未定')} | ${cell(answer?.source || '-')} | ${cell(q.why)} |`;
  }).join('\n');
  const decisionRows = session.decisions.slice(-16).map((item) => (
    `| ${cell(item.at)} | ${cell(item.questionId)} | ${cell(item.label)} | ${cell(item.source)} |`
  )).join('\n');
  const gateRows = session.gates.map((item) => `| ${item.id} | ${cell(item.name)} | ${cell(item.status)} | ${cell(item.detail)} |`).join('\n');
  const checkRows = session.checks.map((item) => `| ${item.id} | ${cell(item.title)} | ${cell(item.status)} | ${cell(item.detail)} |`).join('\n');
  const artifactRows = Object.entries(session.artifacts).length
    ? Object.entries(session.artifacts).map(([key, value]) => `| ${cell(key)} | \`${cell(value)}\` |`).join('\n')
    : '| - | 还没有生成产物 |';
  const superseded = session.supersededArtifacts
    ? `\n> 旧产物已标记过期，不要使用：${Object.values(session.supersededArtifacts).map((value) => `\`${cell(value)}\``).join('、')}\n`
    : '';
  const refs = session.references.map((ref) => `- [${ref.title}](${ref.url})`).join('\n');
  const errorBlock = session.error
    ? `\n## 门禁拒绝\n\n- 代码：\`${session.error.code}\`\n- 说明：${session.error.message}\n- 下一步：${session.error.nextStep}\n`
    : '';

  return `# WishEDA 许愿会话：${session.goal}

> 会话：\`${session.id}\`｜版本：${session.version}｜阶段：**${session.stage}**｜产品类：**${session.classification.label}**（置信度 ${session.classification.confidence}）
> 更新时间：${session.updatedAt}

## 1. 我听到的目标

${session.goal}

## 2. 分类依据与不确定项

- 依据：${session.classification.evidence.join('、') || '目标信息不足'}
- 不确定：${session.classification.unknowns.join('、') || '无'}
- 结论：${session.classification.confidence >= 0.5 ? '可以进入该域的前期规划' : '还不能进入选件；先补信息'}

## 3. 需要你拍板的事（已给建议默认值）

| 编号 | 问题 | 当前建议 | 来源 | 为什么重要 |
|---|---|---|---|---|
${qRows}

> 来源为 \`default\` 的行是 Agent 建议，不是你已经确认；用 \`--answer <问题编号>=<候选 id>\` 覆盖后会变成 \`user\`。

## 4. 决策记录

| 时间 | 问题 | 选择 | 来源 |
|---|---|---|---|
${decisionRows}

## 5. 当前门禁

| 门 | 名称 | 状态 | 说明 |
|---|---|---|---|
${gateRows}

## 6. 会话检查

| 编号 | 检查 | 状态 | 说明 |
|---|---|---|---|
${checkRows}

## 7. 产物

| 类型 | 路径 |
|---|---|
${artifactRows}
${superseded}
${errorBlock}
## 8. 下一步

${session.nextAction}

## 9. 边界

${session.hardBoundary}

## 10. 参考

${refs}
`;
}

function writeSession(outDir, session) {
  session.updatedAt = new Date().toISOString();
  refreshSession(session);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'wish.json'), JSON.stringify(session, null, 2), 'utf8');
  fs.writeFileSync(path.join(outDir, 'wish.md'), sessionMarkdown(session), 'utf8');
}

function errorResult(code, message, nextStep, extra = {}) {
  return {
    ok: false,
    stage: 'error',
    error: { code, message, nextStep },
    ...extra
  };
}

export function startWish({ goal, outDir } = {}) {
  const text = String(goal || '').trim();
  if (!text) {
    return errorResult('NO_GOAL', '缺少目标。', '用法：wisheda wish "<目标>" [--out wish-sessions/xxx]');
  }
  const absOut = outDir ? path.resolve(process.cwd(), outDir) : defaultWishDir(text);
  if (fs.existsSync(path.join(absOut, 'wish.json'))) {
    return errorResult(
      'SESSION_EXISTS',
      `目录里已有许愿会话：${absOut}`,
      '换一个空目录，或使用 wisheda wish --session <目录> 继续原会话。',
      { outDir: absOut }
    );
  }
  const stale = ['design.json', 'bom.csv'].filter((file) => fs.existsSync(path.join(absOut, file)));
  if (stale.length) {
    return errorResult(
      'OUT_DIR_HAS_STALE_DESIGN',
      `目录里已有旧设计文件：${stale.join(', ')}。`,
      '换一个空目录，避免把旧 BOM 当成本次许愿结果。',
      { outDir: absOut }
    );
  }

  const now = new Date().toISOString();
  const session = createSession(text, now);
  writeSession(absOut, session);
  return {
    ok: true,
    stage: session.stage,
    outDir: absOut,
    session,
    summary: {
      id: session.id,
      goal: session.goal,
      classification: session.classification,
      stage: session.stage,
      nextAction: session.nextAction,
      files: ['wish.json', 'wish.md']
    }
  };
}

export function loadWishSession({ sessionDir } = {}) {
  if (!sessionDir) return errorResult('NO_SESSION', '缺少会话目录。', '用法：wisheda wish --session <目录>');
  const abs = path.resolve(process.cwd(), sessionDir);
  const file = path.join(abs, 'wish.json');
  if (!fs.existsSync(file)) {
    return errorResult('SESSION_NOT_FOUND', `找不到 ${file}。`, '先用 wisheda wish "<目标>" 新建会话。', { outDir: abs });
  }
  let session;
  try {
    session = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return errorResult('SESSION_CORRUPT', `wish.json 解析失败：${e?.message || e}`, '检查文件是否被手工改坏。', { outDir: abs });
  }
  if (session.schema !== SCHEMA) {
    return errorResult('SESSION_SCHEMA', `不支持的会话 schema：${session.schema}`, '用当前版本新建会话。', { outDir: abs });
  }
  refreshSession(session);
  return { ok: true, stage: session.stage, session, outDir: abs };
}

function resolveOption(question, value) {
  const raw = String(value || '').trim();
  return question.options.find((item) => item.id === raw || item.label === raw) || null;
}

export function answerWish({ sessionDir, answers = {}, acceptDefaults = false } = {}) {
  const loaded = loadWishSession({ sessionDir });
  if (!loaded.ok) return loaded;
  const session = loaded.session;
  const now = new Date().toISOString();
  const changes = [];

  for (const [questionId, raw] of Object.entries(answers || {})) {
    const q = session.questions.find((item) => item.id === questionId);
    if (!q) {
      return errorResult(
        'UNKNOWN_QUESTION',
        `会话里没有 ${questionId}。`,
        `可回答：${session.questions.map((item) => item.id).join('、')}`,
        { outDir: loaded.outDir, session }
      );
    }
    const chosen = resolveOption(q, raw);
    if (!chosen) {
      return errorResult(
        'INVALID_ANSWER',
        `${questionId} 不接受“${raw}”。`,
        `可选：${q.options.map((item) => `${item.id}(${item.label})`).join('、')}`,
        { outDir: loaded.outDir, session }
      );
    }
    session.answers[q.id] = {
      optionId: chosen.id,
      label: chosen.label,
      source: 'user',
      at: now
    };
    session.decisions.push({
      at: now,
      questionId: q.id,
      value: chosen.id,
      label: chosen.label,
      source: 'user'
    });
    changes.push({ questionId: q.id, value: chosen.id, label: chosen.label });
  }

  let accepted = 0;
  if (acceptDefaults) {
    for (const q of session.questions) {
      const current = session.answers[q.id];
      if (current && current.source === 'default') {
        current.source = 'accepted-default';
        current.at = now;
        session.decisions.push({
          at: now,
          questionId: q.id,
          value: current.optionId,
          label: current.label,
          source: 'accepted-default'
        });
        accepted += 1;
      }
    }
  }

  if (!changes.length && !accepted) {
    return {
      ok: true,
      changed: false,
      stage: session.stage,
      outDir: loaded.outDir,
      session,
      message: '没有改动；当前建议值保持不变。'
    };
  }

  if (Object.keys(session.artifacts || {}).length) session.planStale = true;
  writeSession(loaded.outDir, session);
  return {
    ok: true,
    changed: true,
    stage: session.stage,
    outDir: loaded.outDir,
    session,
    changes,
    acceptedDefaults: accepted
  };
}

function blockedWish(loaded, code, message, nextStep) {
  const { session, outDir } = loaded;
  const hadArtifacts = Object.keys(session.artifacts || {}).length > 0;
  if (hadArtifacts) session.supersededArtifacts = session.artifacts;
  session.stage = 'blocked';
  session.planStale = hadArtifacts;
  session.error = { code, message, nextStep };
  session.artifacts = {};
  session.planSummary = null;
  session.assessmentSummary = null;
  session.discoverySummary = null;
  writeSession(outDir, session);
  return { ok: false, stage: 'blocked', outDir, session, error: session.error };
}

function findStale(planDir, names) {
  return names.filter((file) => fs.existsSync(path.join(planDir, file)));
}

function enrichLowVoltageGoal(session) {
  const answer = (id) => session.answers[id]?.optionId || '';
  const additions = [];
  if (answer('W-01') === 'usb-c') additions.push('USB-C 5V 供电');
  if (answer('W-01') === 'ext-5v') additions.push('外部 5V 供电');
  if (answer('W-02') === 'sht30') additions.push('SHT30 温湿度传感器');
  if (answer('W-02') === 'aht20') additions.push('AHT20 温湿度传感器');
  if (answer('W-02') === 'bmp280') additions.push('BMP280 气压海拔传感器');
  if (answer('W-03') === 'yes') additions.push('3D 打印外壳');
  if (answer('W-04') && answer('W-04') !== 'none') additions.push(`预算 ${answer('W-04')} 元`);
  if (answer('W-05') && answer('W-05') !== '1') additions.push(`${answer('W-05')} 件`);
  return additions.length ? `${session.goal}，${additions.join('，')}` : session.goal;
}

function discover(session) {
  return {
    schema: DISCOVERY_SCHEMA,
    generatedAt: new Date().toISOString(),
    goal: session.goal,
    classification: session.classification,
    questions: session.questions,
    answers: session.answers,
    capabilityMatrix: {
      verified: OPEN_DOMAIN.verifiedBlocks,
      unverified: UNVERIFIED_CANDIDATES.map((item) => ({ id: item.id, name: item.name, reason: item.reason }))
    },
    nextStep: session.nextAction,
    hardBoundary: '发现阶段不是 BOM、不是原理图、不是 PCB；不选件、不跑 DRC、不导出 Gerber。',
    references: session.references
  };
}

function discoveryMarkdown(discovery) {
  const cell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const qRows = discovery.questions.map((q) => {
    const a = discovery.answers[q.id];
    return `| ${q.id} | ${cell(q.prompt)} | ${cell(a?.label || '未定')} | ${cell(a?.source || '-')} |`;
  }).join('\n');
  const verified = discovery.capabilityMatrix.verified.map((item) => `- ${item}`).join('\n');
  const unverified = discovery.capabilityMatrix.unverified.map((item) => `- **${item.name}**：${item.reason}`).join('\n');
  const refs = discovery.references.map((item) => `- [${item.title}](${item.url})`).join('\n');
  return `# WishEDA 发现报告：${discovery.goal}

> 结论：**当前不在已验证块库内，不能选件/出 BOM/画板。**
> 产品类：${discovery.classification.label}（置信度 ${discovery.classification.confidence}）

## 1. 我听到的目标

${discovery.goal}

## 2. 先确认这 5 件事

| 编号 | 问题 | 当前建议 | 来源 |
|---|---|---|---|
${qRows}

## 3. 已验证能力

${verified}

## 4. 未验证/不能直接选的能力

${unverified}

## 5. 为什么不选件

${discovery.hardBoundary}

## 6. 下一步

${discovery.nextStep}

## 7. 参考

${refs}
`;
}

export function planWish({ sessionDir } = {}) {
  const loaded = loadWishSession({ sessionDir });
  if (!loaded.ok) return loaded;
  const session = loaded.session;
  const planDir = path.join(loaded.outDir, 'plan');

  if (session.classification.id === 'low-voltage-mcu-sensor') {
    if (session.answers['W-01']?.optionId === 'battery') {
      return blockedWish(
        loaded,
        'UNVERIFIED_POWER',
        '锂电池/充电不在当前已验证块库中。',
        '改用 USB-C 5V 或外部 5V；先补充电 IC、保护、热测试和电池滥用测试，再开放电池选件。'
      );
    }
    const stale = findStale(planDir, ['assessment.json', 'discovery.json']);
    if (stale.length) {
      return blockedWish(
        loaded,
        'OUT_DIR_HAS_STALE_ARTIFACTS',
        `plan 目录里有其他阶段的产物：${stale.join(', ')}。`,
        '换一个空会话目录，避免设计计划混入旧评估/发现报告。'
      );
    }
    const result = planOpenDesign({ goal: enrichLowVoltageGoal(session), outDir: planDir });
    if (result.assessment) {
      return blockedWish(
        loaded,
        'UNEXPECTED_ASSESSMENT',
        '低电压域意外返回了系统评估。',
        '检查目标是否被分类为移动平台；换一个会话重试。'
      );
    }
    if (!result.ok) {
      return blockedWish(
        loaded,
        result.error?.code || 'OPEN_PLAN_REFUSED',
        result.error?.message || '规划器拒绝生成计划。',
        result.error?.nextStep || '检查未验证块/选型冲突。'
      );
    }
    session.stage = 'design-plan';
    session.planStale = false;
    session.error = null;
    session.planSummary = result.summary;
    session.artifacts = {
      planDir: 'plan',
      design: 'plan/design.json',
      designMarkdown: 'plan/design.md',
      bom: 'plan/bom.csv',
      checklist: 'plan/checklist.md'
    };
    writeSession(loaded.outDir, session);
    return {
      ok: true,
      stage: session.stage,
      outDir: loaded.outDir,
      session,
      summary: result.summary,
      artifacts: session.artifacts
    };
  }

  if (session.classification.id === 'mobile-follow-cart') {
    const stale = findStale(planDir, ['discovery.json']);
    if (stale.length) {
      return blockedWish(
        loaded,
        'OUT_DIR_HAS_STALE_ARTIFACTS',
        `plan 目录里有其他阶段的产物：${stale.join(', ')}。`,
        '换一个空会话目录，避免系统评估混入旧发现报告。'
      );
    }
    const result = planOpenDesign({ goal: session.goal, outDir: planDir });
    if (!result.assessment) {
      return blockedWish(
        loaded,
        result.error?.code || 'MOBILE_ASSESSMENT_MISSING',
        result.error?.message || '移动平台没有返回系统评估。',
        result.error?.nextStep || '检查 assess.mjs 的分类规则。'
      );
    }
    const confirmedChoices = session.questions
      .map((q) => {
        const answer = session.answers[q.id];
        return answer
          ? { id: q.id, prompt: q.prompt, optionId: answer.optionId, label: answer.label, source: answer.source }
          : null;
      })
      .filter(Boolean);
    result.assessment.wish = {
      sessionId: session.id,
      confirmedChoices,
      decisions: session.decisions
    };
    fs.writeFileSync(path.join(planDir, 'assessment.json'), JSON.stringify(result.assessment, null, 2), 'utf8');
    fs.writeFileSync(path.join(planDir, 'assessment.md'), renderAssessmentMarkdown(result.assessment), 'utf8');
    session.stage = 'system-gap-assessment';
    session.planStale = false;
    session.error = {
      code: result.assessment.verdict.code,
      message: result.assessment.verdict.summary,
      nextStep: result.assessment.nextStep
    };
    session.assessmentSummary = {
      verdict: result.assessment.verdict,
      missingSubsystems: result.assessment.missingSubsystems,
      blockerCount: result.assessment.risks.filter((item) => item.level === 'blocker').length
    };
    session.artifacts = {
      planDir: 'plan',
      assessment: 'plan/assessment.json',
      assessmentMarkdown: 'plan/assessment.md'
    };
    writeSession(loaded.outDir, session);
    return {
      ok: false,
      stage: session.stage,
      outDir: loaded.outDir,
      session,
      summary: session.assessmentSummary,
      artifacts: session.artifacts
    };
  }

  const stale = ['design.json', 'bom.csv', 'assessment.json'].filter((file) => fs.existsSync(path.join(planDir, file)));
  if (stale.length) {
    return blockedWish(
      loaded,
      'OUT_DIR_HAS_STALE_DESIGN',
      `plan 目录里已有旧设计文件：${stale.join(', ')}。`,
      '换一个空会话目录，避免发现报告覆盖旧 BOM。'
    );
  }
  fs.mkdirSync(planDir, { recursive: true });
  const discovery = discover(session);
  fs.writeFileSync(path.join(planDir, 'discovery.json'), JSON.stringify(discovery, null, 2), 'utf8');
  fs.writeFileSync(path.join(planDir, 'discovery.md'), discoveryMarkdown(discovery), 'utf8');
  session.stage = 'discovery';
  session.planStale = false;
  session.error = null;
  session.discoverySummary = {
    unknowns: session.classification.unknowns,
    verifiedCount: OPEN_DOMAIN.verifiedBlocks.length,
    unverifiedCount: UNVERIFIED_CANDIDATES.length
  };
  session.artifacts = {
    planDir: 'plan',
    discovery: 'plan/discovery.json',
    discoveryMarkdown: 'plan/discovery.md'
  };
  writeSession(loaded.outDir, session);
  return {
    ok: false,
    stage: session.stage,
    outDir: loaded.outDir,
    session,
    summary: session.discoverySummary,
    artifacts: session.artifacts
  };
}

/**
 * 把 design-plan 会话交给制造交付包构建器。
 * 移动平台/发现报告没有 EDA 生产资料，明确拒绝，不生成假 Gerber。
 */
export async function packageWish({ sessionDir, outDir, confirmSubmit = false } = {}) {
  const loaded = loadWishSession({ sessionDir });
  if (!loaded.ok) return loaded;
  const session = loaded.session;
  if (session.stage !== 'design-plan') {
    return errorResult(
      'PACKAGE_DOMAIN_NOT_READY',
      `当前会话阶段是 ${session.stage}，不是 design-plan。`,
      session.classification.id === 'mobile-follow-cart'
        ? '移动平台先完成 P0 台架和已验证块，再进入 EDA；当前只能出系统评估，不能出可打样包。'
        : '先让许愿会话生成 design-plan，再打包；发现报告没有 Gerber/BOM/坐标。',
      { outDir: loaded.outDir, session }
    );
  }
  const designPath = path.join(loaded.outDir, 'plan', 'design.json');
  if (!fs.existsSync(designPath)) {
    return errorResult('DESIGN_NOT_FOUND', `找不到 ${designPath}。`, '先运行 wisheda wish --session <目录> --plan。', { outDir: loaded.outDir, session });
  }
  let design;
  try {
    design = JSON.parse(fs.readFileSync(designPath, 'utf8'));
  } catch (e) {
    return errorResult('DESIGN_CORRUPT', `design.json 解析失败：${e?.message || e}`, '重新运行 --plan。', { outDir: loaded.outDir, session });
  }
  const target = outDir ? path.resolve(process.cwd(), outDir) : path.join(loaded.outDir, 'handoff');
  const { buildHandoffPackage } = await import('../handoff/package.mjs');
  const result = await buildHandoffPackage({
    source: 'wish-plan',
    productDir: process.cwd(),
    sessionDir: loaded.outDir,
    design,
    outDir: target,
    confirmSubmit
  });
  session.handoff = {
    dir: target,
    status: result.status,
    packageId: result.manifest?.packageId || null,
    generatedAt: result.manifest?.generatedAt || new Date().toISOString(),
    blockers: result.manifest?.blockers || []
  };
  writeSession(loaded.outDir, session);
  return result;
}

export { WISH_REFERENCES };


