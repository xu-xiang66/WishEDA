import fs from 'node:fs';
import path from 'node:path';
import { parseWishPatch, planFromParams, defaultParams } from './plan.mjs';
import { buildEnclosure, writeEnclosure } from './kernel.mjs';
import { sha256File, writeSceneJson } from '../viewer/obj.mjs';

const STATE_FILE = 'model-state.json';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
}

function sameBoard(a, b) {
  const sa = a?.size;
  const sb = b?.size;
  return Array.isArray(sa) && Array.isArray(sb) && sa.length === 3 &&
    sa.every((n, i) => Math.abs(Number(n) - Number(sb[i])) < 0.01);
}

function loadState(statePath, planPath, board) {
  if (fs.existsSync(statePath)) {
    try {
      const s = readJson(statePath);
      if (sameBoard(s.board, board.bounds)) return s;
    } catch {
      // 坏状态不覆盖；下面按“无状态”重建
    }
  }
  // 兼容上一版只有 model-plan.json 的情况：把它当成当前参数，不伪造历史。
  if (fs.existsSync(planPath)) {
    try {
      const old = readJson(planPath);
      if (old?.plan?.params) {
        return {
          version: 1,
          createdAt: old.plan.createdAt || new Date().toISOString(),
          updatedAt: old.plan.createdAt || new Date().toISOString(),
          board: board.bounds,
          revision: 0,
          current: { params: old.plan.params, stats: old.stats || null, summary: old.summary || null },
          history: [],
          events: []
        };
      }
    } catch {
      // ignore
    }
  }
  return null;
}

function publicHistory(history, limit = 8) {
  return (history || []).slice(-limit).map((h) => ({
    revision: h.revision,
    at: h.at,
    action: h.action,
    wish: h.wish,
    summary: h.summary,
    stats: h.statsAfter || null
  }));
}

/**
 * 一句一句地改同一个模型：
 * - 有 model-state.json 时，在当前 params 上做增量补丁；
 * - 撤销只回退上一个几何状态，不重新解析口语；
 * - 建模失败不会覆盖上一版 OBJ / state。
 */
export async function applyWish({ wish, scenePath, outDir }) {
  const absScene = path.resolve(scenePath);
  const absOut = path.resolve(outDir);
  if (!fs.existsSync(absScene)) {
    return { ok: false, error: { code: 'NO_SCENE', message: `没有场景文件：${absScene}；先运行 wisheda 3d。` } };
  }
  let scene;
  try {
    scene = readJson(absScene);
  } catch (e) {
    return { ok: false, error: { code: 'BAD_SCENE', message: 'scene.json 读取失败：' + (e?.message || e) } };
  }
  const board = { bounds: scene?.stats?.bounds };
  if (!board.bounds?.size) {
    return { ok: false, error: { code: 'NO_BOARD_BOUNDS', message: 'scene.json 没有板级包围盒：先跑 wisheda 3d。' } };
  }

  const statePath = path.join(absOut, STATE_FILE);
  const planPath = path.join(absOut, 'model-plan.json');
  const state = loadState(statePath, planPath, board);
  const basePlan = state?.current?.params ? { params: state.current.params } : null;
  const parsed = parseWishPatch(wish, board, basePlan, { initial: !basePlan });
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const beforeParams = state?.current?.params ? JSON.parse(JSON.stringify(state.current.params)) : defaultParams(board);
  const statsBefore = state?.current?.stats || null;
  const revision = (state?.revision || 0) + 1;
  const at = new Date().toISOString();

  if (parsed.action === 'noop') {
    if (!state?.current) {
      return { ok: false, error: { code: 'NO_MODEL', message: '还没有模型：先给一句外壳描述。' } };
    }
    return {
      ok: true,
      action: 'noop',
      revision: state.revision || 0,
      step: (state.history || []).length,
      summary: parsed.summary,
      stats: state.current.stats,
      params: state.current.params,
      warnings: parsed.warnings || [],
      state: statePath,
      plan: planPath,
      history: publicHistory(state.history)
    };
  }

  if (parsed.action === 'finalize') {
    if (!state?.current) {
      return { ok: false, error: { code: 'NO_MODEL', message: '还没有模型，不能定稿。' } };
    }
    const next = {
      ...state,
      revision,
      updatedAt: at,
      finalizedAt: at,
      events: [...(state.events || []), { revision, at, action: 'finalize', wish }].slice(-50)
    };
    writeJson(statePath, next);
    scene.modelPlan = {
      file: path.basename(planPath),
      stateFile: STATE_FILE,
      wish,
      summary: next.current?.summary || parsed.summary,
      stats: next.current?.stats || null,
      step: (next.history || []).length,
      revision: next.revision,
      finalizedAt: at,
      history: publicHistory(next.history)
    };
    writeSceneJson(absScene, scene);
    return {
      ok: true,
      action: 'finalize',
      revision,
      step: (next.history || []).length,
      summary: '已定稿：' + (next.current?.summary || parsed.summary),
      stats: next.current?.stats || null,
      params: next.current?.params || null,
      state: statePath,
      plan: planPath,
      history: publicHistory(next.history)
    };
  }

  let nextParams;
  let action = parsed.action;
  let nextHistory = state?.history ? [...state.history] : [];

  if (action === 'undo') {
    if (!nextHistory.length) {
      return { ok: false, error: { code: 'NO_UNDO', message: '没有可撤销的上一步。' } };
    }
    const last = nextHistory.pop();
    nextParams = last.paramsBefore;
    action = 'undo';
  } else if (action === 'reset') {
    nextParams = defaultParams(board);
  } else {
    nextParams = parsed.params;
  }

  let rebuilt;
  try {
    rebuilt = planFromParams(nextParams, board, action === 'undo' ? '撤销上一步' : wish);
    const built = await buildEnclosure(rebuilt.plan);
    if (!built?.stats || built.stats.triangles <= 0 || built.stats.volumeMm3 <= 0) {
      throw new Error('几何读回为空（三角形或体积为 0）');
    }
    const files = writeEnclosure(rebuilt.plan, built, absOut);
    const objSha256 = sha256File(files.objPath);
    const objBytes = fs.statSync(files.objPath).size;

    const entry = {
      revision,
      at,
      action,
      wish,
      patch: parsed.patch || { ops: [] },
      paramsBefore: beforeParams,
      paramsAfter: nextParams,
      statsBefore,
      statsAfter: built.stats,
      summary: rebuilt.summary,
      files: {
        obj: path.basename(files.objPath),
        mtl: path.basename(files.mtlPath)
      },
      evidence: { objSha256, objBytes }
    };

    if (action === 'undo') {
      // 撤销是回退到上一条记录之前的状态；history 已经 pop 掉最后一条。
    } else if (action === 'reset') {
      nextHistory = [];
      nextHistory.push(entry);
    } else {
      nextHistory.push(entry);
    }

    const nextState = {
      version: 1,
      createdAt: state?.createdAt || at,
      updatedAt: at,
      board: board.bounds,
      revision,
      current: {
        params: nextParams,
        stats: built.stats,
        summary: rebuilt.summary
      },
      history: nextHistory,
      events: [
        ...(state?.events || []),
        { revision, at, action, wish, summary: rebuilt.summary }
      ].slice(-50)
    };
    writeJson(statePath, nextState);

    writeJson(planPath, {
      plan: rebuilt.plan,
      summary: rebuilt.summary,
      stats: built.stats,
      geometry: built.params,
      revision,
      action,
      history: publicHistory(nextHistory, 10),
      files: {
        obj: path.basename(files.objPath),
        mtl: path.basename(files.mtlPath)
      },
      evidence: { objSha256, objBytes }
    });

    const models = Array.isArray(scene.models) ? scene.models.filter((m) => m.role !== 'enclosure') : [];
    if (!models.some((m) => m.role === 'board') && scene.files?.obj) {
      models.unshift({ name: 'PCB', role: 'board', obj: scene.files.obj, mtl: scene.files.mtl || null });
    }
    models.push({ name: '外壳', role: 'enclosure', obj: path.basename(files.objPath), mtl: path.basename(files.mtlPath) });
    scene.models = models;
    scene.modelPlan = {
      file: path.basename(planPath),
      stateFile: STATE_FILE,
      wish,
      summary: rebuilt.summary,
      stats: built.stats,
      step: nextHistory.length,
      revision,
      action,
      history: publicHistory(nextHistory)
    };
    scene.modelState = { file: STATE_FILE, revision, step: nextHistory.length };
    writeSceneJson(absScene, scene);

    return {
      ok: true,
      action,
      revision,
      step: nextHistory.length,
      scene: absScene,
      plan: planPath,
      state: statePath,
      files,
      summary: rebuilt.summary,
      stats: built.stats,
      params: nextParams,
      patch: entry.patch,
      history: publicHistory(nextHistory),
      warnings: parsed.warnings || []
    };
  } catch (e) {
    return {
      ok: false,
      error: { code: 'KERNEL_FAILED', message: '几何内核/写盘失败：' + (e?.message || e) },
      revision: state?.revision || 0,
      summary: state?.current?.summary || null
    };
  }
}
