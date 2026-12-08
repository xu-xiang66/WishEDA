import { spawn } from 'node:child_process';

export class McpStdioClient {
  constructor(command, args = [], opts = {}) {
    this.command = command;
    this.args = args;
    this.cwd = opts.cwd || process.cwd();
    this.env = opts.env || process.env;
    this.timeoutMs = opts.timeoutMs || 60000;
    this.child = null;
    this.buffer = Buffer.alloc(0);
    this.pending = new Map();
    this.nextId = 0;
    this.stderr = '';
    this.closed = false;
    this.startError = null;
    this.onNotification = opts.onNotification || (() => {});
  }

  async start() {
    if (this.child) return this;
    try {
      this.child = spawn(this.command, this.args, {
        cwd: this.cwd,
        env: this.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
    } catch (e) {
      this.startError = e;
      throw new Error(`MCP 进程启动失败：${e?.message || e}`);
    }
    this.child.on('error', (e) => {
      this.closed = true;
      this.startError = e;
      const error = new Error(`MCP 进程启动失败：${e?.message || e}`);
      for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(error); }
      this.pending.clear();
    });
    this.child.stdout.on('data', (chunk) => this._ingest(chunk));
    this.child.stderr.on('data', (chunk) => { this.stderr = (this.stderr + String(chunk)).slice(-4000); });
    this.child.on('exit', (code, signal) => {
      this.closed = true;
      const error = new Error(`MCP 进程退出 code=${code} signal=${signal || ''} ${this.stderr.slice(-300)}`);
      for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(error); }
      this.pending.clear();
    });
    try {
      await this.request('initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'wisheda', version: '0.1.0' }
      }, Math.min(this.timeoutMs, 20000));
      this.notify('notifications/initialized', {});
    } catch (e) {
      this.close();
      throw e;
    }
    return this;
  }

  notify(method, params = {}) {
    if (!this.child || this.closed) return;
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  request(method, params = {}, timeoutMs = this.timeoutMs) {
    if (this.startError) return Promise.reject(new Error(`MCP 进程启动失败：${this.startError?.message || this.startError}`));
    if (!this.child || this.closed) return Promise.reject(new Error('MCP 未启动'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP 超时：${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e);
      }
    });
  }

  _ingest(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      if (!this.buffer.length) return;
      const head = this.buffer.subarray(0, Math.min(32, this.buffer.length)).toString('latin1');
      if (head.toLowerCase().startsWith('content-length:')) {
        const headerEnd = this.buffer.indexOf('\r\n\r\n');
        if (headerEnd < 0) return;
        const header = this.buffer.subarray(0, headerEnd).toString('latin1');
        const m = /Content-Length:\s*(\d+)/i.exec(header);
        if (!m) { this.buffer = this.buffer.subarray(headerEnd + 4); continue; }
        const len = Number(m[1]);
        const start = headerEnd + 4;
        if (this.buffer.length < start + len) return;
        const body = this.buffer.subarray(start, start + len).toString('utf8');
        this.buffer = this.buffer.subarray(start + len);
        this._message(body);
        continue;
      }
      const nl = this.buffer.indexOf(10);
      if (nl < 0) return;
      const line = this.buffer.subarray(0, nl).toString('utf8').trim();
      this.buffer = this.buffer.subarray(nl + 1);
      if (line) this._message(line);
    }
  }

  _message(text) {
    let msg;
    try { msg = JSON.parse(text); } catch (_e) { return; }
    if (msg.id != null && this.pending.has(msg.id)) {
      const p = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error.message || 'MCP error'));
      else p.resolve(msg.result);
      return;
    }
    if (msg.method) this.onNotification(msg);
  }

  async listTools() {
    const r = await this.request('tools/list', {}, 20000);
    return Array.isArray(r?.tools) ? r.tools : [];
  }

  async callTool(name, args = {}, timeoutMs = 180000) {
    return this.request('tools/call', { name, arguments: args }, timeoutMs);
  }

  close() {
    this.closed = true;
    try { this.child?.kill(); } catch (_e) {}
  }
}
