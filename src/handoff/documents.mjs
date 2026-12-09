import path from 'node:path';

function esc(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function table(headers, rows) {
  return [
    `| ${headers.map(esc).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${row.map(esc).join(' | ')} |`)
  ].join('\n');
}

function statusLabel(model) {
  if (model.status === 'ready-for-prototype-order') return '可人工提交打样（非量产放行）';
  return '阻断：还不能提交打样';
}

function fileLine(file) {
  return `- \`${file.path}\` — ${file.role}${file.note ? `；${file.note}` : ''}`;
}

export function renderPackageReadme(model) {
  const blockers = model.blockers.length
    ? model.blockers.map((b) => `- ${b}`).join('\n')
    : '- 无阻断项（仍不等于量产放行）';
  const warnings = model.warnings.length
    ? model.warnings.map((w) => `- ${w}`).join('\n')
    : '- 无额外警告';
  return `# ${model.product.name} — 制造交付包

> 生成：${model.generatedAt}  
> 包版本：\`${model.version}\`  
> 状态：**${statusLabel(model)}**  
> 生产放行：\`${model.productionReady}\`  
> 人工提交打样：\`${model.prototypeOrderReady}\`  
> 自动下单：\`false\`（本工具不联网下单、不代付款）

## 先看结论

这个包把“设计意图、BOM、Gerber/坐标、3D 打印模型、装配说明、测试记录”放在一起，方便你在**人工复核后**上传嘉立创打样。

它**不是**量产放行包：没有实物上电、热、EMC、跌落、SMT 首件和拼板工艺复核。任何“能下单”都不等于“能直接卖”。

## 目录

${model.files.filter((f) => !['firmware', 'eda-source'].includes(f.role)).map(fileLine).join('\n')}

${model.files.some((f) => f.role === 'eda-source') ? '- `design/eda-project/` — EDA 源工程快照（索引/原理图/PCB/面板；不要上传给嘉立创）\n' : ''}

## 最短使用路径

1. 先读 \`CHECKLIST.md\`，确认你接受“样机打样，不是量产”。
2. 打开 \`mechanical/enclosure.stl\` 切片预览；先打一只试装，不要一次打一批。
3. 打开 \`jlc/JLC-ORDER.md\`，按里面的顺序上传 Gerber、BOM、坐标文件。
4. 在嘉立创下单页人工确认板厚、层数、阻焊/字符、SMT 面、器件库存和价格。
5. 确认无误后，运行 \`wisheda package --verify ${model.outDirHint || '<本目录>'}\`，再按需记录人工确认。
6. 收货后按 \`assembly/assembly-manual.md\` 组装、上电、烧录、测试，把实测值写进 \`assembly/test-checklist.md\`。

## 阻断项

${blockers}

## 警告

${warnings}

## 证据边界

- Gerber/BOM/坐标/IPC：${model.jlc.sourceNote}
- DRC：${model.jlc.drcNote}
- 3D：${model.mechanical.note}
- 实物：${model.physicalNote}

## 参考

${(model.references || []).map((r) => `- ${r.title}：${r.url}`).join('\n') || '- 无'}
`;
}

export function renderJlcOrder(model) {
  const j = model.jlc;
  const gerberFile = j.gerber ? `jlc/${j.gerber}` : '未生成（当前不能上传）';
  const bomFile = j.bom ? `jlc/${j.bom}` : '未生成（当前不能上传）';
  const cplFile = j.cpl ? `jlc/${j.cpl}` : '未生成（当前不能上传）';
  const missingNote = !j.gerber || !j.bom || !j.cpl
    ? '> **当前包没有齐套的 Gerber/BOM/坐标，不能提交打样。** 下面的 BOM 仅供备料/选型复核；先完成原理图/PCB/DRC/导出。\n'
    : '';
  const bomRows = (j.bomRows || []).map((r) => [r.Comment, r.Designator, r.Footprint, r['Supplier Part'] || r['JLCPCB Part #'] || '待匹配', r.Quantity]);
  const cplRows = (j.cplRows || []).slice(0, 20).map((r) => [r.Designator, r['Mid X'], r['Mid Y'], r.Rotation, r.Layer]);
  const board = j.boardSizeMm ? `${j.boardSizeMm[0]} × ${j.boardSizeMm[1]} mm` : '以 Gerber 实际板框为准';
  return `# 嘉立创打样上传说明

> 本文件是人工操作单，不是订单。WishEDA 不调用嘉立创 API、不代付款、不自动提交。

${missingNote}
## 1. PCB 打样

上传文件：\`${gerberFile}\`

在嘉立创下单页人工确认：

- 板框：${board}
- 层数：${j.layers ?? '以 Gerber 层文件为准'}
- 板厚：${j.thicknessMm ?? '1.6'} mm（以实际下单页为准）
- 阻焊：绿色（或你确认的颜色）
- 字符：白色
- 表面处理：HASL 有铅/无铅按你的工艺要求选择
- 交期/数量：按试装数量，建议先 5 片
- 检查 Gerber 预览：板框、USB-C 开槽、过孔、丝印位号

## 2. SMT 贴片（可选）

上传文件：

- BOM：\`${bomFile}\`
- 坐标：\`${cplFile}\`

人工确认：

- 位号数：${j.designatorCount}
- LCSC 匹配：${j.lcscMapped}/${j.designatorCount}
- 贴片面：以 CPL 的 Layer 列为准
- 器件方向：USB-C、ESP32-C3、SHT30、LED 的方向必须逐项核对
- 库存/替代料：以嘉立创页面实时库存为准

### BOM 预览

${bomRows.length ? table(['Comment', 'Designator', 'Footprint', 'LCSC', 'Qty'], bomRows) : 'BOM 尚未生成。'}

### 坐标预览（前 20 行）

${cplRows.length ? table(['Designator', 'Mid X', 'Mid Y', 'Rotation', 'Layer'], cplRows) : '坐标文件尚未生成。'}

## 3. 不要上传的东西

- \`design/eda-project/\`：源工程备份，给嘉立创只会增加误读风险
- \`mechanical/\`：3D 打印文件，走嘉立创 3D 打印或你自己的打印机
- \`assembly/\`：装配说明书，不是生产文件

## 4. 下单前最后检查

- [ ] Gerber 预览没有缺层、错位、板框错误
- [ ] BOM 位号与坐标位号完全一致
- [ ] 每个 LCSC 编号在嘉立创页面能查到、有库存
- [ ] USB-C、ESP32-C3、SHT30 的封装方向正确
- [ ] 没有把“样机”当成“量产”
- [ ] 你已人工确认价格、交期和运费

## 5. 收货后

按 \`assembly/assembly-manual.md\` 执行；先做电源短路检查，再上电。
`;
}

export function renderAssemblyManual(model) {
  const bomRows = (model.jlc.bomRows || []).map((r) => [r.Designator, r.Comment, r.Footprint, r.Quantity]);
  const fw = model.assembly.firmwareFiles?.length
    ? model.assembly.firmwareFiles.map((f) => `- \`assembly/firmware/${f}\``).join('\n')
    : '- 本包未包含固件；需先在 EDA/固件阶段生成。';
  return `# ${model.product.name} — 用户组装说明书

> 适用：${model.assembly.scope}  
> 版本：${model.version}  
> 状态：**样机装配说明，未经实物验证**。不要把它当成量产作业指导书。

## 0. 安全边界

- 本板只使用 USB-C 5V 受电；**不要接 220V、不要接锂电池组、不要反接电源**。
- 上电前先做万用表短路检查；首次上电使用限流电源或带保护的 USB 口。
- 焊接/返修时戴护目镜，保持通风；热风枪温度按焊膏曲线，不要烤坏 USB-C 塑料件。
- 若发现发热、异味、冒烟，立即断电，不要用手直接摸。

## 1. 包装清单

${table(['位号', '名称', '封装', '数量'], bomRows)}

结构件与五金（不在电气 BOM 内）：

- 3D 打印外壳 1 套：\`mechanical/${model.mechanical.stl}\`
- M3 螺丝/螺母 4 套（按外壳支撑柱实测选长度；建议 M3×8）
- USB-C 数据线 1 根（能传数据，不只充电）
- 万用表、限流电源/USB 电流表、镊子、烙铁或回流台

## 2. 来料检查

1. 核对 PCB 丝印版本、板框、USB-C 方向。
2. 目视检查：USB-C 引脚连锡、ESP32-C3 是否偏移、SHT30 是否贴反、LED 极性。
3. 万用表测 VBUS-GND、3V3-GND，确认没有短路；不要用蜂鸣档带电测。
4. 3D 打印外壳先试装空板：USB-C 开口、按键、传感器通风口是否对位；不合适先修模型，不要硬压。

## 3. 焊接/贴片

- 若在嘉立创选了 SMT：跳过本节，直接做第 4 节来料复检。
- 若只买裸板：按 BOM 备料，先贴 USB-C、ESP32-C3、SHT30，再贴 0603 阻容和 LED。
- USB-C 16Pin 引脚密，先少量锡固定四角，再拖焊；用助焊剂和吸锡带清连锡。
- SHT30 的 DFN 封装底部有散热焊盘，按焊膏量控制，避免浮高。
- 焊接后清洗助焊剂，吹干，再目视/放大镜检查。

## 4. 上电与电压检查

1. 限流电源设 5V / 100mA，接 USB-C。
2. 测 3V3 对 GND：应在 3.2–3.4V。
3. 空载电流应远低于 100mA；若接近限流或发热，立即断电查短路。
4. 测 USB-C CC1/CC2 对 GND：约 5.1kΩ（断电测）。

## 5. 烧录固件

目标：ESP32-C3-MINI-1，MicroPython。

${fw}

步骤：

1. 用 USB-C 数据线连接电脑，确认设备管理器出现串口。
2. 用 Thonny 或 \`mpremote\` 烧录 MicroPython 固件（按 ESP32-C3 版本）。
3. 把 \`config.py\`、\`sht30.py\`、\`main.py\` 复制到设备根目录。
4. 复位，打开串口，确认输出类似 \`temp=... hum=... led=...\`。

## 6. 功能测试

- 常温：温度和湿度读数合理，LED 按阈值动作。
- 加热/哈气：温度或湿度上升时，读数跟着变；不要用明火。
- 按键：按下时 LED 熄灭，松开恢复。
- Wi-Fi：如果固件启用了联网，按你的网络配置测试；本样机默认固件不包含联网上报。

## 7. 装入外壳

1. 撕掉 3D 打印支撑，修平 USB-C 开口和按键孔。
2. 先把 PCB 放进外壳，确认 USB-C 能插到底、按键能按动、传感器不被胶堵住。
3. 用 M3 螺丝固定四角；不要过度拧紧，避免压裂打印件。
4. 装机后再做一次上电和功能测试。

## 8. 记录

把实测值写进 \`assembly/test-checklist.md\`：

- 3V3 实测电压
- 空载电流
- 常温温湿度
- LED 动作
- 按键动作
- 外壳装配问题

## 9. 边界

- 本说明书没有经过真实样机全流程验证；第一次装配一定会有公差/工艺问题。
- 没有做 EMC、热、跌落、长时间老化；不要用于医疗、汽车、安防等安全相关场景。
- 如果要量产，必须重新做拼板、工艺边、SMT 首件、AOI/ICT、老化和认证。
`;
}

export function renderTestChecklist(model) {
  const rows = [
    ['外观', '无连锡、无偏位、USB-C 不变形', '', ''],
    ['VBUS-GND', '断电测，不短路', '', ''],
    ['3V3-GND', '断电测，不短路', '', ''],
    ['上电电压', '3.2–3.4V', '', ''],
    ['空载电流', '远低于 100mA，无明显发热', '', ''],
    ['串口', '能打印 temp/hum/led', '', ''],
    ['传感器', '温湿度随环境变化，读数合理', '', ''],
    ['LED', '达到阈值点亮，按键熄灭', '', ''],
    ['按键', '按下/松开动作正常', '', ''],
    ['外壳', 'USB-C/按键/传感器开窗对位', '', ''],
    ['装配', 'M3 螺丝固定，不压裂打印件', '', ''],
    ['复测', '装壳后再次上电、功能正常', '', '']
  ];
  return `# 样机测试记录

> 产品：${model.product.name}  
> 包版本：${model.version}  
> 说明：这是空白记录表；未填写不等于通过。

${table(['项目', '预期', '实测', '结论'], rows)}

## 结论

- [ ] 全部通过，可继续做小批量试装
- [ ] 有问题，问题记录：

## 签名/日期

- 测试人：
- 日期：
`;
}

export function renderPrintSettings(model) {
  const m = model.mechanical;
  const size = m.stats?.bounds?.size || m.board?.size || null;
  return `# 3D 打印设置

> 文件：\`mechanical/${m.stl}\`  
> 状态：**${m.provisional ? '试装模型（非最终板框）' : '真实 EDA 3D 导出的外壳'}**

## 模型尺寸

${size ? `- 包围盒：${size.map((n) => Number(n).toFixed(2)).join(' × ')} mm` : '- 以切片软件显示为准'}

## 推荐参数

- 材料：PETG（首推，韧性好、不易脆裂）或 ABS/ASA
- 层高：0.2 mm
- 壁厚：3 圈（约 1.2 mm）以上
- 填充：20–30%
- 打印方向：开口朝上，底面贴床
- 支撑：按切片预览；USB-C 口上方、内部卡位可能需要局部支撑
- 公差：配合面留 0.2–0.3 mm；M3 孔如偏紧，用 3.2 mm 钻头轻扩
- 后处理：清理支撑、修 USB-C 口、试装 PCB

## 必做检查

- [ ] 先打 1 只试装，不批量打印
- [ ] PCB 能放进壳体，USB-C 能插到底
- [ ] 按键能按动，不卡死
- [ ] 传感器位置有通风，不被打印件堵住
- [ ] 四角 M3 螺丝不压裂支撑柱

## 警告

${(m.warnings || []).map((w) => `- ${w}`).join('\n') || '- 无'}
`;
}

export function renderTopChecklist(model) {
  const lines = [
    '# 下单前检查单',
    '',
    `产品：${model.product.name}`,
    `状态：${statusLabel(model)}`,
    '',
    '## 设计/生产文件',
    '- [ ] Gerber 已在嘉立创预览，板框/开槽/过孔/丝印正确',
    '- [ ] BOM 位号与坐标位号一致',
    '- [ ] LCSC 编号可查、有库存',
    '- [ ] DRC 记录为 0（软件规则，不等于工艺复核）',
    '- [ ] 3D 打印模型已切片预览，先打 1 只试装',
    '',
    '## 人工确认',
    '- [ ] 我知道这是样机打样，不是量产',
    '- [ ] 我确认价格、交期、运费和器件替代',
    '- [ ] 我没有让 WishEDA 自动下单/代付',
    '',
    '## 收货后',
    '- [ ] 先做短路检查，再上电',
    '- [ ] 按装配说明书烧录、测试、装壳',
    '- [ ] 把实测值写进测试记录',
    ''
  ];
  if (model.blockers.length) {
    lines.push('## 当前阻断项', '', ...model.blockers.map((b) => `- [ ] ${b}`), '');
  }
  return lines.join('\n');
}

export function buildSubmitIntent(model, { confirmed = false } = {}) {
  return {
    schema: 'wisheda.submit-intent.v1',
    generatedAt: new Date().toISOString(),
    packageVersion: model.version,
    product: model.product.name,
    status: confirmed && model.prototypeOrderReady ? 'confirmed-manual-submit' : (model.prototypeOrderReady ? 'awaiting-user-confirmation' : 'blocked'),
    confirmedByUser: !!(confirmed && model.prototypeOrderReady),
    confirmedAt: confirmed && model.prototypeOrderReady ? new Date().toISOString() : null,
    autoSubmitted: false,
    manualUploadRequired: true,
    channel: 'manual-jlc-upload',
    orderFiles: {
      gerber: model.jlc.gerber ? `jlc/${model.jlc.gerber}` : null,
      bom: model.jlc.bom ? `jlc/${model.jlc.bom}` : null,
      cpl: model.jlc.cpl ? `jlc/${model.jlc.cpl}` : null,
      ipc: model.jlc.ipc ? `jlc/${model.jlc.ipc}` : null
    },
    blockers: model.blockers,
    note: confirmed && model.prototypeOrderReady
      ? '已记录用户人工确认；WishEDA 未联网下单、未付款。请手动上传 jlc/ 文件到嘉立创。'
      : (model.prototypeOrderReady
        ? '等待用户人工确认；WishEDA 不会自动提交。'
        : '当前包未达到可提交状态；先解决 blockers。')
  };
}

export function renderSubmitGuide(model) {
  return `# 人工提交说明

> 本工具**不会**调用嘉立创 API、不会自动下单、不会代付款。

## 你可以提交的前提

- 包状态：**${statusLabel(model)}**
- 人工提交打样：\`${model.prototypeOrderReady}\`
- 阻断项：${model.blockers.length ? model.blockers.join('；') : '无'}

## 操作顺序

1. 打开 \`jlc/JLC-ORDER.md\`，按顺序上传 Gerber、BOM、坐标。
2. 在嘉立创页面人工确认价格、交期、板厚、层数、SMT 面和器件库存。
3. 确认后，回到本地运行：

\`\`\`powershell
wisheda package --verify <本目录>
wisheda package --product viewer --out <本目录> --confirm-submit
\`\`\`

4. 该命令只写 \`submit/SUBMIT-INTENT.json\`，记录“用户已人工确认”，**不会**替你下单。
5. 你自己在嘉立创完成支付和提交。
6. 收货后按 \`assembly/assembly-manual.md\` 组装。

## 当前订单文件

- Gerber：\`${model.jlc.gerber ? `jlc/${model.jlc.gerber}` : '未生成（当前不能提交）'}\`
- BOM：\`${model.jlc.bom ? `jlc/${model.jlc.bom}` : '未生成（当前不能提交）'}\`
- 坐标：\`${model.jlc.cpl ? `jlc/${model.jlc.cpl}` : '未生成（当前不能提交）'}\`
- IPC：\`${model.jlc.ipc ? `jlc/${model.jlc.ipc}` : '未提供'}\`
`;
}

export function renderHtmlFromMarkdown(markdown, title) {
  const body = String(markdown || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${String(title || 'WishEDA').replace(/[<>&]/g, '')}</title>
<style>
  body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;max-width:900px;margin:32px auto;padding:0 20px;line-height:1.7;color:#1f2937}
  pre{white-space:pre-wrap;word-break:break-word;background:#f8fafc;border:1px solid #e5e7eb;border-radius:8px;padding:16px}
  @media print{body{margin:0;max-width:none}pre{border:0;background:#fff;padding:0}}
</style>
</head>
<body>
<pre>${body}</pre>
</body>
</html>
`;
}

export function relativeFileList(files) {
  return files.map((f) => path.posix.normalize(String(f.path).replace(/\\/g, '/')));
}
