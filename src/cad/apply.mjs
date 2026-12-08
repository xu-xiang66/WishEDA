import fs from 'node:fs';
import path from 'node:path';
import { parseWish } from './plan.mjs';
import { buildEnclosure, writeEnclosure } from './kernel.mjs';
import { sha256File, writeSceneJson } from '../viewer/obj.mjs';

/**
 * 把一句许愿应用到已有 scene.json：解析 → 内核 → 写 OBJ → 更新 scene.models。
 * CLI `wisheda model` 和 viewer 的 /api/model 共用这一条路径。
 */
export async function applyWish({ wish, scenePath, outDir }) {
  const absScene = path.resolve(scenePath);
  const absOut = path.resolve(outDir);
  if (!fs.existsSync(absScene)) {
    return { ok: false, error: { code: 'NO_SCENE', message: `没有场景文件：${absScene}；先运行 wisheda 3d。` } };
  }
  let scene;
  try {
    scene = JSON.parse(fs.readFileSync(absScene, 'utf8'));
  } catch (e) {
    return { ok: false, error: { code: 'BAD_SCENE', message: 'scene.json 读取失败：' + (e?.message || e) } };
  }
  const parsed = parseWish(wish, { bounds: scene?.stats?.bounds });
  if (!parsed.ok) return { ok: false, error: parsed.error };

  let built;
  try {
    built = await buildEnclosure(parsed.plan);
  } catch (e) {
    return { ok: false, error: { code: 'KERNEL_FAILED', message: '几何内核失败：' + (e?.message || e) } };
  }
  const files = writeEnclosure(parsed.plan, built, absOut);
  const planPath = path.join(absOut, 'model-plan.json');
  fs.writeFileSync(planPath, JSON.stringify({
    plan: parsed.plan,
    summary: parsed.summary,
    stats: built.stats,
    geometry: built.params,
    files: {
      obj: path.basename(files.objPath),
      mtl: path.basename(files.mtlPath)
    },
    evidence: {
      objSha256: sha256File(files.objPath),
      objBytes: files.bytes
    }
  }, null, 2), 'utf8');

  const models = Array.isArray(scene.models) ? scene.models.filter((m) => m.role !== 'enclosure') : [];
  if (!models.some((m) => m.role === 'board') && scene.files?.obj) {
    models.unshift({ name: 'PCB', role: 'board', obj: scene.files.obj, mtl: scene.files.mtl || null });
  }
  models.push({ name: '外壳', role: 'enclosure', obj: path.basename(files.objPath), mtl: path.basename(files.mtlPath) });
  scene.models = models;
  scene.modelPlan = {
    file: path.basename(planPath),
    wish,
    summary: parsed.summary,
    stats: built.stats
  };
  writeSceneJson(absScene, scene);

  return {
    ok: built.stats.triangles > 0,
    stage: 'done',
    scene: absScene,
    plan: planPath,
    files,
    summary: parsed.summary,
    stats: built.stats,
    warnings: parsed.plan.warnings
  };
}
