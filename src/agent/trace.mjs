import fs from 'node:fs';
import path from 'node:path';

export class Trace {
  constructor(file) {
    this.file = file;
    this.startedAt = new Date().toISOString();
    this.rows = [];
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  step(row) {
    const item = { ts: new Date().toISOString(), ...row };
    this.rows.push(item);
    try { fs.appendFileSync(this.file, JSON.stringify(item) + '\n', 'utf8'); } catch (_e) {}
    return item;
  }

  finish(result = {}) {
    const item = { ts: new Date().toISOString(), type: 'finish', startedAt: this.startedAt, ...result };
    try { fs.appendFileSync(this.file, JSON.stringify(item) + '\n', 'utf8'); } catch (_e) {}
    return item;
  }
}
