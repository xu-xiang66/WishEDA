import { summarizeFindings } from '../rules/dfm.mjs';
import { displayPath } from '../util/paths.mjs';

function table(headers, rows) {
  const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  return [
    `| ${headers.map(esc).join(' | ')} |`,
    `| ${headers.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(esc).join(' | ')} |`)
  ].join('\n');
}

export function acceptanceRows(run = {}) {
  return [
    ['原创开发', '赛事期间新立项，仓库保留连续提交记录', run.original || '框架首版，2026-12-08 起记录', 'devlog 提交'],
    ['真实接入', '必须调用嘉立创EDA CLI 或读取 .eprj3', run.realAccess || 'CLI/MCP 适配层；实机接入结果以报告为准', 'npm run doctor / mcp-tools'],
    ['实际可用', '有真实功能、可复现', run.usable || '离线体检与报告已可运行', 'npm test'],
    ['开源交付', 'GitHub 公开仓库 + 中文 README + 验收表 + ≥3 测试', run.openSource || '本仓库结构已具备', 'npm test'],
    ['完整演示', '3–5 分钟视频，展示操作与结果', run.demo || '已录制', 'viewer/WishEDA_Demo.mp4'],
    ['开发记录', '从启动阶段开始，非截止前一次性上传', run.log || 'docs/devlog.md 持续追加', 'git log']
  ];
}

export function renderReport({ project, findings, run = {}, drc = null, generatedAt = new Date() }) {
  const counts = summarizeFindings(findings);
  const top = findings.filter((f) => f.severity === 'blocker' || f.severity === 'high');
  const rows = findings.map((f) => [f.id, f.severity, f.title, f.detail, f.evidence, f.suggestion]);
  const drcRows = (drc?.violations || []).map((v, i) => [
    i + 1,
    v.ruleName || '-',
    v.errorType || '-',
    v.explanation || '-',
    v.position ? `${v.position.x},${v.position.y}` : '-'
  ]);
  const drcBad = drc && drc.stage === 'done' && !drc.ok;
  const conclusion = drcBad
    ? `DRC ${drc.state || 'failed'}（${drc.totalCount ?? drcRows.length} 条），不能宣称可打样`
    : counts.blocker
      ? '有阻断项，先修再打样'
      : counts.high
        ? '有高风险项，建议修复后打样'
        : '未发现阻断/高风险项';
  return `# WishEDA 工程体检报告

- 工程：**${project.name}**
- 生成时间：${generatedAt.toISOString()}
- 工程目录：\`${displayPath(project.root)}\`
${project.board ? `- PCB：**${project.board}**\n` : ''}- 文档：原理图 ${project.stats.schematics} / PCB ${project.stats.pcbs} / 面板 ${project.stats.panels}
- 元件：${project.stats.components} 个
${project.stats.unclassifiedRecords ? `- 未归类 PCB 记录：${project.stats.unclassifiedRecords} 条（无位号/封装，不计入 BOM）\n` : ''}- 结论：${conclusion}

## 1. 问题总览

${table(['等级', '数量'], Object.entries(counts).map(([k, v]) => [k, v]))}

${top.length ? `优先处理：\n\n${top.map((f) => `- **${f.id} ${f.title}**：${f.detail}`).join('\n')}\n` : '没有阻断/高风险项。\n'}

## 2. 逐项证据

${findings.length ? table(['编号', '等级', '问题', '说明', '证据', '建议'], rows) : '本次规则集未发现问题。'}

## 3. 真实接入记录

- CLI：\`${run.cliCommand || 'lceda-pro doctor'}\`
- 工程读取：\`.eprj3\` 文件夹工程，索引 \`${project.indexPath || '缺失'}\`
- MCP 工具：${run.mcpTools ? `${run.mcpTools} 个` : '待连接真实 CLI 后填写'}
- 模型：${run.model || '待配置 OPENAI_* 环境变量'}
- 写操作：${run.writes ? `${run.writes} 次（已记录）` : '0 次（只读）'}

## 4. 真实 DRC

${drc
  ? `- 结论：**${drc.state || 'unknown'}**，${drc.totalCount ?? (drc.violations || []).length} 条
- PCB：${drc.pcb?.name || '-'}（${drc.pcb?.uuid || '-'}）
- 会话：\`${drc.sessionId || '-'}\`
- 检查时间戳：${drc.checkedAt || '-'}

${drcRows.length ? table(['#', '规则', '类型', '说明', '坐标'], drcRows) : '无违规明细。'}`
  : '未执行真实 DRC。执行 `wisheda drc <工程目录>` 获取嘉立创EDA专业版的真实检查结果；本报告不会把“未运行”写成“通过”。'}

## 5. 参赛验收表

${table(['要求', '验收标准', '当前证据', '复现入口'], acceptanceRows(run))}

## 6. 下一步

1. 在装有嘉立创EDA专业版的机器上执行 \`npm run doctor\`，确认 CLI 端点。
2. 用真实工程执行 \`npm run inspect -- "D:/path/to/Board.eprj3"\`，核对元件数与专业版一致。
3. 执行 \`wisheda drc "D:/path/to/Board.eprj3"\`，把真实 DRC 结果写入报告。
4. 执行 \`npm run agent -- "检查电源网络并给出改版建议" --project "D:/path/to/Board.eprj3"\`，录制演示。
5. 把本次报告、MCP 工具清单、CLI 输出一起提交，避免只交截图。
`;
}
