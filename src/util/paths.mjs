import path from 'node:path';

/**
 * 把本机绝对路径转成适合报告展示的相对路径。
 * - 位于 base 目录内：返回 POSIX 风格相对路径；
 * - 位于 base 外：只保留 basename，避免把盘符/用户目录带进公开输出。
 */
export function displayPath(input, base = process.cwd()) {
  if (!input) return '';
  const abs = path.resolve(String(input));
  const rel = path.relative(path.resolve(base), abs);
  if (!rel) return '.';
  if (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel)) {
    return rel.replaceAll('\\', '/');
  }
  return path.basename(abs);
}
