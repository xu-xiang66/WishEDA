import fs from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import {
  startWish,
  loadWishSession,
  answerWish,
  planWish,
  packageWish
} from '../open/wish.mjs';
import { buildHandoffPackage } from '../handoff/package.mjs';

const SESSION_RE = /^[\p{L}\p{N}._-]+$/u;
const TEXT_EXT = new Set(['.md', '.csv', '.json', '.txt', '.html', '.obj', '.mtl', '.stl', '.py', '.ipc']);

function safeSessionId(value) {
  const id = String(value || '').trim();
  if (!SESSION_RE.test(id) || id === '.' || id === '..' || id.includes('..')) throw new Error('非法会话 ID。');
  return id;
}

function workRoot(rootDir) {
  const dir = path.resolve(rootDir, 'work');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sessionPath(rootDir, sessionId) {
  return path.join(workRoot(rootDir), safeSessionId(sessionId));
}

function publicSession(session) {
  if (!session) return null;
  return {
    id: session.id,
    goal: session.goal,
    stage: session.stage,
    planStale: Boolean(session.planStale),
    classification: session.classification,
    questions: session.questions || [],
    answers: session.answers || {},
    decisions: session.decisions || [],
    nextAction: session.nextAction || '',
    error: session.error || null,
    planSummary: session.planSummary || null,
    assessmentSummary: session.assessmentSummary || null,
    discoverySummary: session.discoverySummary || null,
    artifacts: session.artifacts || {},
    supersededArtifacts: session.supersededArtifacts || {}
  };
}

function publicResult(result) {
  return {
    ok: Boolean(result.ok),
    stage: result.stage,
    changed: result.changed,
    session: publicSession(result.session),
    summary: result.summary || null,
    artifacts: result.artifacts || null,
    error: result.error || null,
    message: result.message || null
  };
}

function slug(goal) {
  const s = String(goal || '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return s || 'wish';
}

export function startGuideWish(rootDir, { goal } = {}) {
  const text = String(goal || '').trim();
  if (!text) return { ok: false, error: { code: 'NO_GOAL', message: '请先填写你想做的物件。' } };
  const id = `${slug(text)}-${Date.now().toString(36)}`;
  const outDir = path.join(workRoot(rootDir), id);
  const result = startWish({ goal: text, outDir });
  if (!result.ok) return { ok: false, error: result.error, session: publicSession(result.session) };
  return {
    ok: true,
    sessionId: id,
    session: publicSession(result.session),
    summary: result.summary,
    questions: result.session.questions
  };
}

export function answerGuideWish(rootDir, { sessionId, answers, acceptDefaults = false } = {}) {
  const result = answerWish({
    sessionDir: sessionPath(rootDir, sessionId),
    answers: answers || {},
    acceptDefaults: Boolean(acceptDefaults)
  });
  return { ...publicResult(result), sessionId: safeSessionId(sessionId) };
}

export function planGuideWish(rootDir, { sessionId } = {}) {
  const result = planWish({ sessionDir: sessionPath(rootDir, sessionId) });
  return { ...publicResult(result), sessionId: safeSessionId(sessionId) };
}

function zipDirectory(dir) {
  const entries = {};
  const walk = (current, prefix = '') => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const abs = path.join(current, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(abs, rel);
      } else if (entry.isFile()) {
        entries[rel] = new Uint8Array(fs.readFileSync(abs));
      }
    }
  };
  walk(dir);
  return Buffer.from(zipSync(entries, { level: 6 }));
}

export async function packageGuideWish(rootDir, { sessionId, confirmSubmit = false } = {}) {
  const id = safeSessionId(sessionId);
  const dir = sessionPath(rootDir, id);
  const outDir = path.join(dir, 'handoff');
  const result = await packageWish({ sessionDir: dir, outDir, confirmSubmit: Boolean(confirmSubmit) });
  if (!result || result.error?.code === 'PACKAGE_DOMAIN_NOT_READY') {
    return { ...result, sessionId: id };
  }
  const zipPath = path.join(dir, 'WishEDA-handoff.zip');
  if (fs.existsSync(result.packageDir)) fs.writeFileSync(zipPath, zipDirectory(result.packageDir));
  return {
    ...result,
    sessionId: id,
    downloadUrl: fs.existsSync(zipPath) ? `/api/wish/download?session=${encodeURIComponent(id)}` : null,
    previewUrl: fs.existsSync(path.join(result.packageDir, 'assembly', 'assembly-manual.html'))
      ? `/api/wish/file?session=${encodeURIComponent(id)}&path=assembly/assembly-manual.html`
      : null
  };
}

export async function packageShowcase(rootDir, { confirmSubmit = false } = {}) {
  const outDir = path.join(workRoot(rootDir), 'showcase', 'handoff');
  const result = await buildHandoffPackage({
    source: 'product',
    productDir: rootDir,
    outDir,
    confirmSubmit: Boolean(confirmSubmit)
  });
  const zipPath = path.join(workRoot(rootDir), 'showcase', 'WishEDA-showcase.zip');
  if (fs.existsSync(outDir)) fs.writeFileSync(zipPath, zipDirectory(outDir));
  return {
    ...result,
    sessionId: 'showcase',
    downloadUrl: fs.existsSync(zipPath) ? '/api/showcase/download' : null,
    previewUrl: fs.existsSync(path.join(outDir, 'assembly', 'assembly-manual.html'))
      ? '/api/showcase/file?path=assembly/assembly-manual.html'
      : null
  };
}

export function resolveGuideFile(rootDir, { sessionId, filePath } = {}) {
  const id = safeSessionId(sessionId);
  const base = path.join(sessionPath(rootDir, id), 'handoff');
  const target = path.resolve(base, '.' + (String(filePath || '').startsWith('/') ? '' : '/') + String(filePath || ''));
  if (target !== base && !target.startsWith(base + path.sep)) throw new Error('拒绝越界文件路径。');
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error('文件不存在。');
  return target;
}

export function resolveShowcaseFile(rootDir, { filePath } = {}) {
  const base = path.join(workRoot(rootDir), 'showcase', 'handoff');
  const target = path.resolve(base, '.' + (String(filePath || '').startsWith('/') ? '' : '/') + String(filePath || ''));
  if (target !== base && !target.startsWith(base + path.sep)) throw new Error('拒绝越界文件路径。');
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) throw new Error('文件不存在。');
  return target;
}

export function sessionSnapshot(rootDir, { sessionId } = {}) {
  const loaded = loadWishSession({ sessionDir: sessionPath(rootDir, sessionId) });
  if (!loaded.ok) return loaded;
  return { ...loaded, session: publicSession(loaded.session), sessionId: safeSessionId(sessionId) };
}

export function downloadPathForSession(rootDir, { sessionId } = {}) {
  const id = safeSessionId(sessionId);
  return path.join(sessionPath(rootDir, id), 'WishEDA-handoff.zip');
}

export function downloadPathForShowcase(rootDir) {
  return path.join(workRoot(rootDir), 'showcase', 'WishEDA-showcase.zip');
}

export function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.md' || ext === '.csv' || ext === '.txt' || ext === '.obj' || ext === '.mtl') return 'text/plain; charset=utf-8';
  if (ext === '.stl') return 'model/stl';
  if (ext === '.zip') return 'application/zip';
  if (TEXT_EXT.has(ext)) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

export function appendGuideEvent(rootDir, { event = '', detail = null } = {}) {
  const file = path.join(workRoot(rootDir), 'novice-events.jsonl');
  const row = {
    at: new Date().toISOString(),
    event: String(event || '').slice(0, 80),
    detail: detail && typeof detail === 'object' ? detail : (detail == null ? null : String(detail).slice(0, 500))
  };
  fs.appendFileSync(file, JSON.stringify(row) + '\n', 'utf8');
  return { ok: true, file: 'work/novice-events.jsonl' };
}

