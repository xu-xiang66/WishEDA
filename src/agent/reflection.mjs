import fs from 'node:fs';
import path from 'node:path';

export const REFLECTION_SCHEMA = 'wisheda.reflection.v1';
export const POLICY_SCHEMA = 'wisheda.tool-policy.v1';

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function round(value, digits = 4) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const p = 10 ** digits;
  return Math.round(n * p) / p;
}

/** 把一次工具调用压成一个稳定的动作键；lceda-pro.call 要带上具体命令路径。 */
export function actionKey(name, args = {}) {
  const base = String(name || '').trim();
  if (!base) return 'unknown';
  if (base === 'lceda-pro.call') {
    const p = String(args?.path || '').trim();
    if (p === 'invoke') {
      // invoke 里可能串多个 EDA 方法；用最后一个 eda.xxx.yyy 作为主动作，避免所有调用都落成 invoke。
      const code = String(args?.input?.code || '');
      const re = /\beda\.([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)\s*\(/g;
      let last = '';
      let m;
      while ((m = re.exec(code)) !== null) last = m[1];
      return `${base}:${p}${last ? `:${last}` : ''}`;
    }
    return p ? `${base}:${p}` : base;
  }
  return base;
}

export function projectScopedKey(projectName, action) {
  return `${String(projectName || 'project')}|${String(action || 'unknown')}`;
}

export function projectActionKey(projectName, name, args = {}) {
  return projectScopedKey(projectName, actionKey(name, args));
}

function parseJsonl(file) {
  if (!file || !fs.existsSync(file)) return [];
  const out = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const s = line.trim();
    if (!s) continue;
    try {
      const row = JSON.parse(s);
      if (row && typeof row === 'object') out.push(row);
    } catch (_e) {
      // 单行损坏不影响其余账本。
    }
  }
  return out;
}

/** 读取单个 .jsonl，或读取目录下所有 .jsonl（按文件名排序）。 */
export function readReflection(target) {
  if (!target) return [];
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) return [];
  const stat = fs.statSync(abs);
  if (stat.isFile()) return parseJsonl(abs).filter((row) => row.schema === REFLECTION_SCHEMA);
  if (!stat.isDirectory()) return [];
  const files = fs.readdirSync(abs)
    .filter((f) => f.toLowerCase().endsWith('.jsonl'))
    .sort()
    .map((f) => path.join(abs, f));
  return files.flatMap((f) => parseJsonl(f).filter((row) => row.schema === REFLECTION_SCHEMA));
}

export class ReflectionLedger {
  constructor(file = null) {
    this.file = file ? path.resolve(file) : null;
    this.rows = this.file ? parseJsonl(this.file) : [];
  }

  record(row = {}) {
    const item = {
      schema: REFLECTION_SCHEMA,
      ts: new Date().toISOString(),
      ...row
    };
    this.rows.push(item);
    if (this.file) {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.appendFileSync(this.file, JSON.stringify(item) + '\n', 'utf8');
    }
    return item;
  }

  summary() {
    return summarizeReflection(this.rows);
  }
}

function bucketOf(p) {
  if (p < 0.2) return '0.0-0.2';
  if (p < 0.4) return '0.2-0.4';
  if (p < 0.6) return '0.4-0.6';
  if (p < 0.8) return '0.6-0.8';
  return '0.8-1.0';
}

/**
 * 这是“反思账本”的可计算摘要，不是 AGI 总分。
 * - brierSkill > 0：预测比“只猜历史基础成功率”更好。
 * - reflectionRate：失败后下一次同动作是否降预测或转成功。
 * - verifiedPerSecond：已执行调用数/耗时，作为能量效率的代理。
 */
export function summarizeReflection(rows = []) {
  const all = Array.isArray(rows) ? rows.filter((r) => r && typeof r === 'object') : [];
  const executed = all
    .filter((r) => r.executed !== false && r.observed != null)
    .map((r) => ({ ...r, observed: typeof r.observed === 'boolean' ? (r.observed ? 1 : 0) : r.observed }))
    .filter((r) => r.observed === 0 || r.observed === 1);
  const n = executed.length;
  const successes = executed.filter((r) => r.observed === 1).length;
  const failures = executed.filter((r) => r.observed === 0).length;
  const baseRate = n ? successes / n : 0;
  const meanPredicted = n
    ? executed.reduce((s, r) => s + num(r.predictedP, 0.5), 0) / n
    : null;
  const brier = n
    ? executed.reduce((s, r) => {
      const d = num(r.predictedP, 0.5) - (r.observed === 1 ? 1 : 0);
      return s + d * d;
    }, 0) / n
    : null;
  const baselineBrier = n
    ? executed.reduce((s, r) => {
      const d = baseRate - (r.observed === 1 ? 1 : 0);
      return s + d * d;
    }, 0) / n
    : null;
  const brierSkill = (brier != null && baselineBrier != null && baselineBrier > 0)
    ? clamp(1 - brier / baselineBrier, -1, 1)
    : 0;

  let correctedFailures = 0;
  for (let i = 0; i < executed.length; i += 1) {
    const row = executed[i];
    if (row.observed !== 0) continue;
    const next = executed.slice(i + 1).find((r) => r.action === row.action || r.key === row.key);
    if (!next) continue;
    const lowerPrediction = num(next.predictedP, 0.5) < num(row.predictedP, 0.5) - 0.01;
    if (next.observed === 1 || lowerPrediction) correctedFailures += 1;
  }

  const totalCostMs = all.reduce((s, r) => s + Math.max(0, num(r.costMs, 0)), 0);
  const denied = all.filter((r) => r.executed === false && r.denied === true).length;
  const blocked = all.filter((r) => r.blocked === true).length;

  const buckets = new Map();
  for (const r of executed) {
    const b = bucketOf(num(r.predictedP, 0.5));
    const cur = buckets.get(b) || { bucket: b, samples: 0, predictedSum: 0, observedSum: 0 };
    cur.samples += 1;
    cur.predictedSum += num(r.predictedP, 0.5);
    cur.observedSum += r.observed === 1 ? 1 : 0;
    buckets.set(b, cur);
  }
  const calibration = [...buckets.values()].map((b) => ({
    bucket: b.bucket,
    samples: b.samples,
    meanPredicted: round(b.predictedSum / b.samples),
    observedRate: round(b.observedSum / b.samples)
  }));

  const actions = new Map();
  for (const r of executed) {
    const key = r.action || r.key || 'unknown';
    const cur = actions.get(key) || { action: key, calls: 0, successes: 0, totalMs: 0 };
    cur.calls += 1;
    cur.successes += r.observed === 1 ? 1 : 0;
    cur.totalMs += Math.max(0, num(r.costMs, 0));
    actions.set(key, cur);
  }
  const byAction = [...actions.values()]
    .map((a) => ({
      action: a.action,
      calls: a.calls,
      successes: a.successes,
      successRate: round(a.successes / a.calls),
      meanCostMs: round(a.totalMs / a.calls, 1)
    }))
    .sort((a, b) => b.calls - a.calls || a.action.localeCompare(b.action));

  return {
    schema: REFLECTION_SCHEMA,
    samples: n,
    successes,
    failures,
    baseRate: round(baseRate),
    meanPredicted: meanPredicted == null ? null : round(meanPredicted),
    brier: brier == null ? null : round(brier),
    baselineBrier: baselineBrier == null ? null : round(baselineBrier),
    brierSkill: round(brierSkill),
    reflectionRate: failures ? round(correctedFailures / failures) : null,
    correctedFailures,
    totalCostMs: Math.round(totalCostMs),
    verifiedPerSecond: totalCostMs > 0 ? round(n / (totalCostMs / 1000), 3) : null,
    denied,
    blocked,
    calibration,
    byAction
  };
}

export class ToolPolicy {
  constructor(file = null) {
    this.file = file ? path.resolve(file) : null;
    this.state = { schema: POLICY_SCHEMA, updatedAt: null, tools: {} };
    this.load();
  }

  load() {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (raw && typeof raw === 'object' && raw.tools && typeof raw.tools === 'object') {
        this.state = {
          schema: POLICY_SCHEMA,
          updatedAt: raw.updatedAt || null,
          tools: raw.tools
        };
      }
    } catch (_e) {
      // 损坏的策略文件不阻塞任务；从空先验开始。
    }
  }

  save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    this.state.updatedAt = new Date().toISOString();
    fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2), 'utf8');
  }

  entry(key) {
    if (!this.state.tools[key]) {
      this.state.tools[key] = {
        calls: 0,
        successes: 0,
        totalMs: 0,
        lastOk: null,
        updatedAt: null
      };
    }
    return this.state.tools[key];
  }

  predict(key) {
    const e = this.state.tools[key];
    if (!e) return 0.5;
    return round((num(e.successes, 0) + 1) / (num(e.calls, 0) + 2));
  }

  /** UCB：成功率先验 + 探索奖励；c 越大越愿意试不熟的动作。 */
  score(key, totalCalls = null, c = 1.2) {
    const e = this.state.tools[key];
    const n = Math.max(0, num(e?.calls, 0));
    const total = totalCalls == null
      ? Object.values(this.state.tools).reduce((s, v) => s + Math.max(0, num(v.calls, 0)), 0)
      : Math.max(0, num(totalCalls, 0));
    const p = (num(e?.successes, 0) + 1) / (n + 2);
    return round(p + c * Math.sqrt(Math.log(Math.max(1, total) + 1) / (n + 1)));
  }

  record(key, { ok = false, ms = 0 } = {}) {
    const e = this.entry(key);
    e.calls = Math.max(0, num(e.calls, 0)) + 1;
    if (ok) e.successes = Math.max(0, num(e.successes, 0)) + 1;
    e.totalMs = Math.max(0, num(e.totalMs, 0)) + Math.max(0, num(ms, 0));
    e.lastOk = Boolean(ok);
    e.updatedAt = new Date().toISOString();
    this.save();
    return e;
  }

  rank(keys = []) {
    const list = Array.isArray(keys) ? keys.filter(Boolean) : [];
    const total = list.reduce((s, k) => s + Math.max(0, num(this.state.tools[k]?.calls, 0)), 0);
    return list.map((key) => ({
      key,
      score: this.score(key, total),
      predicted: this.predict(key),
      calls: Math.max(0, num(this.state.tools[key]?.calls, 0))
    })).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  }

  /** 给系统提示的短先验；只列同一工程下真实跑过的动作。 */
  brief(projectName, limit = 8) {
    const prefix = `${String(projectName || 'project')}|`;
    const rows = Object.entries(this.state.tools)
      .filter(([key]) => key.startsWith(prefix) && num(this.state.tools[key]?.calls, 0) > 0)
      .map(([key, e]) => ({
        action: key.slice(prefix.length),
        calls: num(e.calls, 0),
        successes: num(e.successes, 0),
        meanMs: num(e.calls, 0) > 0 ? Math.round(num(e.totalMs, 0) / num(e.calls, 0)) : 0
      }))
      .sort((a, b) => b.calls - a.calls || a.action.localeCompare(b.action))
      .slice(0, limit);
    if (!rows.length) return '';
    return rows.map((r) => `- ${r.action}: ${r.successes}/${r.calls}，平均 ${r.meanMs}ms`).join('\n');
  }

  snapshot() {
    return {
      schema: POLICY_SCHEMA,
      updatedAt: this.state.updatedAt,
      tools: Object.fromEntries(Object.entries(this.state.tools).map(([k, e]) => [
        k,
        {
          calls: num(e.calls, 0),
          successes: num(e.successes, 0),
          successRate: num(e.calls, 0) > 0 ? round(num(e.successes, 0) / num(e.calls, 0)) : null,
          meanCostMs: num(e.calls, 0) > 0 ? round(num(e.totalMs, 0) / num(e.calls, 0), 1) : null
        }
      ]))
    };
  }
}
