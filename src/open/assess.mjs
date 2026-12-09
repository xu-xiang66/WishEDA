// 移动类目标（跟随载物平台）的系统级缺口评估。
// 这不是“拒绝”用户，而是把“现在不能直接出包”翻译成新手能执行的工程路线。
// 关键原则：没有验证过的驱动、电池、跟随、避障、遥控和功能安全块，绝不生成 BOM/网表/PCB。

const MOBILE_REFERENCES = [
  {
    title: 'Smart Person-Following Luggage System（UIUC ECE 445）',
    url: 'https://courses.grainger.illinois.edu/ece445/project.asp?id=11876'
  },
  {
    title: '履带式自动跟随小车设计（哈尔滨工业大学）',
    url: 'http://computing.hit.edu.cn/_upload/article/files/c3/be/35f46a3543d8804ed0a80556e772/3bab6da8-d8ac-4348-95d3-5bfdc34b3421.pdf'
  },
  {
    title: 'Design of an Intelligent Luggage Following and Security Monitoring System（IEEE CISCE 2026）',
    url: 'https://xplorestaging.ieee.org/document/11504721/metrics'
  },
  {
    title: 'Near-Field Perception for Safety Enhancement of Autonomous Mobile Robots（arXiv 2512.13561）',
    url: 'https://arxiv.org/html/2512.13561v1'
  },
  {
    title: 'Real-Time Obstacle Detection and Avoidance in the Presence of Specular Surfaces Using an Active 3D Sensor（Clemson）',
    url: 'http://www.ces.clemson.edu/~stb/publications/peasley_obstacle_detection_worv2013.pdf'
  },
  {
    title: '移动机器人 3D 视觉避障系统（蓝芯科技，悬空/低矮障碍说明）',
    url: 'http://www.robvision.cn/Products-37701482.html'
  },
  {
    title: '嘉立创EDA专业版扩展 API 参考',
    url: 'https://prodocs.lceda.cn/cn/api/reference/pro-api.html'
  }
];

const PRODUCT_CLASS = {
  id: 'mobile-follow-cart',
  label: '自动跟随载物平台（行李架/行李箱改装）',
  why: '目标同时包含轮组替换、随行驱动、避障、遥控和电池，属于移动机器人系统，不是当前已验证的低压传感器/控制板。'
};

function flagsFor(goal) {
  const text = String(goal || '');
  return {
    luggage: /行李架|行李箱|行李车|载物|推车/.test(text),
    follow: /自动跟随|跟随|跟人|随行|走哪里跟到哪里/.test(text),
    drive: /轮子|轮组|轮毂|电机|驱动|差速|刹车|驻车|底盘/.test(text),
    battery: /电池|锂电|续航|充电|bms|电源管理/i.test(text),
    obstacle: /避障|障碍|雷达|激光|超声波|tof|深度|视觉|摄像头/i.test(text),
    overhead: /悬空|头顶|横梁|桌沿|低矮|架空|悬挂/.test(text),
    remote: /遥控|钥匙|手柄|前后左右|远近|急停/.test(text),
    redundancy: /冗余|备份|失效|故障|干扰|丢包|断联|失控|安全/.test(text),
    slope: /台阶|门槛|斜坡|坡道|地毯|电梯|户外|马路/.test(text)
  };
}

export function detectMobileGoal(goal) {
  const text = String(goal || '');
  const flags = flagsFor(text);
  const platform = /行李架|行李箱|小车|底盘|载物|机器人/.test(text);
  const matched = (flags.luggage && (flags.follow || flags.drive || flags.obstacle || flags.remote))
    || (flags.follow && platform && (flags.drive || flags.remote))
    || (flags.follow && flags.drive);
  if (!matched) return { matched: false, flags };
  return {
    matched: true,
    productClass: PRODUCT_CLASS,
    flags
  };
}

function subsystem(id, name, status, why, acceptance) {
  return { id, name, status, why, acceptance };
}

function requiredSubsystems(flags) {
  return [
    subsystem(
      'mechanical',
      '机械承载与轮组改装',
      'missing',
      '要替换原轮组、承受载重、保持重心和制动，必须有轮毂适配、车架转接、脚轮/制动和负载路径；这不是画一块 PCB 能解决的。',
      '满载静置/推行/振动/制动不松动；重心不越出支撑多边形；轮组与车架不干涉。'
    ),
    subsystem(
      'drive',
      '驱动与制动',
      'missing',
      '需要双电机/驱动器、编码器、电流限制、驻车/失效制动和差速转向；当前仓库没有电机驱动验证块。',
      '空载/满载直行、转向、坡道、单侧失效、急停均受控；制动距离可重复。'
    ),
    subsystem(
      'battery',
      '电池、配电与 BMS',
      'missing',
      '需要电池组、BMS、主熔断、预充、急停接触器和热管理；锂电不是“接两根线”就能给新手用。',
      '过流/过温/短路/反接/欠压保护可触发；预充与急停切断可验证；温升在限值内。'
    ),
    subsystem(
      'control',
      '主控与实时控制',
      'partial',
      '仓库里的 ESP32-C3 板可做低速控制/遥测，但没有电机闭环、编码器接口、功能安全和实时性验证；不能直接当驱动控制器。',
      '控制周期、看门狗、失联停车、编码器读数、电流环/速度环在台架上可复现。'
    ),
    subsystem(
      'follow',
      '跟随定位',
      'missing',
      'UWB/视觉/IMU 需要选型、布点、遮挡/多径测试和丢失后的安全策略；单靠“跟着手机蓝牙”不稳定。',
      '静态/动态跟随误差、遮挡恢复、多人干扰、金属行李架多径下均有数据；丢失时自动停车。'
    ),
    subsystem(
      'obstacle',
      '避障与悬空障碍检测',
      'missing',
      '地面 2D 雷达/超声波只看到一个平面，容易漏掉桌沿、横梁、悬挂线缆、玻璃和镜面；必须上 3D 深度/点云或多高度传感，并保留接触式保险杠兜底。',
      '对悬空横梁、桌沿、细线、玻璃/镜面、低矮障碍、凹坑/台阶分别做通过/停车测试；不能只测纸箱。'
    ),
    subsystem(
      'remote',
      '遥控、急停与遥测',
      'missing',
      '遥控钥匙要能前后左右/远近，还要有独立物理急停、失联停车、配对与抗干扰；不能用手机 App 当唯一急停。',
      '遥控距离/方向/调速/急停可复现；断联、低电、干扰、多人同频时进入安全状态。'
    ),
    subsystem(
      'safety',
      '功能安全、冗余与验证',
      'missing',
      '这是载物移动平台，不是玩具；需要双通道急停、看门狗、失效制动、传感器合理性检查、黑匣子和场景测试。',
      '单点故障不导致失控；急停独立于主控；测试记录、版本和责任人可追溯。'
    )
  ];
}

function risks(flags) {
  const list = [
    {
      id: 'RISK-01',
      level: 'blocker',
      title: '悬空/低矮障碍漏检',
      detail: '单层 2D 雷达或朝地超声波只覆盖一个高度，桌沿、横梁、悬挂线缆、玻璃/镜面可能直接漏掉。必须用 3D 深度/点云或多高度传感器，并加接触式保险杠做最后兜底。'
    },
    {
      id: 'RISK-02',
      level: 'blocker',
      title: '跟随目标丢失或多径漂移',
      detail: 'UWB 在人群遮挡、金属行李架附近多径、玻璃反射下会跳点；视觉会被逆光/遮挡影响。必须有 IMU 短时兜底、丢失超时停车和重捕获策略。'
    },
    {
      id: 'RISK-03',
      level: 'blocker',
      title: '单侧驱动/制动失效导致偏转',
      detail: '差速双电机不是天然冗余：单侧失效会原地偏转。需要编码器/电流合理性检查、失效制动和独立急停切主电源。'
    },
    {
      id: 'RISK-04',
      level: 'blocker',
      title: '电池滥用与热失控',
      detail: '锂电池必须有 BMS、主熔断、预充、过流/过温/短路保护；新手直接串并联电芯、无预充上电是高风险。'
    },
    {
      id: 'RISK-05',
      level: 'blocker',
      title: '遥控干扰、同频或劫持',
      detail: '2.4GHz 与 WiFi/BLE 共用频段，丢包/同频/恶意干扰都可能发生；必须专用链路、配对、跳频/信道策略、失联停车和物理急停。'
    },
    {
      id: 'RISK-06',
      level: 'high',
      title: '台阶、坡道、地毯、门槛',
      detail: '轮径、扭矩、重心、脚轮和制动不匹配会卡住、侧翻或溜车；需要按实际地面做通过性与防倾倒测试。'
    },
    {
      id: 'RISK-07',
      level: 'high',
      title: '机械改装破坏原结构',
      detail: '替换轮子会改变载荷路径、重心和折叠结构；轮毂适配、车架转接、紧固防松、振动疲劳都要验证。'
    },
    {
      id: 'RISK-08',
      level: 'blocker',
      title: '人机共融与责任边界',
      detail: '在机场、车站、商场、电梯等场景，速度、跟距、急停、盲区和儿童/宠物行为都要定义；没有场景准入规则，不应载物跟人。'
    }
  ];
  if (flags.overhead) {
    list[0].detail += ' 目标已经明确提到悬空障碍，这一项必须作为 P0 门禁，不能后补。';
  }
  return list;
}

function redundancyPlan() {
  return [
    {
      id: 'RED-01',
      name: '双通道急停',
      detail: '物理急停直接切断主电源/接触器，独立于 MCU；软件急停只作为第二通道，不能替代硬件。'
    },
    {
      id: 'RED-02',
      name: '异质传感器互证',
      detail: '跟随用 UWB + IMU/视觉，避障用 3D 深度 + 超声波/保险杠；不要用两个同型号同位置传感器冒充冗余。'
    },
    {
      id: 'RED-03',
      name: '心跳与看门狗',
      detail: '主控、驱动器、遥控接收机互相心跳；任一丢失超时进入制动/停车，不允许“保持最后速度”。'
    },
    {
      id: 'RED-04',
      name: '失效制动',
      detail: '断电/断信号/单侧驱动失效时，制动器或机械储能装置应自动抱闸；不能依赖软件持续输出。'
    },
    {
      id: 'RED-05',
      name: '电源保护链',
      detail: 'BMS + 主熔断 + 预充 + 接触器 + 急停 + 电压/温度监测；每一级都要能独立切断或限流。'
    },
    {
      id: 'RED-06',
      name: '黑匣子',
      detail: '记录遥控输入、跟随目标、传感器状态、电流、速度、急停和故障码；没有日志就无法做干扰复盘。'
    }
  ];
}

function testPlan(flags) {
  const tests = [
    {
      id: 'T-01',
      name: '制动与急停',
      method: '空载/满载，分别在直行、转向、坡道下触发软件急停和物理急停；测制动距离与重复性。',
      pass: '每次都能在定义距离内停住；无跑偏、无溜车、无重启后自动恢复行驶。'
    },
    {
      id: 'T-02',
      name: '单侧驱动失效',
      method: '低速断开一侧电机/驱动器，观察偏转、编码器/电流异常和制动动作。',
      pass: '系统在定义时间内识别并停车；不出现持续原地打转或冲撞。'
    },
    {
      id: 'T-03',
      name: '跟随丢失与重捕获',
      method: '遮挡 UWB、关闭遥控器、多人遮挡、金属行李架旁多径、玻璃反射；突然转身/加速。',
      pass: '丢失后超时停车；恢复后不猛冲；不把路人当目标。'
    },
    {
      id: 'T-04',
      name: '悬空/低矮障碍',
      method: '桌沿、横梁、悬挂线缆、玻璃/镜面、黑色织物、低矮纸箱、凹坑/台阶；从不同高度和角度接近。',
      pass: '3D 感知或保险杠能触发停车/绕行；不能只对纸箱有效。'
    },
    {
      id: 'T-05',
      name: '地面通过性',
      method: '门槛、地毯、坡道、电梯缝、湿滑地面、碎石；空载/满载。',
      pass: '不卡死、不侧翻、不溜车；无法通过时主动停车而不是硬冲。'
    },
    {
      id: 'T-06',
      name: '无线共存与干扰',
      method: 'WiFi 2.4/5GHz、BLE、多个 UWB 标签、电机 PWM、人群遮挡；记录丢包/延迟/误触发。',
      pass: '干扰下不失控；失联进入停车；遥控优先级和急停始终有效。'
    },
    {
      id: 'T-07',
      name: '电池与配电滥用',
      method: '过流、过温、短路、反接、欠压、预充失败、熔断；测温升与保护动作。',
      pass: '保护先于器件损坏；无冒烟/起火；故障后需人工复位。'
    },
    {
      id: 'T-08',
      name: '机械疲劳与负载',
      method: '满载振动、反复折叠/推行、轮组冲击、紧固件防松；检查车架和轮毂。',
      pass: '无裂纹/松动/明显变形；重心和制动仍在限值内。'
    },
    {
      id: 'T-09',
      name: '人机共融',
      method: '儿童突然横穿、宠物、多人围堵、电梯口、盲区、强光/逆光。',
      pass: '限速、保距、停车策略有效；不把“跟丢”变成“乱找”。'
    },
    {
      id: 'T-10',
      name: '遥控功能',
      method: '前后左右、远近/调速、配对/解绑、低电、超出范围、同频干扰、物理急停。',
      pass: '每个方向/速度可复现；失联/低电必停；急停不依赖 App。'
    }
  ];
  if (flags.overhead) tests.find((item) => item.id === 'T-04').pass += ' 悬空障碍是本次目标的 P0 验收项。';
  return tests;
}

function phases() {
  return [
    {
      id: 'P0',
      name: '需求与安全门',
      output: '载重/速度/场景/预算、风险清单、急停与失联策略',
      gate: '未定义场景和急停，不买件、不画板。'
    },
    {
      id: 'P1',
      name: '台架驱动与制动',
      output: '双电机/驱动器、电池/BMS、急停、制动、编码器台架',
      gate: '空载/满载制动、单侧失效、急停全部通过。'
    },
    {
      id: 'P2',
      name: '跟随与遥控闭环',
      output: 'UWB/IMU/视觉原型、遥控钥匙、失联停车、重捕获',
      gate: '遮挡/多径/多人干扰下不失控。'
    },
    {
      id: 'P3',
      name: '避障与悬空障碍',
      output: '3D 深度/多高度传感、超声波/保险杠、场景测试',
      gate: '桌沿/横梁/细线/玻璃/台阶测试通过。'
    },
    {
      id: 'P4',
      name: '系统冗余与场景验证',
      output: '双通道急停、看门狗、黑匣子、100 小时/场景矩阵',
      gate: '单点故障不失控；有完整日志和复盘。'
    },
    {
      id: 'P5',
      name: 'EDA 与生产资料',
      output: '控制板原理图/PCB/DRC/Gerber/BOM/坐标',
      gate: '只有 P1–P4 的块验证通过，才允许进入 WishEDA 的 EDA 阶段。'
    }
  ];
}

function userChoices(flags) {
  return [
    {
      id: 'C-01',
      question: '载重和速度要到多少？',
      options: ['20 kg 以内 / 步行速度', '50 kg 左右 / 步行速度', '100 kg 以上 / 需要更强驱动与制动'],
      why: '载重和速度决定电机、轮径、制动和电池，不是先选板子。'
    },
    {
      id: 'C-02',
      question: '主要场景是室内、园区还是机场/车站？',
      options: ['室内平整地面', '园区/人行道', '机场/车站/电梯/人群'],
      why: '场景决定悬空障碍、台阶、地面材质、无线干扰和认证边界。'
    },
    {
      id: 'C-03',
      question: '遥控钥匙要“持续按住才走”还是“档位保持”？',
      options: ['失能开关（松手即停）', '档位保持 + 物理急停', '两者都要，可切换'],
      why: '这是安全策略，不是交互偏好；新手默认应选松手即停。'
    },
    {
      id: 'C-04',
      question: '电池选 24V 还是 36V？',
      options: ['24V LiFePO4（更保守）', '36V LiFePO4（同功率电流更小）', '先不选，等驱动/电机定型'],
      why: '电压影响电机、驱动器、BMS 和线束；不要在电机未定时先买电池。'
    },
    {
      id: 'C-05',
      question: '预算上限是多少？',
      options: ['先做台架，预算后定', '5000 元以内', '10000 元以上'],
      why: '3D 深度/多高度避障和双通道安全件会显著影响成本，先定边界。'
    }
  ];
}

export function assessMobileGoal(goal) {
  const detected = detectMobileGoal(goal);
  if (!detected.matched) return null;
  const flags = detected.flags;
  const subsystems = requiredSubsystems(flags);
  const missing = subsystems.filter((item) => item.status === 'missing');
  const generatedAt = new Date().toISOString();
  const assessment = {
    schema: 'wisheda.open-assessment.v1',
    generatedAt,
    stage: 'system-gap-assessment',
    goal: String(goal || '').trim(),
    productClass: detected.productClass,
    requested: flags,
    verdict: {
      code: 'OUT_OF_VERIFIED_DOMAIN',
      canProduceNow: false,
      canProduceAssessment: true,
      canRunEda: false,
      production: 'no-go',
      maturity: 'concept/architecture',
      summary: '这句话可以被拆成工程路线，但当前不能直接产出可制造包。它是移动机器人系统，不是一块已验证的低压传感器板。',
      reason: '缺少驱动/制动、电池/BMS、跟随定位、悬空障碍感知、遥控/急停和功能安全的已验证块；任何直接生成的 BOM/网表/PCB 都会是假的。'
    },
    requiredSubsystems: subsystems,
    missingSubsystems: missing.map((item) => ({ id: item.id, name: item.name })),
    referenceArchitecture: [
      '行走：2×轮毂电机/无刷电机 + 双 FOC 驱动器 + 编码器 + 失效制动 + 脚轮；差速转向。',
      '电源：24V/36V LiFePO4 + BMS + 主熔断 + 预充 + 急停接触器 + 5V/3.3V 辅助电源。',
      '跟随：UWB 双基站 + 手持标签，IMU/视觉做短时兜底；丢失超时停车。',
      '避障：2D 雷达看地面障碍 + 3D 深度/点云看悬空/低矮障碍 + 超声波近场 + 接触式保险杠。',
      '遥控：专用 2.4GHz 链路 + 摇杆 + 失能开关（松手即停） + 独立物理急停 + 遥测。',
      '安全：双通道急停、看门狗、失效制动、电流/温度/姿态监测、黑匣子。'
    ],
    risks: risks(flags),
    redundancy: redundancyPlan(),
    testPlan: testPlan(flags),
    phases: phases(),
    userChoices: userChoices(flags),
    nextStep: '先回答载重/速度/场景/遥控安全策略/预算这 5 个问题；先做 P0 安全门和 P1 台架，不要先买电池或画板。',
    hardBoundary: '本评估不是 BOM、不是原理图、不是 PCB，也不是可打样/可量产结论；不写 .eprj3、不跑 DRC、不导出 Gerber。',
    references: MOBILE_REFERENCES
  };
  return assessment;
}

function tableRows(items, columns) {
  return items.map((item) => `| ${columns.map((column) => String(item[column] ?? '')).join(' | ')} |`).join('\n');
}

export function renderAssessmentMarkdown(assessment) {
  const a = assessment;
  const subRows = tableRows(a.requiredSubsystems, ['name', 'status', 'why', 'acceptance']);
  const riskRows = tableRows(a.risks, ['id', 'level', 'title', 'detail']);
  const redRows = tableRows(a.redundancy, ['id', 'name', 'detail']);
  const testRows = tableRows(a.testPlan, ['id', 'name', 'method', 'pass']);
  const phaseRows = tableRows(a.phases, ['id', 'name', 'output', 'gate']);
  const choiceRows = a.userChoices.map((item) => (
    `- **${item.id} ${item.question}**\n  - ${item.options.join(' / ')}\n  - 为什么：${item.why}`
  )).join('\n');
  const wishRows = (a.wish?.confirmedChoices || []).map((item) => (
    `| ${item.id} | ${item.prompt} | ${item.label} | ${item.source} |`
  )).join('\n');
  const wishSection = wishRows
    ? `\n## 9.1 本次会话已记录的选择\n\n| 编号 | 问题 | 选择 | 来源 |\n|---|---|---|---|\n${wishRows}\n\n> 来源 \`default\` 是 Agent 建议，不是用户确认；\`user\` 才是用户改选。评估结论不会因为“回答完了”就变成可生产。\n`
    : '';
  const refs = a.references.map((ref) => `- [${ref.title}](${ref.url})`).join('\n');

  return `# WishEDA 目标评估：${a.goal}

> 结论：**现在不能直接产出可制造包**，但这句话已经被拆成可执行的工程路线。
> 阶段：${a.stage}｜产品类：${a.productClass.label}｜生成时间：${a.generatedAt}

## 1. 先说结论

${a.verdict.summary}

- 当前能产出：目标评估、缺口清单、风险门、测试矩阵、分阶段路线。
- 当前不能产出：可采购 BOM、原理图、PCB、DRC、Gerber、装配包。
- 量产结论：**${a.verdict.production}**；成熟度：**${a.verdict.maturity}**。
- 原因：${a.verdict.reason}

## 2. 为什么不能直接出包

当前 WishEDA 的已验证域是低压 MCU 传感器/控制板（USB-C、AMS1117、ESP32-C3、SHT30/AHT20/BMP280、LED、按键、0603 阻容）。这个目标至少多了：

- 行走驱动与制动；
- 电池、BMS 与配电；
- 跟随定位与丢失策略；
- 悬空/低矮障碍感知；
- 遥控、急停与遥测；
- 功能安全、冗余与场景验证。

这些块没有真实符号/封装/参考板/DRC/测试证据。直接生成 BOM 或 PCB 会把“看起来像”当成“能用”，这是不能接受的。

## 3. 必须补齐的子系统

| 子系统 | 状态 | 为什么必须补 | 验收口径 |
|---|---|---|---|
${subRows}

## 4. 参考架构（未验证，不是 BOM）

${a.referenceArchitecture.map((line) => `- ${line}`).join('\n')}

> 这是“怎么想”的架构，不是采购清单。具体型号要等载重、速度、场景、预算定了，再逐块做台架和证据。

## 5. 风险门（先看 blocker）

| 编号 | 级别 | 风险 | 说明 |
|---|---|---|---|
${riskRows}

其中 **悬空障碍** 是本次目标的 P0：地面 2D 雷达/朝地超声波只看到一个平面，桌沿、横梁、悬挂线缆、玻璃/镜面可能漏检；需要 3D 深度/点云或多高度传感，并保留接触式保险杠兜底。

## 6. 冗余与失效策略

| 编号 | 策略 | 说明 |
|---|---|---|
${redRows}

## 7. 干扰/场景测试矩阵

| 编号 | 测试 | 方法 | 通过标准 |
|---|---|---|---|
${testRows}

## 8. 分阶段路线

| 阶段 | 名称 | 产出 | 门禁 |
|---|---|---|---|
${phaseRows}

## 9. 你现在只需要先定 5 件事

${choiceRows}
${wishSection}
## 10. 明确不做

- 不生成可采购 BOM；
- 不生成原理图/PCB；
- 不跑 DRC、不导出 Gerber；
- 不把“评估”说成“能打样”；
- 不把“能跟随”说成“任何场景都不会撞”。

## 11. 参考

${refs}
`;
}

