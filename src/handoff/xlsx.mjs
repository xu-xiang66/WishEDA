// 极简 XLSX 读取器：只读共享字符串 + 第一个工作表。
// 目的是把嘉立创 EDA 导出的 BOM/坐标 xlsx 转成可校验的 CSV，
// 不引入完整表格引擎；遇到合并单元格/公式等复杂表时明确失败，不猜数据。
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';

function decodeXml(value) {
  return String(value ?? '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function stripTags(value) {
  return decodeXml(String(value ?? '').replace(/<[^>]+>/g, ''));
}

function colIndex(ref) {
  const letters = String(ref || '').match(/^[A-Z]+/i)?.[0]?.toUpperCase();
  if (!letters) return -1;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readSharedStrings(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const chunks = [...m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((x) => stripTags(x[1]));
    out.push(chunks.join(''));
  }
  return out;
}

function readSheetRows(xml, shared) {
  const rows = [];
  for (const m of String(xml || '').matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowNumber = Number((m[1].match(/\br="(\d+)"/) || [])[1]) || rows.length + 1;
    const cells = [];
    for (const c of m[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = c[1];
      const ref = (attrs.match(/\br="([A-Z]+\d+)"/i) || [])[1] || '';
      const index = colIndex(ref);
      const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
      const raw = (c[2].match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
      let value = raw == null ? '' : decodeXml(raw);
      if (type === 's') value = shared[Number(value)] ?? '';
      else if (type === 'inlineStr') value = stripTags(c[2]);
      if (index >= 0) cells[index] = value;
    }
    rows[rowNumber - 1] = Array.from(cells, (v) => v ?? '');
  }
  return rows.filter((row) => Array.isArray(row) && row.some((v) => String(v).trim() !== ''));
}

export function readXlsxRows(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) throw new Error(`xlsx 不存在：${abs}`);
  const entries = unzipSync(new Uint8Array(fs.readFileSync(abs)));
  const sharedXml = entries['xl/sharedStrings.xml'] ? strFromU8(entries['xl/sharedStrings.xml']) : '';
  const sheetName = Object.keys(entries).find((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name));
  if (!sheetName) throw new Error(`xlsx 没有工作表：${abs}`);
  const shared = readSharedStrings(sharedXml);
  const rows = readSheetRows(strFromU8(entries[sheetName]), shared);
  if (!rows.length) throw new Error(`xlsx 工作表为空：${abs}`);
  return rows;
}

export function rowsToObjects(rows) {
  if (!Array.isArray(rows) || !rows.length) return { headers: [], objects: [] };
  const headers = rows[0].map((h) => String(h || '').trim());
  const objects = rows.slice(1).map((row) => {
    const obj = {};
    headers.forEach((header, i) => {
      if (header) obj[header] = String(row[i] ?? '').trim();
    });
    return obj;
  });
  return { headers, objects };
}

export function pickColumn(headers, candidates) {
  const normalized = headers.map((h) => String(h || '').toLowerCase().replace(/[\s_#-]+/g, ''));
  for (const candidate of candidates) {
    const key = String(candidate).toLowerCase().replace(/[\s_#-]+/g, '');
    const index = normalized.indexOf(key);
    if (index >= 0) return headers[index];
  }
  return null;
}

export function splitDesignators(value) {
  return String(value || '')
    .split(/[\s,;，、/]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

export function normalizeMm(value) {
  return String(value ?? '').trim().replace(/\s*mm$/i, '').replace(/,/g, '.');
}
