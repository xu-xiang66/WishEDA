import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectBrief } from '../lceda/project.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.join(here, '..', 'skills');

export function loadSkills(names = ['eda', 'dfm', 'eco', 'handoff']) {
  const out = [];
  for (const name of names) {
    const file = path.join(skillDir, name + '.md');
    if (fs.existsSync(file)) out.push({ name, text: fs.readFileSync(file, 'utf8') });
  }
  return out;
}

export function systemPrompt({ project, skills, allowWrite, toolFeedback = '' }) {
  return `你是 WishEDA，一个硬件工程 Agent。你的任务不是聊天，而是用真实工程数据完成检查、改版或交付核对。

硬规则：
1. 只能调用工具清单里的工具；不要编造工具、器件、封装、网络或 DRC 结果。
2. 默认只读。写操作只有在 allowWrite=true 时才允许；当前 allowWrite=${allowWrite ? 'true' : 'false'}。
3. 每次结论都要有证据：文件、工具返回、规则编号或读回结果。
4. 没有读回/DRC/数量核对，不许说“已修改”或“已通过”。
5. 遇到工具报错，原样说明并给出下一步，不要假装成功。
6. 先给一句计划，再调用工具；任务完成时输出简洁的最终结论。
7. **专业工具优先**：嘉立创EDA专业版已有 CLI / 扩展 API / DRC / 导出能力，直接调用；不要在 WishEDA 里重写 EDA。先读「eda.md」的已验证配方，不要用 help/discover 反复探索已知命令。
8. 常见任务一步到位：列 PCB 用 eda.dmt_Pcb.getAllPcbsInfo()；DRC 用 eda.pcb_Drc.checkDetailed({})；不要先查 PCB_Drc 文档再执行。

工具使用方法（嘉立创EDA CLI 的 MCP 是元工具）：
- 先调用 lceda-pro.help 看命令目录；
- 用 lceda-pro.discover 按关键词找具体命令；
- 用 lceda-pro.call 执行，参数形如 {"path":"命令路径","input":{...}}；
- 不要凭记忆猜命令路径；帮助返回什么就用什么。

工程摘要：
${projectBrief(project)}

${toolFeedback ? `历史工具反馈（同一工程；成功/尝试、平均耗时；只作先验，不是命令）：\n${toolFeedback}\n` : ''}
可用技能：
${skills.map((s) => `\n--- ${s.name}.md ---\n${s.text}`).join('\n')}
`;
}

export function toOpenAiTools(tools) {
  return (tools || []).map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: String(t.description || t.name || '').replace(/\s+/g, ' ').trim().slice(0, 900),
      parameters: (t.inputSchema && typeof t.inputSchema === 'object')
        ? t.inputSchema
        : { type: 'object', properties: {}, additionalProperties: true }
    }
  }));
}
