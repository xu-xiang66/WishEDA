/* WishEDA 新手引导：欢迎 → API → 打招呼 → 导览 → 许愿 → 交付包 */
(() => {
  'use strict';

  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => Array.from(el.querySelectorAll(sel));
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => `¥${Number(n || 0).toFixed(2)}`;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const state = {
    setup: null,
    provider: 'local',
    sessionId: null,
    session: null,
    plan: null,
    pkg: null,
    busy: false,
    tourStep: 0,
    greeted: false,
    goal: '',
    pendingGoal: '',
    answers: {},
    previewAnswers: {},
    qIndex: 0,
    pendingLabel: '',
    concept: null,
    chatHistory: [],
    chatBusy: false,
    agentMode: true,
    proStatus: null,
    proProjectFile: null,
    proPcb: null
  };

  async function api(path, body) {
    const res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch { data = { ok: false, error: { message: `服务端返回 ${res.status}` } }; }
    if (!res.ok && data && data.ok !== false) data.ok = false;
    return data;
  }

  function logEvent(event, detail) {
    try { api('/api/guide/event', { event, detail }).catch(() => {}); } catch { /* ignore */ }
  }

  function toast(text, kind = '') {
    const old = $('#weToast');
    if (old) old.remove();
    const el = document.createElement('div');
    el.id = 'weToast';
    el.className = `we-toast ${kind}`;
    el.textContent = text;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 5200);
  }

  async function refreshProBadge() {
    const badge = $('#nvProBadge');
    if (!badge) return null;
    badge.textContent = '嘉立创EDA：检测中…';
    badge.className = 'nv-pro-badge';
    try {
      const r = await api('/api/tools/status');
      state.proStatus = r;
      if (r.available) {
        badge.textContent = `嘉立创EDA已连接 · ${r.sessions?.length || 0} 会话 · ${r.projects?.length || 0} 工程`;
        badge.className = 'nv-pro-badge on';
      } else {
        badge.textContent = '嘉立创EDA未连接（仍可做概念预览）';
        badge.title = r.error || '';
      }
      return r;
    } catch (e) {
      badge.textContent = '嘉立创EDA检测失败';
      badge.title = e?.message || String(e);
      return null;
    }
  }

  function probeResultHtml(r, fallbackRef = 'C1') {
    const fmt = (p) => p ? `${Number(p.x).toFixed(1)}, ${Number(p.y).toFixed(1)} mil` : '-';
    const drc = (d) => d ? `${d.state} / ${d.totalCount ?? '?'} 条` : '-';
    const issues = (r.findings || []).filter((f) => f.severity !== 'info');
    const issueHtml = issues.length
      ? issues.map((f) => `<div>${f.severity === 'error' ? '✕' : '!'} ${esc(f.code)}：${esc(f.message)}</div>`).join('')
      : '<div>回滚后未发现新问题。</div>';
    const sandbox = r.sandboxDir ? String(r.sandboxDir).split(/[\\/]/).filter(Boolean).pop() : '';
    const refl = r.reflection
      ? `<div>反思：${r.reflection.samples} 次试移动作；Brier ${r.reflection.brier ?? '-'}；反思率 ${r.reflection.reflectionRate ?? '-'}；账本 ${esc(r.reflectionLedger || '')}</div>`
      : '';
    const source = r.sourceUnchanged === false
      ? '<div>✕ 源工程 SHA256 在试移前后不一致，已按失败记录</div>'
      : `<div>源工程 SHA256 未变${r.sourceSha256Before ? `（${esc(String(r.sourceSha256Before).slice(0, 12))}…）` : ''}</div>`;
    return `<div><b>${esc(r.summary || '受控试移完成')}</b></div>` +
      `<div>DRC：试移前 ${drc(r.drcBefore)}；试移后 ${drc(r.drcMoved)}；回滚后 ${drc(r.drcRestored)}</div>` +
      `<div>${esc(r.move?.designator || fallbackRef)}：${fmt(r.before)} → ${fmt(r.moved)} → ${fmt(r.restored)}</div>` +
      source + refl +
      `<details class="nv-write-details"><summary>副本与问题详情</summary>` +
      (sandbox ? `<div>副本：${esc(sandbox)}</div>` : '') + issueHtml + `</details>`;
  }

  function appendProCard(professional, handoff) {
    const log = $('#nvChatLog');
    if (!log || !professional) return;
    const badge = $('#nvProBadge');
    if (badge) {
      badge.textContent = professional.available
        ? `嘉立创EDA已连接 · ${professional.sessions?.length || 0} 会话 · ${professional.projects?.length || 0} 工程`
        : '嘉立创EDA未连接（仍可做概念预览）';
      badge.className = professional.available ? 'nv-pro-badge on' : 'nv-pro-badge';
      badge.title = professional.error || '';
    }
    const projects = professional.projects || [];
    const project = projects[0] || null;
    const card = document.createElement('div');
    card.className = 'nv-pro-card';
    const stateText = professional.available
      ? `已连接 · 会话 ${professional.sessions?.length || 0} 个 · 工程 ${projects.length} 个`
      : `未连接：${professional.error || '请先打开嘉立创EDA专业版'}`;
    const options = projects.map((p) => `<option value="${esc(p.file)}">${esc(p.name)} · ${esc(p.dir)}</option>`).join('');
    card.innerHTML = `
      <b>这一步交给嘉立创EDA专业版</b>
      <p>${esc(handoff?.reason || '真实工程必须由专业 EDA 工具执行，当前 3D 只作概念预览。')}</p>
      <div class="nv-pro-meta">${esc(stateText)}</div>
      ${projects.length ? `<div class="nv-pro-meta">工程：<select class="nv-pro-select" data-pro-project>${options}</select></div>` : ''}
      ${projects.length ? `<div class="nv-pro-meta">PCB：<select class="nv-pro-select" data-pro-pcb disabled><option value="">读取中…</option></select></div>` : ''}
      <div class="nv-actions">
        <button class="nv-btn" data-pro="check">检查专业工具</button>
        <button class="nv-btn" data-pro="open" ${project ? '' : 'disabled'}>打开所选工程</button>
        <button class="nv-btn primary" data-pro="agent" ${project ? '' : 'disabled'}>让 Agent 调专业工具</button>
        <button class="nv-btn" data-pro="drc" ${project ? '' : 'disabled'}>真实 DRC</button>
        <button class="nv-btn primary" data-pro="render" ${project ? '' : 'disabled'}>真实 3D / Agent 检查</button>
      </div>
      <div class="nv-pro-meta">受控试移：位号 <input class="nv-pro-input" data-pro-ref value="C1" size="4" title="要试移的位号"> Δx <input class="nv-pro-input" data-pro-dx value="1" size="3" title="毫米"> mm Δy <input class="nv-pro-input" data-pro-dy value="0" size="3" title="毫米"> mm</div>
      <div class="nv-actions">
        <button class="nv-btn" data-pro="probe" ${project ? '' : 'disabled'}>受控试移（只写副本，自动回滚）</button>
      </div>
      <div class="nv-pro-meta" data-pro-result></div>`;
    log.appendChild(card);
    log.scrollTop = Math.max(0, card.offsetTop - log.offsetTop - 6);
    const result = card.querySelector('[data-pro-result]');
    const projectSelect = card.querySelector('[data-pro-project]');
    const pcbSelect = card.querySelector('[data-pro-pcb]');
    const currentProject = () => projects.find((p) => p.file === projectSelect?.value) || project;
    const goalPcb = () => (state.goal || '').match(/PCB\s*\d+/i)?.[0]?.replace(/\s+/g, '') || undefined;
    const currentPcb = () => pcbSelect?.value || goalPcb();
    let pcbLoadSeq = 0;
    const loadPcbs = async () => {
      if (!pcbSelect) return;
      const selected = currentProject();
      if (!selected) return;
      const seq = ++pcbLoadSeq;
      pcbSelect.disabled = true;
      pcbSelect.innerHTML = '<option value="">读取中…</option>';
      try {
        const r = await api('/api/tools/pcbs', { projectPath: selected.file });
        if (seq !== pcbLoadSeq) return;
        const list = r.pcbs || [];
        if (!r.ok || !list.length) {
          pcbSelect.innerHTML = '<option value="">未读到 PCB</option>';
          return;
        }
        const wanted = goalPcb();
        pcbSelect.innerHTML = list.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
        pcbSelect.disabled = false;
        if (wanted && list.some((p) => String(p.name).toLowerCase() === wanted.toLowerCase())) pcbSelect.value = wanted;
        state.proPcb = pcbSelect.value || null;
        state.proProjectFile = selected.file || null;
      } catch (e) {
        if (seq !== pcbLoadSeq) return;
        pcbSelect.innerHTML = `<option value="">读取失败：${esc(e?.message || String(e))}</option>`;
      }
    };
    const setResult = (text, bad = false, html = false) => {
      if (!result) return;
      if (html) result.innerHTML = text;
      else result.textContent = text;
      result.style.color = bad ? '#ffb4b4' : '';
      // 结果卡在聊天区底部，长文本必须自动滚到可见位置；否则新手只看到第一行。
      requestAnimationFrame(() => {
        try {
          result.scrollIntoView({ block: 'end', inline: 'nearest' });
          log.scrollTop = log.scrollHeight;
        } catch {}
      });
    };
    projectSelect?.addEventListener('change', () => {
      state.proProjectFile = projectSelect.value || null;
      state.proPcb = null;
      setResult('');
      loadPcbs();
    });
    pcbSelect?.addEventListener('change', () => { state.proPcb = pcbSelect.value || null; });
    const run = async (kind) => {
      if (kind === 'check') {
        setResult('正在问 lceda-pro doctor…');
        const r = await refreshProBadge();
        setResult(r?.available ? '已连接嘉立创EDA专业版。' : `未连接：${r?.error || '请启动专业版'}`, !r?.available);
        return;
      }
      const selected = currentProject();
      if (!selected) { setResult('没有发现 .eprj3 工程，先在嘉立创EDA里新建或保存一个。', true); return; }
      if (kind === 'open') {
        setResult('正在打开工程…');
        const r = await api('/api/tools/open', { projectPath: selected.file });
        setResult(r.ok ? `已打开会话 ${r.sessionId || ''}` : `打开失败：${r.error?.message || '未知错误'}`, !r.ok);
        return;
      }
      if (kind === 'drc') {
        const pcb = currentPcb();
        setResult(`正在调用嘉立创EDA真实 DRC${pcb ? `（${pcb}）` : ''}（可能要几十秒）…`);
        const r = await api('/api/tools/drc', { projectPath: selected.file, pcb });
        setResult(r.summary || (r.ok ? 'DRC 通过' : `DRC 失败：${r.error?.message || ''}`), !r.ok);
        return;
      }
      if (kind === 'render') {
        const pcb = currentPcb();
        setResult(`Agent 接管：读取真实元件 → 真实 DRC → 导出 3D${pcb ? `（${pcb}）` : ''}… 可能要几分钟。`);
        const r = await api('/api/tools/render', { projectPath: selected.file, pcb });
        if (!r.ok && !r.componentCount) {
          setResult(`Agent 检查失败：${r.error?.message || '未知错误'}`, true);
          return;
        }
        const issues = (r.findings || []).filter((f) => f.severity !== 'info');
        const issueHtml = issues.length
          ? issues.map((f) => `<div>${f.severity === 'error' ? '✕' : '!'} ${esc(f.code)}：${esc(f.message)}</div>`).join('')
          : '<div>未发现阻断项。</div>';
        const stats = r.stats || {};
        const fidelity = r.fidelity || {};
        const fidelityLine = fidelity.total
          ? `<div>结构保真：3D 模型 ${fidelity.model3d}/${fidelity.total}（${fidelity.model3dPct}%）；封装 ${fidelity.footprintPct}%；BOM ${fidelity.bomPct}%；网络 ${fidelity.netsPct}%</div>` +
            `<div>板框/坐标/丝印/走线来自 EDA 实际工程；${esc(fidelity.appearance || '材质为 EDA MTL，不是照片级 PBR')}</div>`
          : '';
        const link = r.renderUrl
          ? `<div style="margin-top:6px"><a href="${esc(r.renderUrl)}" target="_blank" rel="noopener">打开真实 3D 渲染</a></div>`
          : '';
        setResult(
          `<div><b>${esc(r.summary || 'Agent 检查完成')}</b></div>` +
          `<div>元件 ${r.componentCount || 0}；3D 模型 ${(r.components || []).filter((c) => c.model3D).length}/${r.componentCount || 0}；` +
          `3D ${stats.vertices || 0} 顶点 / ${stats.faces || 0} 面 / ${stats.materials?.length || 0} 材质</div>` +
          fidelityLine +
          issueHtml + link,
          !r.ok,
          true
        );
        return;
      }
      if (kind === 'probe') {
        const pcb = currentPcb();
        if (!pcb) { setResult('先选一个 PCB，再做受控试移。', true); return; }
        const ref = card.querySelector('[data-pro-ref]')?.value?.trim() || 'C1';
        const dxMm = Number(card.querySelector('[data-pro-dx]')?.value || 0);
        const dyMm = Number(card.querySelector('[data-pro-dy]')?.value || 0);
        setResult(`Agent 受控试移：复制工程 → 移动 ${ref} ${dxMm}mm/${dyMm}mm → DRC → 回滚 → 再跑 DRC。原工程不动，可能要几分钟…`);
        const r = await api('/api/tools/write-probe', {
          projectPath: selected.file,
          pcb,
          ref,
          dxMm,
          dyMm,
          confirm: true
        });
        if (!r.drcBefore && !r.drcMoved && !r.drcRestored) {
          setResult(`受控试移失败：${r.error?.message || '未知错误'}`, true);
          return;
        }
        setResult(probeResultHtml(r, ref), !r.ok, true);
        return;
      }
      if (kind === 'agent') {
        setResult('工程 Agent 正在通过 MCP 调嘉立创EDA（只读，可能要几分钟）…');
        const r = await api('/api/tools/agent', {
          projectPath: selected.file,
          wish: state.goal || '检查当前工程，调用嘉立创EDA专业工具完成一次真实检查并给出下一步。',
          allowWrite: false
        });
        const refl = r.reflection
          ? `\n反思：${r.reflection.samples} 次工具调用；Brier ${r.reflection.brier ?? '-'}；反思率 ${r.reflection.reflectionRate ?? '-'}；账本 ${r.reflectionLedger || ''}`
          : '';
        setResult(`${r.text || (r.ok ? '完成。' : `失败：${r.error?.message || ''}`)}${refl}`, !r.ok);
      }
    };
    card.querySelectorAll('[data-pro]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.pro;
        btn.disabled = true;
        run(kind).catch((e) => setResult(e?.message || String(e), true)).finally(() => { btn.disabled = false; });
      });
    });
    loadPcbs().catch((e) => { if (pcbSelect) pcbSelect.innerHTML = `<option value="">读取失败：${esc(e?.message || String(e))}</option>`; });
  }

  function appendWriteCard(proposal, professional) {
    const log = $('#nvChatLog');
    if (!log || !proposal) return;
    const projects = (proposal.projects?.length ? proposal.projects : (professional?.projects || []))
      .filter((p) => p?.name && p?.file);
    const initialProject = proposal.project || projects[0] || null;
    const params = proposal.params || {};
    const card = document.createElement('div');
    card.className = 'nv-write-card';
    const options = projects.map((p) => `<option value="${esc(p.file)}" ${initialProject?.file === p.file ? 'selected' : ''}>${esc(p.name)} · ${esc(p.dir || '')}</option>`).join('');
    card.innerHTML = `
      <div class="nv-write-head"><b>受控试移提案</b><span class="nv-write-state">未执行</span></div>
      <div data-w-form>
        <p>${esc(proposal.reason || 'Agent 想把一个元件在工程副本上试移一次，确认后才会执行。')}</p>
        <div class="nv-write-target">移动 <input class="nv-pro-input" data-w-ref value="${esc(params.ref || 'C1')}" size="4" title="位号"> Δx <input class="nv-pro-input" data-w-dx value="${esc(params.dxMm ?? 1)}" size="4" title="毫米"> mm Δy <input class="nv-pro-input" data-w-dy value="${esc(params.dyMm ?? 0)}" size="4" title="毫米"> mm</div>
        <div class="nv-pro-meta">工程：${projects.length ? `<select class="nv-pro-select" data-w-project>${options}</select>` : '没有发现 .eprj3 工程'}</div>
        <div class="nv-pro-meta">PCB：<select class="nv-pro-select" data-w-pcb disabled><option value="">${initialProject ? '读取中…' : '先选工程'}</option></select></div>
        ${proposal.contextUsed && (proposal.contextUsed.project || proposal.contextUsed.pcb) ? `<div class="nv-pro-meta" data-w-context>沿用专业工具卡：${proposal.contextUsed.project ? '工程' : ''}${proposal.contextUsed.project && proposal.contextUsed.pcb ? ' + ' : ''}${proposal.contextUsed.pcb ? 'PCB' : ''}</div>` : ''}
        <div class="nv-write-warn">确认后才执行：复制工程到 .staging → 移动 → 保存 → DRC → 回滚 → 再跑 DRC。源工程不动；单轴最多 5mm。</div>
      </div>
      <div class="nv-actions" data-w-actions>
        <button class="nv-btn primary" data-w="confirm" ${initialProject ? '' : 'disabled'}>确认试移（只写副本）</button>
        <button class="nv-btn" data-w="cancel">取消</button>
        <button class="nv-btn" data-w="recheck">检测 EDA</button>
      </div>
      <div class="nv-pro-meta" data-w-result>${proposal.error ? esc(proposal.error) : '等待确认，尚未写入任何文件。'}</div>`;
    log.appendChild(card);
    requestAnimationFrame(() => { try { card.scrollIntoView({ block: 'end' }); log.scrollTop = log.scrollHeight; } catch {} });

    const projectSelect = card.querySelector('[data-w-project]');
    const pcbSelect = card.querySelector('[data-w-pcb]');
    const formEl = card.querySelector('[data-w-form]');
    const actionsEl = card.querySelector('[data-w-actions]');
    const confirmBtn = card.querySelector('[data-w="confirm"]');
    const cancelBtn = card.querySelector('[data-w="cancel"]');
    const recheckBtn = card.querySelector('[data-w="recheck"]');
    const resultEl = card.querySelector('[data-w-result]');
    const stateEl = card.querySelector('.nv-write-state');
    let available = Boolean(proposal.available ?? professional?.available);
    let pcbLoadSeq = 0;
    let done = false;

    const setState = (text, kind = '') => {
      if (!stateEl) return;
      stateEl.textContent = text;
      stateEl.className = `nv-write-state ${kind}`.trim();
    };
    const setResult = (text, bad = false, html = false) => {
      if (!resultEl) return;
      if (html) resultEl.innerHTML = text;
      else resultEl.textContent = text;
      resultEl.style.color = bad ? '#ffb4b4' : '';
      // 卡片比聊天区高时，优先露出标题和状态，而不是把标题滚出可视区。
      requestAnimationFrame(() => {
        try {
          log.scrollTop = Math.max(0, card.offsetTop - log.offsetTop - 4);
        } catch {}
      });
    };
    const selectedProject = () => projects.find((p) => p.file === projectSelect?.value) || initialProject;
    const syncConfirm = () => {
      if (!confirmBtn) return;
      confirmBtn.disabled = done || !available || !selectedProject() || !pcbSelect?.value;
    };

    const loadPcbs = async () => {
      if (!pcbSelect) return;
      const selected = selectedProject();
      if (!selected) return;
      const seq = ++pcbLoadSeq;
      pcbSelect.disabled = true;
      pcbSelect.innerHTML = '<option value="">读取中…</option>';
      try {
        const r = await api('/api/tools/pcbs', { projectPath: selected.file });
        if (seq !== pcbLoadSeq) return;
        const list = r.pcbs || [];
        if (!r.ok || !list.length) {
          pcbSelect.innerHTML = '<option value="">未读到 PCB</option>';
          setResult(`读取 PCB 失败：${r.error?.message || '工程里没有 PCB'}`, true);
          return;
        }
        const wanted = String(params.pcb || '').toUpperCase();
        pcbSelect.innerHTML = list.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('');
        pcbSelect.disabled = false;
        const hit = list.find((p) => String(p.name).toUpperCase() === wanted);
        pcbSelect.value = hit ? hit.name : list[0].name;
        setResult(proposal.error ? proposal.error : '等待确认，尚未写入任何文件。', Boolean(proposal.error));
      } catch (e) {
        if (seq !== pcbLoadSeq) return;
        pcbSelect.innerHTML = `<option value="">读取失败：${esc(e?.message || String(e))}</option>`;
        setResult(`读取 PCB 失败：${e?.message || e}`, true);
      } finally {
        if (seq === pcbLoadSeq) syncConfirm();
      }
    };

    projectSelect?.addEventListener('change', () => { if (!done) loadPcbs(); });
    pcbSelect?.addEventListener('change', syncConfirm);

    cancelBtn?.addEventListener('click', () => {
      if (done) return;
      done = true;
      setState('已取消', 'muted');
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      setResult('已取消。没有复制工程，也没有任何写入。');
      logEvent('write_probe_cancelled', { ref: params.ref || '' });
    });

    recheckBtn?.addEventListener('click', async () => {
      recheckBtn.disabled = true;
      setResult('正在检测嘉立创EDA专业版…');
      try {
        const r = await refreshProBadge();
        available = Boolean(r?.available);
        setState(available ? '已连接，待确认' : '未连接', available ? 'ok' : 'bad');
        setResult(available ? '已连接，可以确认试移。' : `未连接：${r?.error || '请先打开嘉立创EDA专业版'}`, !available);
      } catch (e) {
        setResult(`检测失败：${e?.message || e}`, true);
      } finally {
        recheckBtn.disabled = false;
        syncConfirm();
      }
    });

    confirmBtn?.addEventListener('click', async () => {
      if (done) return;
      const project = selectedProject();
      const pcb = pcbSelect?.value || '';
      const ref = card.querySelector('[data-w-ref]')?.value?.trim() || '';
      const dxMm = Number(card.querySelector('[data-w-dx]')?.value || 0);
      const dyMm = Number(card.querySelector('[data-w-dy]')?.value || 0);
      if (!project) { setResult('先选一个工程。', true); return; }
      if (!pcb) { setResult('先选一个 PCB。', true); return; }
      if (!/^[A-Za-z]{1,3}\d{1,3}$/.test(ref)) { setResult('位号要写成 C1、R2 这种形式。', true); return; }
      if (!Number.isFinite(dxMm) || !Number.isFinite(dyMm)) { setResult('Δx / Δy 必须是数字。', true); return; }
      if (Math.abs(dxMm) > 5 || Math.abs(dyMm) > 5) { setResult('单轴最多 5mm，改小一点。', true); return; }
      if (Math.abs(dxMm) < 0.0001 && Math.abs(dyMm) < 0.0001) { setResult('Δx / Δy 不能同时为 0。', true); return; }

      done = true;
      confirmBtn.disabled = true;
      cancelBtn.disabled = true;
      if (formEl) formEl.style.display = 'none';
      if (actionsEl) actionsEl.style.display = 'none';
      card.classList.add('compact');
      setState('执行中…', 'run');
      setResult(`Agent 受控试移：复制工程 → 移动 ${ref} ${dxMm}mm/${dyMm}mm → DRC → 回滚 → 再跑 DRC。可能要几分钟…`);
      logEvent('write_probe_confirm', { ref, dxMm, dyMm, pcb, project: project.name });
      try {
        const r = await api('/api/tools/write-probe', {
          projectPath: project.file,
          pcb,
          ref,
          dxMm,
          dyMm,
          confirm: true
        });
        if (!r.drcBefore && !r.drcMoved && !r.drcRestored) {
          done = false;
          if (formEl) formEl.style.display = '';
          if (actionsEl) actionsEl.style.display = '';
          card.classList.remove('compact');
          setState('失败', 'bad');
          setResult(`受控试移失败：${r.error?.message || '未知错误'}`, true);
          confirmBtn.disabled = false;
          cancelBtn.disabled = false;
          syncConfirm();
          logEvent('write_probe_result', { ok: false, error: r.error?.message || 'unknown' });
          return;
        }
        setState(r.ok ? '已完成' : '失败', r.ok ? 'ok' : 'bad');
        setResult(probeResultHtml(r, ref), !r.ok, true);
        logEvent('write_probe_result', { ok: Boolean(r.ok), verdict: r.verdict || '', drcMoved: r.drcMoved?.totalCount ?? null });
      } catch (e) {
        done = false;
        if (formEl) formEl.style.display = '';
        if (actionsEl) actionsEl.style.display = '';
        card.classList.remove('compact');
        setState('失败', 'bad');
        setResult(`受控试移失败：${e?.message || e}`, true);
        confirmBtn.disabled = false;
        cancelBtn.disabled = false;
        syncConfirm();
        logEvent('write_probe_result', { ok: false, error: e?.message || String(e) });
      }
    });

    if (initialProject) loadPcbs().catch((e) => setResult(`读取 PCB 失败：${e?.message || e}`, true));
    else syncConfirm();
  }

  function setStatus(el, text, kind = '') {
    if (!el) return;
    el.className = `we-status ${kind}`;
    el.textContent = text || '';
  }

  function stepIndex(n) {
    const rail = $('#weRailSteps');
    if (!rail) return;
    $$('.we-step', rail).forEach((el, i) => {
      el.classList.toggle('active', i === n);
      el.classList.toggle('done', i < n);
    });
  }

  function showOnboardStep(name) {
    $$('.we-pane').forEach((el) => el.classList.toggle('we-hidden', el.dataset.pane !== name));
    const map = { welcome: 0, api: 1, goal: 2 };
    stepIndex(map[name] || 0);
    const panel = $('.we-panel');
    if (panel) panel.scrollTop = 0;
  }

  function brandRail() {
    return `
      <div class="we-brand"><span class="we-mark"></span><div><b>WishEDA</b><span>许愿式硬件设计</span></div></div>
      <div class="we-steps" id="weRailSteps">
        <div class="we-step active"><i>1</i><span>欢迎：先看懂这条路</span></div>
        <div class="we-step"><i>2</i><span>接入模型（选填）</span></div>
        <div class="we-step"><i>3</i><span>说出你想做的物件</span></div>
        <div class="we-step"><i>4</i><span>选件 / BOM / 3D 外壳</span></div>
        <div class="we-step"><i>5</i><span>制造交付包 + 人工确认</span></div>
      </div>
      <div class="we-note">
        <b>先说清楚边界：</b><br>
        已验证参考产品可以一路走到可人工打样；自定义新目标会先出设计计划和检查项，缺少 EDA/Gerber 时会明确标为“阻断”，不会伪造可生产文件。
      </div>`;
  }

  function onboardingHtml() {
    return `
    <div class="we-onboard" id="weOnboard">
      <div class="we-shell">
        <aside class="we-rail">${brandRail()}</aside>
        <section class="we-panel">
          <div class="we-pane" data-pane="welcome">
            <div class="we-kicker">WishEDA · 新手模式</div>
            <h1 class="we-title">把一句愿望，<br>变成<em>可检查的硬件方案</em></h1>
            <p class="we-sub">你不需要先会画原理图。先说你想要什么，WishEDA 会问几个关键问题，再把选件、BOM、3D 外壳、装配说明和制造检查整理成一条可核验的路径。</p>
            <div class="we-callout green"><b>中间一开始是空白的。</b> 只有你说了目标，第一版轮廓才会出现；之后每回答一个问题，中间会同步改变，并在左下角标出“加了什么 / 改了什么”。确认前都只是预览。</div>
            <div class="we-grid">
              <div class="we-benefit"><i></i><b>先说目标</b><span>“阳台温湿度计，USB-C 供电，WiFi 上报”——用日常语言即可。</span></div>
              <div class="we-benefit"><i></i><b>逐题确认</b><span>一次只问一个关键问题；每个选择先改中间轮廓，你确认后才写入计划。</span></div>
              <div class="we-benefit"><i></i><b>最后看交付</b><span>BOM、3D 打印件、Gerber/坐标（有证据时）、装配说明和阻断项。</span></div>
            </div>
            <div class="we-callout blue"><b>这条链路是“辅助设计”，不是“许愿自动量产”。</b> 只有通过 DRC/制造检查且证据齐全的包才会标为可人工打样；其余会明确 blocked，避免把试装件当生产件。</div>
            <div class="we-actions">
              <button class="we-btn primary" id="weStart">开始（约 3 分钟）</button>
              <button class="we-btn ghost" id="weShowcaseFirst">先看一遍完整样板</button>
            </div>
          </div>

          <div class="we-pane we-hidden" data-pane="api">
            <div class="we-kicker">第 2 步 · 可选</div>
            <h2 class="we-title" style="font-size:32px">接入一家大模型</h2>
            <p class="we-sub">接入后，向导可以用模型生成更自然的问候和解释；<b>跳过也能继续</b>，选件、BOM 和交付检查仍由本地确定性引擎完成。API Key 只写到本机 <span class="we-mono">viewer/.wisheda/config.json</span>，不会进仓库，也不会回传到页面。</p>
            <div class="we-provider-grid" id="weProviders"></div>
            <div class="we-field"><label>Base URL</label><input id="weBase" autocomplete="off" spellcheck="false" placeholder="https://.../v1"><div class="we-help">OpenAI 兼容地址；Claude Code 一类客户端通常不带 /v1，本页按 OpenAI 兼容填写。</div></div>
            <div class="we-field"><label>API Key</label><input id="weKey" type="password" autocomplete="off" placeholder="sk-..."><div class="we-help" id="weKeyHelp">只保存在本机；不会写进 Git。没有 key 的本地服务可以留空。</div></div>
            <div class="we-field"><label>模型名</label><input id="weModel" autocomplete="off" spellcheck="false" placeholder="模型 ID"><div class="we-help">例如 qwen-plus、glm-4-flash、deepseek-chat；方舟通常填 ep- 开头的接入点 ID。</div></div>
            <div class="we-status" id="weApiStatus"></div>
            <div class="we-callout" id="weApiNote">不知道去哪里拿 API？点上方每张卡里的“获取 API”直达各家控制台。充值/额度以各家页面为准。</div>
            <div class="we-actions">
              <button class="we-btn" id="weBackWelcome">返回</button>
              <button class="we-btn" id="weTest">测试连接</button>
              <button class="we-btn primary" id="weSave">保存并进入</button>
              <button class="we-btn ghost" id="weSkip">跳过，先用本地引擎</button>
            </div>
          </div>

          <div class="we-pane we-hidden" data-pane="goal">
            <div class="we-kicker">第 3 步 · 说目标</div>
            <h2 class="we-title" style="font-size:32px">你想做什么物件？</h2>
            <p class="we-sub">一句话就够。可以带场景、供电方式、尺寸或预算；不确定的部分我会在下一步问。</p>
            <div class="we-goal-wrap">
              <textarea id="weGoal" placeholder="例如：阳台温湿度计，USB-C 供电，WiFi 上报，带 3D 打印外壳，预算 50 元以内"></textarea>
              <div class="we-chips">
                <button class="we-chip" data-sample="阳台温湿度计，USB-C 供电，WiFi 上报，3D 打印外壳，预算 50 元以内">温湿度计</button>
                <button class="we-chip" data-sample="桌面空气质量小屏，检测温湿度和 PM2.5，USB-C 供电，带外壳">空气质量小屏</button>
                <button class="we-chip" data-sample="自动跟随行李架，替换原轮子，加电池和控制模块，跟随遥控器，带避障">跟随行李架</button>
              </div>
            </div>
            <div class="we-callout green" style="margin-top:16px"><b>接下来会先出现“概念包络”，不是直接出板。</b> 我会一次问一个关键选择；你点选时中间先热更新，确认后才写进设计计划。完整样板是备选，不会默认替你落地。</div>
            <div class="we-actions">
              <button class="we-btn" id="weBackApi">上一步</button>
              <button class="we-btn primary" id="weGoalStart">就开始</button>
              <button class="we-btn ghost" id="weGoalShowcase">先看完整样板</button>
            </div>
          </div>
        </section>
      </div>
    </div>`;
  }

  function providerCards(providers) {
    const wrap = $('#weProviders');
    if (!wrap) return;
    wrap.innerHTML = providers.map((p) => `
      <div class="we-provider${p.id === state.provider ? ' sel' : ''}" data-provider="${esc(p.id)}" role="button" tabindex="0">
        <b>${esc(p.name)}</b>
        <span>${esc(p.note || '')}</span>
        <a href="${esc(p.getKeyUrl)}" target="_blank" rel="noreferrer">获取 API ↗</a>
      </div>`).join('');
    $$('.we-provider', wrap).forEach((card) => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        state.provider = card.dataset.provider;
        $$('.we-provider', wrap).forEach((x) => x.classList.toggle('sel', x === card));
        const p = providers.find((x) => x.id === state.provider);
        if (p) {
          $('#weBase').value = p.baseUrl || '';
          $('#weModel').value = p.model || '';
          $('#weApiNote').innerHTML = `<b>${esc(p.name)}</b>：${esc(p.note || '')} <a class="we-link" href="${esc(p.getKeyUrl)}" target="_blank" rel="noreferrer">打开控制台 ↗</a>`;
        }
        logEvent('provider_select', { provider: state.provider });
      });
      card.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') card.click(); });
    });
  }

  async function init() {
    let status = null;
    try { status = await api('/api/setup/status'); } catch { status = null; }
    state.setup = status || { configured: false, onboardingDone: false, providers: [] };
    if (state.setup.providers?.length) {
      const local = state.setup.providers.find((p) => p.id === 'local');
      state.provider = state.setup.provider && state.setup.provider !== 'skip' ? state.setup.provider : (local ? 'local' : state.setup.providers[0].id);
    }
    if (state.setup.onboardingDone) {
      showNovicePanel();
      if (!state.setup.configured) toast('欢迎回来。当前未接入模型，本地引擎仍可继续。', '');
      return;
    }
    mountOnboarding();
  }

  function mountOnboarding() {
    document.body.insertAdjacentHTML('beforeend', onboardingHtml());
    const providers = state.setup.providers || [];
    providerCards(providers);
    const sel = providers.find((p) => p.id === state.provider);
    $('#weBase').value = state.setup.baseUrl || sel?.baseUrl || '';
    $('#weModel').value = state.setup.model || sel?.model || '';
    if (sel) {
      $('#weApiNote').innerHTML = `<b>${esc(sel.name)}</b>：${esc(sel.note || '')} <a class="we-link" href="${esc(sel.getKeyUrl)}" target="_blank" rel="noreferrer">打开控制台 ↗</a>`;
    }

    $('#weStart').addEventListener('click', () => { logEvent('onboarding_start'); showOnboardStep('api'); });
    $('#weBackWelcome').addEventListener('click', () => showOnboardStep('welcome'));
    $('#weBackApi').addEventListener('click', () => showOnboardStep('api'));

    $('#weTest').addEventListener('click', async () => {
      const btn = $('#weTest');
      btn.disabled = true;
      setStatus($('#weApiStatus'), '正在请求模型…', 'warn');
      try {
        const r = await api('/api/setup/test', {
          provider: state.provider,
          baseUrl: $('#weBase').value.trim(),
          apiKey: $('#weKey').value.trim(),
          model: $('#weModel').value.trim()
        });
        if (r.ok) {
          const reply = r.reply ? ` 返回：${r.reply}` : '';
          setStatus($('#weApiStatus'), `连接成功。${reply}`, 'ok');
          logEvent('model_test_ok', { provider: state.provider, model: $('#weModel').value.trim() });
        } else {
          setStatus($('#weApiStatus'), r.error?.message || '连接失败，请检查地址/key/模型名。', 'bad');
          logEvent('model_test_fail', { provider: state.provider, message: r.error?.message || 'unknown' });
        }
      } catch (e) {
        setStatus($('#weApiStatus'), e.message || String(e), 'bad');
      } finally { btn.disabled = false; }
    });

    $('#weSave').addEventListener('click', async () => {
      const btn = $('#weSave');
      btn.disabled = true;
      setStatus($('#weApiStatus'), '保存中…', 'warn');
      try {
        const r = await api('/api/setup/save', {
          provider: state.provider,
          baseUrl: $('#weBase').value.trim(),
          apiKey: $('#weKey').value.trim(),
          model: $('#weModel').value.trim()
        });
        if (!r.ok) throw new Error(r.error?.message || '保存失败');
        state.setup = r;
        logEvent('setup_save_ok', { provider: state.provider, model: $('#weModel').value.trim() });
        enterMain(false);
      } catch (e) {
        setStatus($('#weApiStatus'), e.message || String(e), 'bad');
        logEvent('setup_save_fail', { message: e.message || String(e) });
      } finally { btn.disabled = false; }
    });

    $('#weSkip').addEventListener('click', async () => {
      try { await api('/api/setup/save', { skipped: true }); } catch { /* ignore */ }
      logEvent('setup_skip');
      enterMain(false);
    });

    $('#weShowcaseFirst').addEventListener('click', () => { logEvent('onboarding_showcase_first'); enterMain(true); });
    $('#weGoalStart').addEventListener('click', () => { const v = $('#weGoal').value.trim(); if (!v) { toast('先写一句你想做的物件。', 'bad'); $('#weGoal').focus(); return; } enterMain(false, v); });
    $('#weGoalShowcase').addEventListener('click', () => enterMain(true));
    $('#weGoal').addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') $('#weGoalStart').click(); });
    $$('.we-chip').forEach((b) => b.addEventListener('click', () => { $('#weGoal').value = b.dataset.sample || ''; $('#weGoal').focus(); }));

    logEvent('onboarding_view', { configured: Boolean(state.setup.configured) });
  }

  function enterMain(showcase, goal) {
    const overlay = $('#weOnboard');
    if (overlay) overlay.remove();
    window.WishEDAView?.showBlank?.();
    showNovicePanel();
    if (showcase) {
      state.pendingGoal = '';
      runShowcase(false);
    } else if (goal) {
      state.pendingGoal = goal;
      state.goal = goal;
      renderGoal(goal);
      showHello();
    } else {
      state.pendingGoal = '';
      showHello();
    }
  }

  function startPendingGoal() {
    if (state.pendingGoal) {
      const goal = state.pendingGoal;
      state.pendingGoal = '';
      startWish(goal);
    } else {
      focusGoal();
    }
  }

  function showHello() {
    if (state.greeted) return;
    state.greeted = true;
    const modal = document.createElement('div');
    modal.className = 'we-modal';
    modal.id = 'weHello';
    modal.innerHTML = `
      <div class="we-modal-card">
        <div class="we-kicker">WishEDA · 已进入主界面</div>
        <h2>你好，我是 WishEDA。</h2>
        <p id="weHelloText">先不用急着懂电路。中间现在是空白工作台；你说清楚想做什么，我会先给一版概念包络，再逐个问关键选择。每选一次，中间先变，你确认后才写进计划。</p>
        <div class="we-actions" style="padding-top:0">
          <button class="we-btn primary" id="weTourStart">开始 60 秒导览</button>
          <button class="we-btn" id="weTourSkip">直接开始</button>
        </div>
        <div class="we-small" style="margin-top:12px">建议顺序：左侧许愿 → 中间 3D 检查 → 下方 BOM/交付物 → 下载交付包。</div>
      </div>`;
    document.body.appendChild(modal);
    $('#weTourStart').addEventListener('click', () => { modal.remove(); startTour(); });
    $('#weTourSkip').addEventListener('click', () => { modal.remove(); startPendingGoal(); });
    logEvent('greeting_modal');

    api('/api/setup/greeting', {}).then((r) => {
      const p = $('#weHelloText');
      if (!p) return;
      if (r?.ok && r.text) p.textContent = r.text;
      if (r?.warning) toast(r.warning, 'warn');
    }).catch(() => {});
  }

  function focusGoal() {
    const el = $('#nvGoal');
    if (el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  }

  const TOUR = [
    { target: '#nvPanel', title: '① 从这里说目标', text: '左侧最上方是新手许愿区。先写一句“想做什么”，不用懂电路；示例 chip 可以直接点。', place: 'right' },
    { target: '.stage', title: '② 中间看 3D', text: '选件和外壳会落到这里。拖拽旋转、滚轮缩放；“剖视 / 爆炸 / BOM 勾选”用来检查装配关系。', place: 'bottom' },
    { target: '#bomCard', title: '③ 下方看证据和交付', text: 'BOM、检查项、阻断项和交付包都在这一列。只有证据齐全的包才会显示“可人工打样”。', place: 'right' }
  ];

  function startTour() {
    state.tourStep = 0;
    let root = $('#weTour');
    if (!root) {
      document.body.insertAdjacentHTML('beforeend', `
        <div class="we-tour" id="weTour">
          <div class="we-spot" id="weSpot"></div>
          <div class="we-tour-card" id="weTourCard">
            <b id="weTourTitle"></b><p id="weTourText"></p>
            <div class="we-actions">
              <button class="we-btn primary small" id="weTourNext">下一步</button>
              <button class="we-btn ghost small" id="weTourEnd">跳过导览</button>
            </div>
          </div>
        </div>`);
      $('#weTourNext').addEventListener('click', () => {
        state.tourStep += 1;
        if (state.tourStep >= TOUR.length) { endTour(); return; }
        paintTour();
      });
      $('#weTourEnd').addEventListener('click', endTour);
      window.addEventListener('resize', () => { if ($('#weTour')) paintTour(); });
    }
    root = $('#weTour');
    root.classList.remove('we-hidden');
    paintTour();
  }

  function paintTour() {
    const step = TOUR[state.tourStep];
    if (!step) return;
    const target = $(step.target);
    const card = $('#weTourCard');
    const spot = $('#weSpot');
    if (!target || !card || !spot) return;
    target.scrollIntoView({ block: 'center', behavior: 'auto' });
    requestAnimationFrame(() => {
      const r = target.getBoundingClientRect();
      const pad = 8;
      spot.style.left = `${Math.max(4, r.left - pad)}px`;
      spot.style.top = `${Math.max(4, r.top - pad)}px`;
      spot.style.width = `${Math.min(window.innerWidth - 8, r.width + pad * 2)}px`;
      spot.style.height = `${Math.min(window.innerHeight - 8, r.height + pad * 2)}px`;
      $('#weTourTitle').textContent = step.title;
      $('#weTourText').textContent = step.text;
      const cw = Math.min(360, window.innerWidth - 28);
      let left;
      let top;
      if (step.place === 'bottom') {
        left = Math.max(14, Math.min(window.innerWidth - cw - 14, r.left + 24));
        top = Math.max(14, window.innerHeight - card.offsetHeight - 24);
      } else {
        left = step.place === 'right' ? r.right + 18 : r.left - cw - 18;
        left = Math.max(14, Math.min(window.innerWidth - cw - 14, left));
        top = Math.max(14, Math.min(window.innerHeight - card.offsetHeight - 14, r.top + 16));
      }
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
      const btn = $('#weTourNext');
      btn.textContent = state.tourStep === TOUR.length - 1 ? '开始许愿' : '下一步';
      logEvent('tour_step', { step: state.tourStep + 1, target: step.target });
    });
  }

  function endTour() {
    const root = $('#weTour');
    if (root) root.remove();
    startPendingGoal();
  }

  function showNovicePanel() {
    if ($('#nvPanel')) return;
    const aside = $('aside');
    if (!aside) return;
    const card = document.createElement('section');
    card.className = 'card nv-card';
    card.id = 'nvPanel';
    card.innerHTML = `
      <div class="nv-head"><b>新手许愿</b><span class="we-small" id="nvStage">第 1/5 步 · 说目标</span></div>
      <div class="nv-actions" style="margin:0 0 5px"><button class="nv-btn" id="nvRestartTop" title="清空当前会话，回到空白工作台">从头开始</button></div>
      <div class="nv-sub" id="nvSub">不知道元件型号也没关系。先写目标，再按推荐值回答几个问题。</div>
      <div class="nv-steps" id="nvSteps">
        <span class="nv-step on">目标</span><span class="nv-step">选件</span><span class="nv-step">设计</span><span class="nv-step">交付包</span><span class="nv-step">人工确认</span>
      </div>
      <div id="nvBody"></div>`;
    aside.insertBefore(card, aside.firstChild);
    $('#nvRestartTop').addEventListener('click', resetWish);
    renderGoal();
  }

  function resetWish() {
    state.sessionId = null;
    state.plan = null;
    state.pkg = null;
    state.pendingGoal = '';
    renderGoal();
    window.WishEDAView?.showBlank?.();
  }

  function setNvStage(index, text) {
    const s = $('#nvStage');
    if (s) s.textContent = `第 ${index}/5 步 · ${text}`;
    $$('#nvSteps .nv-step').forEach((el, i) => el.classList.toggle('on', i < index));
  }

  function renderGoal(goal = '') {
    state.goal = goal;
    state.answers = {};
    state.previewAnswers = {};
    state.qIndex = 0;
    state.pendingLabel = '';
    state.concept = null;
    state.chatHistory = [];
    state.chatBusy = false;
    state.agentMode = true;
    window.WishEDAView?.showBlank?.();
    setNvStage(1, '对话建模');
    const configured = Boolean(state.setup?.configured);
    const sub = $('#nvSub'); if (sub) sub.textContent = '直接说目标；每一句都会请求模型，元件/外壳/PCB 会热更新。';
    const modelLabel = configured
      ? (state.setup?.provider === 'local' ? '已接入本地模型' : `已接入 ${esc(state.setup?.model || '模型')}`)
      : '未接入模型：可先走问答模式';
    $('#nvBody').innerHTML = `
      <div class="nv-agent"><b>WishEDA · 对话建模</b><p>中间现在是空白工作台。直接说你想做什么；我会每句调用一次模型，把元件、外壳和 PCB 排版加到中间。<br><span class="nv-model ${configured ? 'on' : ''}">${modelLabel}</span><span class="nv-pro-badge" id="nvProBadge">嘉立创EDA：检测中…</span></p></div>
      <div class="nv-chat-log" id="nvChatLog">
        <div class="nv-msg agent"><b>WishEDA</b><p>先不用懂电路。比如：“做一个阳台温湿度计，ESP32-C3，SHT30，USB-C 供电，带小屏，透明磨砂外壳。”<br>然后再说：“屏幕放正面”“板子改成 60×40”“外壳开一个透气孔”。</p></div>
      </div>
      <textarea class="nv-goal nv-chat-input" id="nvChatInput" placeholder="一句一句说：先做什么？再加什么？哪里要改？"></textarea>
      <div class="we-chips" style="margin-top:6px">
        <button class="we-chip" data-nv-fill="做一个阳台温湿度计：ESP32-C3 主控，SHT30 传感器，USB-C 供电，带一块小屏，透明磨砂外壳。">温湿度计</button>
        <button class="we-chip" data-nv-fill="做一个桌面小风扇：USB-C 供电，三档按键，白色外壳，电机和扇叶要能看清。">桌面小风扇</button>
        <button class="we-chip" data-nv-fill="自动跟随行李架：替换原轮子，加电池和控制模块，遥控器跟随，带避障和急停。">跟随行李架</button>
      </div>
      <div class="nv-actions">
        <button class="nv-btn primary" id="nvChatSend">发给 Agent</button>
        <button class="nv-btn" id="nvStructured">改用问答选件</button>
        <button class="nv-btn" id="nvShowcase">看完整样板</button>
      </div>
      <div class="nv-empty" style="margin-top:7px">每句话都会请求你接入的模型；返回的是视觉仿真场景，不会自动下单，也不能直接当 Gerber/STL。</div>`;
    $$('#nvBody [data-nv-fill]').forEach((b) => b.addEventListener('click', () => {
      const input = $('#nvChatInput');
      if (input) { input.value = b.dataset.nvFill || ''; input.focus(); }
    }));
    $('#nvChatSend').addEventListener('click', () => {
      const v = ($('#nvChatInput').value || '').trim();
      if (!v) { toast('先说一句你想做什么。', 'bad'); $('#nvChatInput').focus(); return; }
      sendAgentMessage(v);
    });
    $('#nvChatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#nvChatSend')?.click(); }
    });
    $('#nvStructured').addEventListener('click', () => renderGoalForm(goal));
    $('#nvShowcase').addEventListener('click', () => runShowcase(false));
    refreshProBadge();
  }

  function renderGoalForm(goal = '') {
    state.agentMode = false;
    state.answers = {};
    state.previewAnswers = {};
    state.qIndex = 0;
    state.pendingLabel = '';
    state.concept = null;
    window.WishEDAView?.showBlank?.();
    setNvStage(1, '说目标');
    const sub = $('#nvSub'); if (sub) sub.textContent = '不知道元件型号也没关系。先写目标，再按推荐值回答几个问题。';
    $('#nvBody').innerHTML = `
      <div class="nv-agent"><b>WishEDA · 问答选件</b><p>先用一句话说目标，我再逐题问关键选择；这条路径可以生成设计计划和交付包检查。</p></div>
      <textarea class="nv-goal" id="nvGoal" placeholder="例如：阳台温湿度计，USB-C 供电，WiFi 上报，3D 打印外壳">${esc(goal)}</textarea>
      <div class="we-chips" style="margin-top:6px">
        <button class="we-chip" data-nv-sample="阳台温湿度计，USB-C 供电，WiFi 上报，3D 打印外壳，预算 50 元以内">温湿度计</button>
        <button class="we-chip" data-nv-sample="桌面空气质量小屏，检测温湿度和 PM2.5，USB-C 供电，带外壳">空气质量小屏</button>
        <button class="we-chip" data-nv-sample="自动跟随行李架，替换原轮子，加电池和控制模块，跟随遥控器，带避障">跟随行李架</button>
      </div>
      <div class="nv-actions">
        <button class="nv-btn primary" id="nvStart">开始许愿</button>
        <button class="nv-btn" id="nvAgentMode">回到对话建模</button>
        <button class="nv-btn" id="nvShowcase">看完整样板</button>
      </div>
      <div class="nv-empty" style="margin-top:7px">中间现在是空白工作台。你写下目标后，才会出现第一版概念包络；样板是已验证参考产品，不会默认加载。</div>`;
    $$('#nvBody [data-nv-sample]').forEach((b) => b.addEventListener('click', () => {
      const input = $('#nvGoal');
      if (input) { input.value = b.dataset.nvSample || ''; input.focus(); }
    }));
    $('#nvStart').addEventListener('click', () => {
      const v = ($('#nvGoal').value || '').trim();
      if (!v) { toast('先写一句你想做的物件。', 'bad'); $('#nvGoal').focus(); return; }
      startWish(v);
    });
    $('#nvAgentMode').addEventListener('click', () => renderGoal(goal));
    $('#nvShowcase').addEventListener('click', () => runShowcase(false));
  }

  function appendChat(role, text, kind = '', changes = null) {
    const log = $('#nvChatLog');
    if (!log) return null;
    const el = document.createElement('div');
    el.className = `nv-msg ${role} ${kind}`.trim();
    el.innerHTML = `<b>${role === 'user' ? '你' : 'WishEDA'}</b><p>${esc(text)}</p>${Array.isArray(changes) && changes.length ? `<ul>${changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}`;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  async function sendAgentMessage(message) {
    if (state.chatBusy) return;
    state.chatBusy = true;
    appendChat('user', message);
    const input = $('#nvChatInput');
    if (input) input.value = '';
    const btn = $('#nvChatSend');
    if (btn) { btn.disabled = true; btn.textContent = '模型正在画…'; }
    const typing = appendChat('agent', '正在把这句话变成场景…', 'typing');
    const typingStart = Date.now();
    const typingTimer = setInterval(() => {
      const p = typing?.querySelector?.('p');
      if (p) p.textContent = `模型正在画… ${Math.round((Date.now() - typingStart) / 1000)}s（本机大模型越忙越慢）`;
    }, 1000);
    state.chatHistory.push({ role: 'user', content: message });
    try {
      const summary = state.concept ? {
        title: state.concept.title,
        product: state.concept.kind,
        envelope: state.concept.envelope,
        components: (state.concept.parts || []).map((p) => ({
          id: p.id, label: p.label, kind: p.kind || p.id, size: p.size, pos: p.pos, color: p.color
        })),
        pcb: state.concept.pcb
      } : null;
      const r = await api('/api/wish/chat', {
        message,
        history: state.chatHistory.slice(-8),
        state: summary,
        context: {
          projectFile: state.proProjectFile || null,
          pcb: state.proPcb || null
        }
      });
      if (!r.ok) throw new Error(r.error?.message || '模型没有返回场景');
      const engine = window.WishEDAConcept;
      if (!engine?.fromAgent) throw new Error('页面缺少对话场景转换器');
      const concept = engine.fromAgent(r.spec, state.concept);
      state.goal = r.spec.goal || message;
      const isWriteProposal = Boolean(r.writeProposal);
      const noScene = !concept.parts.length && (r.spec?.handoff?.required || isWriteProposal);
      if (!noScene) {
        state.concept = concept;
        window.WishEDAView?.renderConcept?.(concept);
      }
      typing?.remove();
      clearInterval(typingTimer);
      const shownChanges = noScene ? (r.spec?.changes || []) : concept.changes;
      appendChat('agent', r.reply || '已更新场景。', 'ok', shownChanges);
      const badge = document.createElement('div');
      badge.className = 'nv-agent-meta';
      badge.textContent = isWriteProposal
        ? '受控试移提案 · 未执行 · 等待你确认'
        : (noScene
          ? `未调用视觉模型 · 专业工具交接${r.ms ? ` · ${(r.ms / 1000).toFixed(1)}s` : ''}`
          : `模型已调用${r.ms ? ` · ${(r.ms / 1000).toFixed(1)}s` : ''} · ${concept.parts.length} 个元件${concept.pcb ? ' · PCB 已排版' : ''}`);
      $('#nvChatLog')?.appendChild(badge);
      if (r.writeProposal) appendWriteCard(r.writeProposal, r.professional || r.spec?.professional);
      else if (r.spec?.handoff?.required) appendProCard(r.professional || r.spec.professional, r.spec.handoff);
      else if ($('#nvChatLog')) $('#nvChatLog').scrollTop = $('#nvChatLog').scrollHeight;
      state.chatHistory.push({ role: 'assistant', content: r.reply || '已更新场景。' });
      logEvent('agent_chat', { message, parts: noScene ? 0 : concept.parts.length, pcb: Boolean(concept.pcb), handoff: Boolean(noScene), writeProposal: isWriteProposal, ms: r.ms });
    } catch (e) {
      typing?.remove();
      clearInterval(typingTimer);
      appendChat('agent', `这次没画出来：${e.message || e}`, 'bad');
      logEvent('agent_chat_fail', { message, error: e.message || String(e) });
    } finally {
      clearInterval(typingTimer);
      state.chatBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = '发给 Agent'; }
      if ($('#nvChatSend')) $('#nvChatSend').disabled = false;
    }
  }

  function applyConcept(stage = 'question', pendingLabel = '', keepChanges = false) {
    const engine = window.WishEDAConcept;
    if (!engine) return;
    const previousChanges = state.concept?.changes;
    const concept = engine.build({
      goal: state.goal,
      session: state.session,
      answers: state.previewAnswers,
      stage,
      pendingLabel
    });
    concept.changes = keepChanges && previousChanges?.length
      ? previousChanges
      : engine.diff(state.concept, concept);
    state.concept = concept;
    window.WishEDAView?.renderConcept?.(concept);
    const line = document.getElementById('nvAgentLine');
    if (line) line.textContent = `${concept.brief.type} · ${concept.brief.progress}`;
  }

  async function startWish(goal) {
    if (state.busy) return;
    state.busy = true;
    state.goal = goal;
    state.sessionId = null;
    state.session = null;
    state.plan = null;
    state.answers = {};
    state.previewAnswers = {};
    state.qIndex = 0;
    state.pendingLabel = '';
    state.concept = null;
    window.WishEDAView?.showBlank?.();
    setNvStage(1, '识别目标');
    $('#nvBody').innerHTML = `<div class="nv-summary">先给你一版概念包络；再逐题确认关键选择。</div>`;
    applyConcept('goal');
    try {
      const r = await api('/api/wish/start', { goal });
      if (!r.ok) throw new Error(r.error?.message || '启动许愿失败');
      state.sessionId = r.sessionId;
      state.session = r.session;
      logEvent('wish_start', { goal, sessionId: r.sessionId, classification: r.session?.classification });
      applyConcept('question', '识别到关键问题', true);
      if (r.session?.questions?.length) {
        renderQuestions(r.session);
      } else {
        await answerAndPlan({}, false);
      }
    } catch (e) {
      renderError('许愿没有启动', e.message || String(e));
      logEvent('wish_start_fail', { message: e.message || String(e) });
    } finally { state.busy = false; }
  }

  function renderQuestions(session) {
    setNvStage(2, '逐题确认');
    const qs = session?.questions || [];
    if (!qs.length) return;
    state.qIndex = Math.max(0, Math.min(state.qIndex || 0, qs.length - 1));
    const q = qs[state.qIndex];
    const selected = state.previewAnswers?.[q.id] || q.defaultId;
    const brief = state.concept?.brief || {};
    const body = $('#nvBody');
    body.innerHTML = `
      <div class="nv-agent"><b>WishEDA</b><p>${esc(brief.heard ? `我听到：${brief.heard}` : '先确认一个关键选择。')}<br><span id="nvAgentLine">${esc(brief.type || '')} · ${esc(brief.progress || '')}</span>。这一步只问一个，选完先看中间变化，再确认。</p></div>
      <div class="nv-q" data-qid="${esc(q.id)}">
        <div class="nv-qhead"><b>${esc(q.prompt || q.id)}</b><span>${state.qIndex + 1}/${qs.length}</span></div>
        <span class="why">${esc(q.why || '')}</span>
        ${(q.options || []).map((o) => {
          const checked = o.id === selected;
          return `<label class="nv-opt${checked ? ' sel' : ''}"><input type="radio" name="q_${esc(q.id)}" value="${esc(o.id)}" ${checked ? 'checked' : ''}><span>${esc(o.label)}<small>${esc(o.detail || '')}${o.recommended ? ' · 推荐' : ''}</small></span></label>`;
        }).join('')}
      </div>
      <div class="nv-actions">
        <button class="nv-btn primary" id="nvConfirmQ">${state.qIndex >= qs.length - 1 ? '确认并生成设计计划' : '确认这个选择，问下一个'}</button>
        ${state.qIndex > 0 ? '<button class="nv-btn" id="nvPrevQ">上一个</button>' : ''}
        <button class="nv-btn" id="nvDefaults">全部用推荐值</button>
      </div>
      <div class="nv-empty" style="margin-top:6px">点选项只改中间预览；点“确认”才写入设计计划。不懂就点“全部用推荐值”。</div>`;
    $$('.nv-opt').forEach((el) => el.addEventListener('click', () => {
      $$('.nv-opt', el.parentElement).forEach((x) => x.classList.remove('sel'));
      el.classList.add('sel');
      const input = $('input', el);
      if (!input) return;
      if (state.previewAnswers?.[q.id] === input.value) return;
      state.previewAnswers = { ...state.answers, [q.id]: input.value };
      state.pendingLabel = q.options.find((x) => x.id === input.value)?.label || '';
      applyConcept('question', state.pendingLabel);
    }));
    $('#nvConfirmQ').addEventListener('click', () => {
      const checked = $(`input[name="q_${CSS.escape(q.id)}"]:checked`);
      if (!checked) { toast('先选一个选项。', 'bad'); return; }
      const chosenLabel = q.options.find((x) => x.id === checked.value)?.label || checked.value;
      const alreadyPreviewed = state.previewAnswers?.[q.id] === checked.value;
      state.previewAnswers = { ...state.answers, [q.id]: checked.value };
      if (!alreadyPreviewed) {
        state.pendingLabel = chosenLabel;
        applyConcept('question', chosenLabel);
      }
      state.answers = { ...state.answers, [q.id]: checked.value };
      state.previewAnswers = { ...state.answers };
      state.pendingLabel = '';
      if (state.qIndex >= qs.length - 1) {
        answerAndPlan(state.answers, false);
      } else {
        state.qIndex += 1;
        applyConcept('question', '已确认，进入下一题', true);
        renderQuestions(state.session);
      }
    });
    if ($('#nvPrevQ')) $('#nvPrevQ').addEventListener('click', () => {
      state.qIndex = Math.max(0, state.qIndex - 1);
      state.previewAnswers = { ...state.answers };
      state.pendingLabel = '';
      applyConcept('question', '回到上一题');
      renderQuestions(state.session);
    });
    $('#nvDefaults').addEventListener('click', () => {
      const all = {};
      qs.forEach((item) => { all[item.id] = item.defaultId; });
      state.answers = { ...all };
      state.previewAnswers = { ...all };
      state.pendingLabel = '全部推荐值';
      applyConcept('question', '全部推荐值');
      answerAndPlan(all, true);
    });
  }

  async function answerAndPlan(answers, acceptDefaults) {
    if (state.busy) return;
    state.busy = true;
    state.answers = { ...answers };
    state.previewAnswers = { ...answers };
    applyConcept('question', '准备生成计划');
    setNvStage(3, '生成设计计划');
    $('#nvBody').innerHTML = `<div class="nv-summary">正在把确认过的选择落到元件、BOM 和检查项…</div>`;
    try {
      const a = await api('/api/wish/answer', { sessionId: state.sessionId, answers, acceptDefaults });
      if (!a.ok) throw new Error(a.error?.message || '答案没有通过校验');
      state.session = a.session;
      logEvent('wish_answer', { sessionId: state.sessionId, acceptDefaults, answers });
      const p = await api('/api/wish/plan', { sessionId: state.sessionId });
      state.session = p.session || state.session;
      state.plan = p;
      logEvent('wish_plan', { sessionId: state.sessionId, ok: p.ok, stage: p.stage, status: p.summary?.planningReady });
      if (!p.ok) { renderPlanBlocked(p); return; }
      renderPlan(p);
    } catch (e) {
      renderError('设计计划没有生成', e.message || String(e));
      logEvent('wish_plan_fail', { message: e.message || String(e) });
    } finally { state.busy = false; }
  }

  function summaryRows(summary, session) {
    if (!summary) return '';
    const checks = Array.isArray(summary.checks) ? summary.checks : [];
    const count = (status) => checks.filter((c) => c.status === status).length;
    const checkText = checks.length
      ? `${count('pass')} 通过 / ${count('fail')} 失败 / ${checks.length - count('pass') - count('fail')} 待执行`
      : '—';
    const domain = session?.classification?.label || summary.domain || '待识别';
    const rows = [
      ['领域', domain],
      ['BOM', `${summary.bom?.lines ?? summary.bomLines ?? '—'} 行 / ${summary.bom?.qty ?? summary.totalQty ?? '—'} 件`],
      ['估算', summary.bom?.totalCny != null ? money(summary.bom.totalCny) : (summary.totalCny != null ? money(summary.totalCny) : '—')],
      ['检查', checkText]
    ];
    return rows.map(([k, v]) => `<div><b>${esc(k)}：</b>${esc(v)}</div>`).join('');
  }

  function renderPlan(result) {
    setNvStage(3, '设计计划已生成');
    state.previewAnswers = { ...state.answers };
    applyConcept('plan', '设计计划已生成');
    const s = result.summary || {};
    const gates = s.gates || {};
    const gateLabel = { planning: '计划自洽', schematic: '原理图', pcb: 'PCB', drc: 'DRC', manufacturing: '生产资料', production: '量产放行' };
    const gateRows = Object.entries(gates)
      .filter(([k]) => k !== 'reason')
      .map(([k, v]) => `<li>${esc(gateLabel[k] || k)}：<span class="${v === 'pass' ? 'nv-ok' : (v === 'not-run' ? 'nv-warn' : 'nv-bad')}">${esc(v)}</span></li>`)
      .join('');
    $('#nvBody').innerHTML = `
      <div class="nv-summary">${summaryRows(s, result.session)}</div>
      <ul class="nv-list">${gateRows || '<li>制造门禁：未提供</li>'}</ul>
      <div class="nv-empty" style="margin-top:7px">这是<b>设计计划</b>，不是可生产文件。下一步会按证据生成交付包；缺 Gerber/坐标/DRC 时会明确 blocked。</div>
      <div class="nv-actions">
        <button class="nv-btn primary" id="nvPackage">生成制造交付包</button>
        <button class="nv-btn" id="nvShowcase2">看完整样板</button>
        <button class="nv-btn" id="nvRestart">换一个目标</button>
      </div>`;
    $('#nvPackage').addEventListener('click', () => runPackage(false));
    $('#nvShowcase2').addEventListener('click', () => runShowcase(false));
    $('#nvRestart').addEventListener('click', () => { state.sessionId = null; state.plan = null; renderGoal(); });
  }

  function renderPlanBlocked(result) {
    setNvStage(3, '目标需要评估');
    state.previewAnswers = { ...state.answers };
    applyConcept('blocked', '目标需要评估');
    const s = result.summary || result.session?.assessmentSummary || {};
    $('#nvBody').innerHTML = `
      <div class="nv-summary">
        <div><b>状态：</b><span class="nv-warn">${esc(result.stage || 'blocked')}</span></div>
        <div><b>原因：</b>${esc(result.error?.message || result.message || '当前目标超出已支持的领域')}</div>
        ${s.verdict ? `<div><b>评估：</b>${esc(s.verdict)}</div>` : ''}
        ${s.reasons ? `<div><b>关键缺口：</b>${esc(Array.isArray(s.reasons) ? s.reasons.join('；') : s.reasons)}</div>` : ''}
      </div>
      <div class="nv-empty" style="margin-top:7px">这种情况不会产出伪造的 PCB/Gerber。可以改用低电压、单板、USB 供电的目标，或先看已验证样板。</div>
      <div class="nv-actions">
        <button class="nv-btn primary" id="nvShowcase3">看完整样板</button>
        <button class="nv-btn" id="nvRestart2">换一个目标</button>
      </div>`;
    $('#nvShowcase3').addEventListener('click', () => runShowcase(false));
    $('#nvRestart2').addEventListener('click', () => { state.sessionId = null; state.plan = null; renderGoal(); });
  }

  function checkStats(verification) {
    const list = Array.isArray(verification?.checks) ? verification.checks : [];
    if (!list.length) return '见交付包内 verification.json';
    const pass = list.filter((c) => c.status === 'pass').length;
    const fail = list.filter((c) => c.status === 'fail').length;
    const notRun = list.filter((c) => c.status === 'not-run').length;
    const warn = list.filter((c) => c.status === 'warn').length;
    return `${pass} 通过 / ${fail} 失败 / ${notRun} 未跑${warn ? ` / ${warn} 警告` : ''}`;
  }

  async function runPackage(confirmSubmit = false) {
    if (!state.sessionId || state.busy) return;
    state.busy = true;
    setNvStage(4, confirmSubmit ? '记录人工确认' : '生成交付包');
    $('#nvBody').innerHTML = `<div class="nv-summary">正在生成 BOM、外壳 STL、装配说明、检查清单…</div>`;
    try {
      const r = await api('/api/wish/package', { sessionId: state.sessionId, confirmSubmit });
      state.pkg = r;
      logEvent(confirmSubmit ? 'wish_confirm' : 'wish_package', { sessionId: state.sessionId, ok: r.ok, status: r.status });
      renderPackage(r, confirmSubmit);
    } catch (e) {
      renderError('交付包生成失败', e.message || String(e));
      logEvent('wish_package_fail', { message: e.message || String(e) });
    } finally { state.busy = false; }
  }

  function renderPackage(r, confirmed) {
    const status = r.status || (r.ok ? 'unknown' : 'blocked');
    const ready = r.prototypeOrderReady === true || status === 'ready-for-prototype-order';
    const blocked = status === 'blocked' || status === 'PACKAGE_DOMAIN_NOT_READY';
    setNvStage(confirmed ? 5 : 4, confirmed ? '人工确认已记录' : (ready ? '可人工打样' : '交付包已生成'));
    const blockers = Array.isArray(r.blockers) ? r.blockers : (Array.isArray(r.manifest?.blockers) ? r.manifest.blockers : []);
    const checkText = checkStats(r.verification);
    $('#nvBody').innerHTML = `
      <div class="nv-summary">
        <div><b>状态：</b><span class="${ready ? 'nv-ok' : 'nv-warn'}">${esc(status)}</span></div>
        <div><b>检查：</b>${esc(checkText)}</div>
        <div><b>自动提交：</b>${r.autoSubmitted ? '是' : '否'} · <b>需人工上传：</b>${r.manualUploadRequired === false ? '否' : '是'}</div>
      </div>
      ${blockers.length ? `<ul class="nv-list">${blockers.slice(0, 6).map((b) => `<li class="nv-bad">阻断：${esc(typeof b === 'string' ? b : (b.message || b.code || JSON.stringify(b)))}</li>`).join('')}</ul>` : ''}
      ${blocked ? `<div class="nv-empty" style="margin-top:7px"><b>这是试装/评估包，不能直接当生产文件。</b> 缺 Gerber、坐标或 DRC 时 WishEDA 不会伪造。</div>` : ''}
      <div class="nv-actions">
        ${r.downloadUrl ? `<a class="nv-btn primary" href="${esc(r.downloadUrl)}" download>下载交付包 ZIP</a>` : ''}
        ${r.previewUrl ? `<a class="nv-btn" href="${esc(r.previewUrl)}" target="_blank" rel="noreferrer">看装配说明书</a>` : ''}
        ${blocked ? `<button class="nv-btn" id="nvShowcaseBlocked">看能打样的完整样板</button>` : ''}
        ${ready && !confirmed ? `<button class="nv-btn" id="nvConfirm">我已人工确认，记录提交意向</button>` : ''}
        <button class="nv-btn" id="nvBackPlan">回看计划</button>
      </div>
      <div class="nv-empty" style="margin-top:7px">下载后请自己打开 JLC-ORDER / 装配说明核对；提交嘉立创前必须人工确认，WishEDA 不代下单。</div>`;
    if ($('#nvConfirm')) $('#nvConfirm').addEventListener('click', () => runPackage(true));
    if ($('#nvShowcaseBlocked')) $('#nvShowcaseBlocked').addEventListener('click', () => runShowcase(false));
    $('#nvBackPlan').addEventListener('click', () => { if (state.plan?.ok) renderPlan(state.plan); else renderGoal(); });
  }

  async function runShowcase(confirmSubmit = false) {
    if (state.busy) return;
    state.busy = true;
    if (!state.sessionId) showNovicePanel();
    setNvStage(confirmSubmit ? 5 : 4, confirmSubmit ? '记录人工确认' : '生成完整样板');
    $('#nvBody').innerHTML = `<div class="nv-summary">正在对已验证参考产品生成完整交付包（BOM / Gerber / 坐标 / STL / 装配说明）…</div>`;
    try {
      const r = await api('/api/showcase/package', { confirmSubmit: Boolean(confirmSubmit) });
      logEvent(confirmSubmit ? 'showcase_confirm' : 'showcase_package', { ok: r.ok, status: r.status, prototypeOrderReady: r.prototypeOrderReady });
      state.pkg = r;
      await window.WishEDAView?.loadDemo?.();
      const ready = r.prototypeOrderReady === true || r.status === 'ready-for-prototype-order';
      const confirmed = r.manifest?.submission?.confirmedByUser === true;
      const blockers = Array.isArray(r.blockers) ? r.blockers : (Array.isArray(r.manifest?.blockers) ? r.manifest.blockers : []);
      const checkText = checkStats(r.verification);
      const warns = Array.isArray(r.verification?.checks) ? r.verification.checks.filter((c) => c.status === 'warn') : [];
      setNvStage(confirmed ? 5 : 4, confirmed ? '人工确认已记录' : (ready ? '样板可人工打样' : '样板未通过'));
      $('#nvBody').innerHTML = `
        <div class="nv-summary">
          <div><b>样板：</b>智能环境节点（仓库内已验证）</div>
          <div><b>状态：</b><span class="${ready ? 'nv-ok' : 'nv-bad'}">${esc(r.status || 'unknown')}</span></div>
          <div><b>检查：</b>${esc(checkText)}</div>
          <div><b>人工确认：</b>${confirmed ? '已记录提交意向' : '未确认'} · <b>自动提交：</b>否</div>
          <div><b>量产：</b>不自动放行；仅支持人工打样确认。</div>
        </div>
        ${warns.length ? `<div class="nv-empty" style="margin-top:7px"><b>警告：</b>${esc(warns.map((c) => `${c.id} ${c.title}：${c.detail || ''}`).join('；'))}<br>Gerber/BOM/坐标/STL 仍可人工打样；EDA 源工程快照不在便携包内，二次编辑请回仓库。</div>` : ''}
        ${blockers.length ? `<ul class="nv-list">${blockers.slice(0, 6).map((b) => `<li class="nv-bad">${esc(typeof b === 'string' ? b : (b.message || b.code || JSON.stringify(b)))}</li>`).join('')}</ul>` : ''}
        <div class="nv-actions">
          ${r.downloadUrl ? `<a class="nv-btn primary" href="${esc(r.downloadUrl)}" download>下载完整样板包</a>` : ''}
          ${r.previewUrl ? `<a class="nv-btn" href="${esc(r.previewUrl)}" target="_blank" rel="noreferrer">看装配说明书</a>` : ''}
          ${ready && !confirmed ? `<button class="nv-btn" id="nvConfirmShowcase">我已人工确认，记录提交意向</button>` : ''}
          <button class="nv-btn" id="nvAfterShowcase">做我自己的目标</button>
        </div>
        <div class="nv-empty" style="margin-top:7px">打开包里的 <b>README.md → CHECKLIST.md → JLC-ORDER.md → assembly-manual.html</b>，按顺序核对再人工提交。WishEDA 不代下单。</div>`;
      if ($('#nvConfirmShowcase')) $('#nvConfirmShowcase').addEventListener('click', () => runShowcase(true));
      $('#nvAfterShowcase').addEventListener('click', () => { state.sessionId = null; state.plan = null; renderGoal(); });
    } catch (e) {
      renderError('样板包生成失败', e.message || String(e));
    } finally { state.busy = false; }
  }

  function renderError(title, message) {
    setNvStage(1, '需要处理');
    $('#nvBody').innerHTML = `
      <div class="nv-summary"><div><b>${esc(title)}</b></div><div class="nv-bad">${esc(message)}</div></div>
      <div class="nv-actions"><button class="nv-btn" id="nvRetryGoal">重新开始</button></div>`;
    $('#nvRetryGoal').addEventListener('click', () => { state.sessionId = null; state.plan = null; renderGoal(); });
  }

  window.addEventListener('load', () => {
    setTimeout(() => { init().catch((e) => toast(`新手引导启动失败：${e.message || e}`, 'bad')); }, 120);
  });
})();


