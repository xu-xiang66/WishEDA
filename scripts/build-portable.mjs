/**
 * 构建 v0.9.1 发布包：
 * - Source.zip：源码 + 文档 + 安装脚本（不含 node_modules / dist / work）
 * - Portable.zip：源码 + 文档 + 安装脚本 + 运行时依赖（fflate / manifold-3d），供新手直接安装
 *
 * 运行：node scripts/build-portable.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { zipSync } from 'fflate';

const ROOT = path.resolve('.');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = pkg.version;
const DIST = path.join(ROOT, 'dist');
const OUT_SOURCE = path.join(DIST, `WishEDA_v${VERSION}_Source.zip`);
const OUT_PORTABLE = path.join(DIST, `WishEDA_v${VERSION}_Portable.zip`);
const OUT_MANIFEST = path.join(DIST, `release-v${VERSION}.json`);

const EXCLUDE_DIRS = new Set(['.git', 'dist', 'reports', 'node_modules', 'work', '.wisheda', '.staging', '.cache', '.github', 'real-board']);
const EXCLUDE_FILES = new Set(['.DS_Store', 'Thumbs.db', '.env', '.env.local']);
const EXCLUDE_EXT = new Set(['.mp4']);

function walk(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (EXCLUDE_FILES.has(entry.name)) continue;
    if (entry.name.startsWith('.env.') && entry.name !== '.env.example') continue;
    if (entry.isDirectory()) {
      if (EXCLUDE_DIRS.has(entry.name)) continue;
      out.push(...walk(path.join(dir, entry.name), prefix ? `${prefix}/${entry.name}` : entry.name));
    } else if (entry.isFile()) {
      if (EXCLUDE_EXT.has(path.extname(entry.name).toLowerCase())) continue;
      if (/^WishEDA_v\d.*\.zip$/i.test(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      out.push({ rel, abs: path.join(dir, entry.name) });
    }
  }
  return out;
}

function addEntries(entries, files) {
  for (const file of files) {
    entries[file.rel] = new Uint8Array(fs.readFileSync(file.abs));
  }
}

function runtimeDeps() {
  const dirs = ['node_modules/fflate', 'node_modules/manifold-3d'];
  const out = [];
  for (const rel of dirs) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) throw new Error(`缺少运行时依赖：${rel}，请先 npm ci`);
    out.push(...walk(abs, rel));
  }
  return out;
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
}

function build(kind) {
  const files = walk(ROOT);
  const evidence = path.join(ROOT, 'reports', 'eda-placement.json');
  if (fs.existsSync(evidence)) {
    files.push({ rel: 'reports/eda-placement.json', abs: evidence });
  }
  if (kind === 'portable') files.push(...runtimeDeps());
  const entries = {};
  addEntries(entries, files);
  // 安装包根目录放一份新手入口，解压后先看这个。
  entries['START-HERE.md'] = new TextEncoder().encode(
    `# WishEDA v${VERSION}\n\n` +
    `1. 解压本包。\n` +
    `2. 右键 installer/install.ps1 → 使用 PowerShell 运行。\n` +
    `3. 双击桌面 WishEDA 快捷方式。\n\n` +
    `第一次：欢迎页 → 选填 API → 打招呼 → 60 秒导览 → 说目标。\n\n` +
    `详细步骤见 installer/README-安装.md。\n`
  );
  const zipped = zipSync(entries, { level: kind === 'portable' ? 6 : 9 });
  const out = kind === 'portable' ? OUT_PORTABLE : OUT_SOURCE;
  fs.writeFileSync(out, Buffer.from(zipped));
  return { file: out, size: fs.statSync(out).size, sha256: sha256(out) };
}

fs.mkdirSync(DIST, { recursive: true });
const source = build('source');
const portable = build('portable');
const manifest = {
  schema: 'wisheda.release.v1',
  version: VERSION,
  builtAt: new Date().toISOString(),
  source,
  portable,
  runtimeDeps: ['fflate@0.8.4', 'manifold-3d@3.5.5'],
  note: 'Portable 包内置运行依赖，但仍需要本机 Node.js 20+；不含 API Key、.wisheda、work、dist、reports。'
};
fs.writeFileSync(OUT_MANIFEST, JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest, null, 2));

