import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { McpStdioClient } from './mcp-client.mjs';

const execFileP = promisify(execFile);

function clean(s) {
  return String(s || '').replace(/\r/g, '').trim();
}

export function parseJsonLoose(text) {
  const s = clean(text);
  if (!s) return null;
  try { return JSON.parse(s); } catch (_e) {}
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch (_e) {}
  }
  return null;
}

export function resolveProjectFile(projectPath) {
  const p = path.resolve(projectPath);
  if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
    const index = fs.readdirSync(p).find((f) => f.toLowerCase().endsWith('.eprj3'));
    if (index) return path.join(p, index);
  }
  return p;
}

export async function findSessionForProject(cli, projectPath) {
  const list = await cli.listSessions();
  const base = path.basename(path.resolve(projectPath)).toLowerCase();
  const target = path.resolve(resolveProjectFile(projectPath)).replace(/\\/g, '/').toLowerCase();
  const matches = (list.sessions || []).filter((s) => {
    const p = String(s.path || '').replace(/\\/g, '/').toLowerCase();
    const t = String(s.title || '').toLowerCase();
    return p === target || t.includes(base);
  });
  // 一个工程可能积累多条已关闭的会话；优先复用仍然存活的，避免 invoke 打到 closed session。
  return matches.find((s) => s.status === 'alive') || matches[0] || null;
}

export class LcedaCli {
  constructor(bin = 'lceda-pro', opts = {}) {
    this.bin = bin;
    this.binArgs = Array.isArray(opts.binArgs) ? opts.binArgs : [];
    this.cwd = opts.cwd || process.cwd();
    this.timeoutMs = opts.timeoutMs || 30000;
  }

  async run(args, opts = {}) {
    try {
      const r = await execFileP(this.bin, [...this.binArgs, ...args], {
        cwd: this.cwd,
        timeout: opts.timeoutMs ?? this.timeoutMs,
        windowsHide: true,
        maxBuffer: 16 * 1024 * 1024,
        env: process.env
      });
      return { ok: true, code: 0, stdout: clean(r.stdout), stderr: clean(r.stderr), json: parseJsonLoose(r.stdout) };
    } catch (e) {
      return {
        ok: false,
        code: e.code ?? -1,
        stdout: clean(e.stdout),
        stderr: clean(e.stderr || e.message),
        json: parseJsonLoose(e.stdout)
      };
    }
  }

  async doctor() {
    const r = await this.run(['doctor'], { timeoutMs: 15000 });
    const value = r.json?.value || r.json || {};
    // 只有 CLI 真正执行成功，且返回 connected=true，才算连上。
    // 不能把空对象/ENOENT 当成“未明确否认连接”，否则第一次安装就会误报。
    const connected = r.ok === true && r.json != null && value.connected === true;
    return {
      ...r,
      bin: this.bin,
      value,
      endpoint: value.endpoint || null,
      connected,
      bridgeVersion: value.bridgeVersion || null,
      ok: r.ok && connected
    };
  }

  async help() {
    return this.run(['--help'], { timeoutMs: 15000 });
  }

  async openProject(projectPath, opts = {}) {
    const target = resolveProjectFile(projectPath);
    const args = ['open', '--path', target];
    if (opts.headless !== false) args.push('--headless', 'true');
    return this.run(args, { timeoutMs: opts.timeoutMs || 60000 });
  }

  async listSessions() {
    const r = await this.run(['session', 'list'], { timeoutMs: 30000 });
    return { ok: r.ok, sessions: r.json?.value || [], raw: r };
  }

  async invoke(sessionId, code, opts = {}) {
    return this.run([
      'invoke',
      '--session', String(sessionId),
      '--ext-uuid', opts.extUuid || 'eda',
      '--code', String(code),
      '--timeout', String(opts.timeoutMs || 180000)
    ], { timeoutMs: opts.timeoutMs || 180000 });
  }

  startMcp() {
    return new McpStdioClient(this.bin, ['--mcp', 'stdio'], {
      cwd: this.cwd,
      timeoutMs: this.timeoutMs,
      onNotification: (msg) => {
        if (msg.method && msg.method !== 'notifications/initialized') {
          process.stderr.write(`[mcp] ${msg.method}\n`);
        }
      }
    });
  }
}
