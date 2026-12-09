/* WishEDA 视觉仿真零件：用程序化几何画出“像实物”的模块，而不是一排方块。
 * 边界：这是沟通/检查用的视觉仿真，不是 CAD/B-rep，也不是可制造模型。
 */
(() => {
  'use strict';

  const KINDS = new Set([
    'pcb', 'mcu', 'sensor', 'usb', 'display', 'battery', 'motor', 'wheel', 'shell',
    'antenna', 'button', 'relay', 'fan', 'speaker', 'camera', 'lidar', 'servo',
    'driver', 'connector', 'led', 'generic'
  ]);

  const DEFAULTS = {
    pcb: '#1c6b45', mcu: '#1d2329', sensor: '#e6e3da', usb: '#b9c0c6', display: '#111820',
    battery: '#5b8fd6', motor: '#6d7780', wheel: '#1b1e22', shell: '#b9d8e8', antenna: '#c8943e',
    button: '#d24b45', relay: '#2f6fb0', fan: '#2a3138', speaker: '#3a4046', camera: '#26303a',
    lidar: '#242a31', servo: '#2b6faf', driver: '#161a1e', connector: '#20262d', led: '#65ff9a',
    generic: '#6fb7d8'
  };

  function normKind(kind, id = '') {
    const k = String(kind || '').toLowerCase();
    if (KINDS.has(k)) return k;
    const t = `${k} ${id}`.toLowerCase();
    if (/board|pcb|电路板/.test(t)) return 'pcb';
    if (/mcu|esp|主控|芯片/.test(t)) return 'mcu';
    if (/sensor|传感|温湿度/.test(t)) return 'sensor';
    if (/usb|type-?c|接口/.test(t)) return 'usb';
    if (/screen|display|oled|lcd|屏/.test(t)) return 'display';
    if (/battery|电池/.test(t)) return 'battery';
    if (/wheel|轮/.test(t)) return 'wheel';
    if (/motor|电机/.test(t)) return 'motor';
    if (/shell|case|housing|lid|外壳|盖/.test(t)) return 'shell';
    if (/antenna|天线/.test(t)) return 'antenna';
    if (/button|按键|开关/.test(t)) return 'button';
    if (/lidar|激光|避障/.test(t)) return 'lidar';
    if (/speaker|喇叭|扬声/.test(t)) return 'speaker';
    if (/camera|摄像|镜头/.test(t)) return 'camera';
    if (/led|灯/.test(t)) return 'led';
    return 'generic';
  }

  function num(v, d) {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  }

  function colorOf(THREE, value, fallback) {
    try { return new THREE.Color(value || fallback || '#62c9ff'); } catch { return new THREE.Color(fallback || '#62c9ff'); }
  }

  function mat(THREE, color, opts = {}) {
    const m = new THREE.MeshStandardMaterial({
      color: colorOf(THREE, color, opts.fallback),
      roughness: opts.roughness == null ? 0.52 : opts.roughness,
      metalness: opts.metalness == null ? 0.12 : opts.metalness,
      transparent: Boolean(opts.transparent),
      opacity: opts.opacity == null ? 1 : opts.opacity,
      emissive: opts.emissive ? colorOf(THREE, opts.emissive) : new THREE.Color(0),
      emissiveIntensity: opts.emissiveIntensity == null ? 0 : opts.emissiveIntensity,
      side: opts.side || THREE.FrontSide,
      depthWrite: opts.depthWrite == null ? !opts.transparent : opts.depthWrite
    });
    if (opts.map) {
      m.map = opts.map;
      m.needsUpdate = true;
    }
    return m;
  }

  function roundedGeo(THREE, w, d, h, r = 1) {
    const rr = Math.max(0.05, Math.min(r, Math.min(w, d) * 0.22, h * 0.45));
    const shape = new THREE.Shape();
    const x = -w / 2;
    const y = -d / 2;
    shape.moveTo(x + rr, y);
    shape.lineTo(x + w - rr, y);
    shape.quadraticCurveTo(x + w, y, x + w, y + rr);
    shape.lineTo(x + w, y + d - rr);
    shape.quadraticCurveTo(x + w, y + d, x + w - rr, y + d);
    shape.lineTo(x + rr, y + d);
    shape.quadraticCurveTo(x, y + d, x, y + d - rr);
    shape.lineTo(x, y + rr);
    shape.quadraticCurveTo(x, y, x + rr, y);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: h,
      bevelEnabled: true,
      bevelSize: rr * 0.45,
      bevelThickness: rr * 0.45,
      bevelSegments: 2,
      curveSegments: 4
    });
    geo.center();
    return geo;
  }

  let THREE_LIB = null;

  function addMesh(parent, geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const m = new THREE_LIB.Mesh(geo, material);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = false;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  function shapeRoundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function textTexture(THREE, lines, opts = {}) {
    const W = opts.w || 512;
    const H = opts.h || 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = opts.bg || 'rgba(0,0,0,0)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = opts.align || 'center';
    ctx.textBaseline = 'middle';
    const family = '"Microsoft YaHei", "Segoe UI", sans-serif';
    const items = Array.isArray(lines) ? lines : [{ text: lines }];
    const total = items.reduce((n, it) => n + (it.size || 36) * 1.25, 0);
    let y = H / 2 - total / 2;
    for (const it of items) {
      const size = it.size || 36;
      y += size * 0.62;
      ctx.fillStyle = it.color || opts.fg || '#e9f6ff';
      ctx.font = `${it.weight || 700} ${size}px ${family}`;
      ctx.fillText(String(it.text || ''), opts.align === 'left' ? 18 : W / 2, y);
      y += size * 0.63;
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function drawPcb(ctx, x, y, w, h, pcb, opts = {}) {
    const bw = Math.max(10, num(pcb?.size?.[0], 50));
    const bd = Math.max(10, num(pcb?.size?.[1], 38));
    const px = (mx) => x + ((mx + bw / 2) / bw) * w;
    const py = (my) => y + ((my + bd / 2) / bd) * h;
    ctx.save();
    shapeRoundRect(ctx, x, y, w, h, Math.min(w, h) * 0.045);
    ctx.fillStyle = opts.bg || '#0b3f2b';
    ctx.fill();
    ctx.save();
    shapeRoundRect(ctx, x, y, w, h, Math.min(w, h) * 0.045);
    ctx.clip();

    // 阻焊下的细网格，模拟玻纤板
    ctx.globalAlpha = 0.12;
    ctx.strokeStyle = '#7fd3a6';
    ctx.lineWidth = 0.6;
    const step = Math.max(6, w / 36);
    for (let gx = x + step; gx < x + w; gx += step) {
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke();
    }
    for (let gy = y + step; gy < y + h; gy += step) {
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 丝印边框与标题
    ctx.strokeStyle = 'rgba(235,255,245,.7)';
    ctx.lineWidth = Math.max(0.8, w / 500);
    shapeRoundRect(ctx, x + w * 0.025, y + h * 0.03, w * 0.95, h * 0.94, Math.min(w, h) * 0.03);
    ctx.stroke();
    ctx.fillStyle = 'rgba(235,255,245,.9)';
    ctx.font = `700 ${Math.max(8, w / 34)}px "Segoe UI", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(opts.title || 'WishEDA', x + w * 0.05, y + h * 0.055);
    ctx.font = `500 ${Math.max(6, w / 58)}px "Segoe UI", sans-serif`;
    ctx.fillText(`${pcb?.layers || 2}L · ${bw}×${bd}mm · 视觉仿真`, x + w * 0.05, y + h * 0.115);

    // 走线：先画暗底再画铜色，形成轻微立体感
    const traces = Array.isArray(pcb?.traces) ? pcb.traces : [];
    for (const pass of [{ color: 'rgba(8,22,16,.55)', width: Math.max(4, w / 120) }, { color: '#d5a24b', width: Math.max(1.5, w / 320) }]) {
      ctx.strokeStyle = pass.color;
      ctx.lineWidth = pass.width;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const t of traces) {
        if (!Array.isArray(t) || t.length < 2) continue;
        ctx.beginPath();
        t.forEach((p, i) => {
          const sx = px(p[0]);
          const sy = py(p[1]);
          if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
        });
        ctx.stroke();
      }
    }

    // 焊盘 / 过孔
    for (const t of traces) {
      if (!Array.isArray(t)) continue;
      for (const p of [t[0], t[t.length - 1]]) {
        if (!Array.isArray(p)) continue;
        const sx = px(p[0]);
        const sy = py(p[1]);
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(2, w / 150), 0, Math.PI * 2);
        ctx.fillStyle = '#e5bc63'; ctx.fill();
        ctx.beginPath(); ctx.arc(sx, sy, Math.max(0.8, w / 500), 0, Math.PI * 2);
        ctx.fillStyle = '#243027'; ctx.fill();
      }
    }

    // 元件 footprint 与丝印
    const comps = Array.isArray(pcb?.components) ? pcb.components : [];
    for (const c of comps) {
      const cw = Math.max(2, (num(c.w, 4) / bw) * w);
      const ch = Math.max(2, (num(c.h, 3) / bd) * h);
      const cx = px(num(c.x, 0));
      const cy = py(num(c.y, 0));
      ctx.fillStyle = c.kind === 'display' ? 'rgba(10,16,22,.92)' : 'rgba(18,24,27,.92)';
      shapeRoundRect(ctx, cx - cw / 2, cy - ch / 2, cw, ch, Math.min(cw, ch) * 0.12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(218,255,238,.55)';
      ctx.lineWidth = Math.max(0.6, w / 700);
      ctx.stroke();
      ctx.fillStyle = 'rgba(235,255,245,.88)';
      ctx.font = `600 ${Math.max(5, Math.min(cw, ch) * 0.38)}px "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(c.ref || ''), cx, cy);
    }

    // 四角安装孔
    const hr = Math.max(2.5, w / 100);
    for (const [mx, my] of [[x + w * 0.08, y + h * 0.12], [x + w * 0.92, y + h * 0.12], [x + w * 0.08, y + h * 0.88], [x + w * 0.92, y + h * 0.88]]) {
      ctx.beginPath(); ctx.arc(mx, my, hr, 0, Math.PI * 2);
      ctx.fillStyle = '#d9b45f'; ctx.fill();
      ctx.beginPath(); ctx.arc(mx, my, hr * 0.5, 0, Math.PI * 2);
      ctx.fillStyle = '#08110d'; ctx.fill();
    }
    ctx.restore();
    ctx.restore();
  }

  function pcbTexture(THREE, w, d, pcb) {
    const W = 1024;
    const H = Math.max(256, Math.round(W * Math.max(0.25, Math.min(1.6, d / w))));
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    drawPcb(c.getContext('2d'), 0, 0, W, H, pcb, { title: pcb?.title || 'WishEDA' });
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  function screenTexture(THREE) {
    return textTexture(THREE, [
      { text: 'WishEDA', size: 34, color: '#7fe6ff' },
      { text: '23.4°C   58% RH', size: 54, color: '#f2fbff' },
      { text: 'WiFi · OK', size: 24, color: '#65ffa8' }
    ], { w: 512, h: 256, bg: '#07131c' });
  }

  function moduleTexture(THREE, title, sub) {
    return textTexture(THREE, [
      { text: title, size: 42, color: '#e9f6ff' },
      { text: sub || '', size: 22, color: '#9fc8d8' }
    ], { w: 512, h: 160, bg: 'rgba(0,0,0,0)' });
  }

  function buildPcb(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const th = Math.max(0.8, Math.min(h > 4 ? 1.6 : h, 3));
    const requested = String(part.color || '').toLowerCase();
    const pcbColors = new Set(['#1c6b45', '#0f3d2a', '#111820', '#0b1a2a', '#1a2a44', '#e8e8e8', '#2a2f33']);
    const green = colorOf(THREE, pcbColors.has(requested) ? requested : DEFAULTS.pcb, DEFAULTS.pcb);
    addMesh(g, roundedGeo(THREE, w, d, th, Math.min(w, d) * 0.03), mat(THREE, green, { roughness: 0.58, metalness: 0.06 }), 0, 0, 0);
    const pcb = part.pcb || null;
    const tex = pcbTexture(THREE, w, d, pcb ? { ...pcb, title: part.label || 'WishEDA' } : { size: [w, d], layers: 2, components: [], traces: [] });
    const topMat = mat(THREE, '#ffffff', { map: tex, roughness: 0.5, metalness: 0.05 });
    addMesh(g, new THREE.PlaneGeometry(w * 0.995, d * 0.995), topMat, 0, 0, th / 2 + 0.02);
    // 板边焊盘与安装孔
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      addMesh(g, new THREE.CylinderGeometry(Math.min(w, d) * 0.022, Math.min(w, d) * 0.022, th + 0.08, 16),
        mat(THREE, '#d8b25c', { metalness: 0.85, roughness: 0.25 }),
        sx * (w / 2 - Math.min(w, d) * 0.08), sy * (d / 2 - Math.min(w, d) * 0.08), 0);
    }
    // 低矮的 3D footprint，让板面不只是一张贴图
    for (const c of (pcb?.components || []).slice(0, 20)) {
      const cw = Math.max(1.2, num(c.w, 4));
      const cd = Math.max(1, num(c.h, 3));
      const ch = c.kind === 'display' ? 0.9 : c.kind === 'mcu' ? 1.3 : 0.55;
      addMesh(g, roundedGeo(THREE, cw * 0.9, cd * 0.9, ch, Math.min(cw, cd) * 0.12),
        mat(THREE, c.kind === 'mcu' ? '#14181c' : c.kind === 'display' ? '#070b0f' : '#1a2024', { roughness: 0.4, metalness: 0.25 }),
        num(c.x, 0), num(c.y, 0), th / 2 + ch / 2 + 0.05);
    }
    return g;
  }

  function buildMcu(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const th = Math.max(0.7, Math.min(h * 0.45, 1.8));
    addMesh(g, roundedGeo(THREE, w, d, th, Math.min(w, d) * 0.06), mat(THREE, '#0d3a2a', { roughness: 0.55, metalness: 0.08 }), 0, 0, 0);
    const shieldW = w * 0.58;
    const shieldD = d * 0.5;
    const shieldH = Math.max(0.8, h * 0.36);
    addMesh(g, roundedGeo(THREE, shieldW, shieldD, shieldH, Math.min(shieldW, shieldD) * 0.08),
      mat(THREE, '#aeb8bf', { metalness: 0.82, roughness: 0.25 }),
      -w * 0.1, d * 0.08, th / 2 + shieldH / 2 + 0.1);
    // 金属屏蔽罩上的小孔
    for (let i = 0; i < 4; i += 1) {
      addMesh(g, new THREE.CylinderGeometry(Math.max(0.18, w * 0.012), Math.max(0.18, w * 0.012), shieldH * 0.15, 10),
        mat(THREE, '#69757c', { metalness: 0.6, roughness: 0.4 }),
        -w * 0.1 + (i % 2 ? 1 : -1) * shieldW * 0.18, d * 0.08 + (i > 1 ? 1 : -1) * shieldD * 0.16, th / 2 + shieldH + 0.02);
    }
    // PCB 天线：折线铜箔
    const antPts = [];
    for (let i = 0; i < 8; i += 1) {
      antPts.push(new THREE.Vector3(-w * 0.36 + i * w * 0.042, d * 0.38, th / 2 + 0.12 + (i % 2) * 0.18));
    }
    addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(antPts), 24, Math.max(0.08, w * 0.008), 6, false),
      mat(THREE, '#d3a24b', { metalness: 0.85, roughness: 0.3 }));
    // USB-C
    addMesh(g, roundedGeo(THREE, w * 0.24, d * 0.14, h * 0.28, w * 0.025),
      mat(THREE, '#c3c9cd', { metalness: 0.9, roughness: 0.18 }),
      w * 0.34, -d * 0.42, h * 0.15);
    addMesh(g, new THREE.PlaneGeometry(w * 0.17, h * 0.1), mat(THREE, '#06090b'),
      w * 0.34, -d * 0.49, h * 0.15, Math.PI / 2, 0, 0);
    // 两侧排针
    for (const side of [-1, 1]) {
      for (let i = 0; i < 5; i += 1) {
        addMesh(g, new THREE.BoxGeometry(w * 0.035, w * 0.035, h * 0.22),
          mat(THREE, '#d9b45f', { metalness: 0.9, roughness: 0.2 }),
          side * w * 0.46, -d * 0.3 + i * d * 0.15, h * 0.12);
      }
    }
    // 顶部丝印
    const tex = moduleTexture(THREE, 'ESP32-C3', 'RISC-V · WiFi/BLE');
    addMesh(g, new THREE.PlaneGeometry(w * 0.62, d * 0.2), mat(THREE, '#ffffff', { map: tex, transparent: true, depthWrite: false }),
      0, -d * 0.25, th / 2 + 0.05);
    return g;
  }

  function buildSensor(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, roundedGeo(THREE, w, d, h, Math.min(w, d) * 0.08), mat(THREE, part.color || DEFAULTS.sensor, { roughness: 0.72, metalness: 0.02 }), 0, 0, 0);
    const insetW = w * 0.62;
    const insetD = d * 0.58;
    addMesh(g, roundedGeo(THREE, insetW, insetD, Math.max(0.15, h * 0.08), Math.min(insetW, insetD) * 0.12),
      mat(THREE, '#333b3e', { roughness: 0.6 }), 0, 0, h / 2 + 0.06);
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      addMesh(g, new THREE.CylinderGeometry(Math.max(0.25, w * 0.045), Math.max(0.25, w * 0.045), 0.18, 12),
        mat(THREE, '#080b0c', { roughness: 0.9 }),
        sx * insetW * 0.25, sy * insetD * 0.25, h / 2 + 0.13);
    }
    const tex = moduleTexture(THREE, 'SHT30', 'T/RH');
    addMesh(g, new THREE.PlaneGeometry(w * 0.52, d * 0.18), mat(THREE, '#ffffff', { map: tex, transparent: true, depthWrite: false }),
      0, d * 0.34, h / 2 + 0.08);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i += 1) {
        addMesh(g, new THREE.BoxGeometry(w * 0.08, d * 0.05, Math.max(0.18, h * 0.1)),
          mat(THREE, '#c9a24e', { metalness: 0.85, roughness: 0.28 }),
          side * w * 0.46, -d * 0.2 + i * d * 0.2, 0);
      }
    }
    return g;
  }

  function buildUsb(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, roundedGeo(THREE, w, d, h, Math.min(w, d) * 0.16), mat(THREE, part.color || DEFAULTS.usb, { metalness: 0.86, roughness: 0.2 }), 0, 0, 0);
    addMesh(g, roundedGeo(THREE, w * 0.72, d * 0.34, h * 0.55, w * 0.08), mat(THREE, '#20262a', { roughness: 0.5 }), 0, -d * 0.02, 0);
    addMesh(g, new THREE.PlaneGeometry(w * 0.62, h * 0.3), mat(THREE, '#050708'),
      0, -d / 2 - 0.012, 0, Math.PI / 2, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      addMesh(g, new THREE.BoxGeometry(w * 0.06, 0.12, h * 0.08),
        mat(THREE, '#e0bf73', { metalness: 0.9, roughness: 0.18 }),
        -w * 0.2 + i * w * 0.13, -d * 0.1, h * 0.28);
    }
    return g;
  }

  function buildDisplay(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, roundedGeo(THREE, w, d, h, Math.min(w, d) * 0.04), mat(THREE, part.color || DEFAULTS.display, { roughness: 0.35, metalness: 0.25 }), 0, 0, 0);
    const vertical = h > d * 1.35;
    const tex = screenTexture(THREE);
    if (vertical) {
      addMesh(g, new THREE.PlaneGeometry(w * 0.86, h * 0.78), mat(THREE, '#ffffff', { map: tex, emissive: '#2a8bd0', emissiveIntensity: 0.35, roughness: 0.35 }),
        0, -d / 2 - 0.012, 0, Math.PI / 2, 0, 0);
      addMesh(g, new THREE.PlaneGeometry(w * 0.9, h * 0.82), mat(THREE, '#8bdcff', { transparent: true, opacity: 0.12, depthWrite: false }), 0, -d / 2 - 0.02, 0, Math.PI / 2, 0, 0);
    } else {
      addMesh(g, new THREE.PlaneGeometry(w * 0.86, d * 0.72), mat(THREE, '#ffffff', { map: tex, emissive: '#2a8bd0', emissiveIntensity: 0.35, roughness: 0.35 }),
        0, 0, h / 2 + 0.012);
      addMesh(g, new THREE.PlaneGeometry(w * 0.9, d * 0.76), mat(THREE, '#8bdcff', { transparent: true, opacity: 0.12, depthWrite: false }), 0, 0, h / 2 + 0.02);
    }
    return g;
  }

  function buildBattery(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, roundedGeo(THREE, w, d, h, Math.min(w, d) * 0.12), mat(THREE, '#b7c0c7', { metalness: 0.55, roughness: 0.35 }), 0, 0, 0);
    addMesh(g, roundedGeo(THREE, w * 0.9, d * 0.78, h * 0.32, Math.min(w, d) * 0.08), mat(THREE, part.color || DEFAULTS.battery, { roughness: 0.55 }), 0, 0, h * 0.28);
    const tex = moduleTexture(THREE, 'LiPo 3.7V', 'WishEDA');
    addMesh(g, new THREE.PlaneGeometry(w * 0.62, d * 0.3), mat(THREE, '#ffffff', { map: tex, transparent: true, depthWrite: false }), 0, 0, h * 0.45);
    const pts = [new THREE.Vector3(-w * 0.16, d * 0.4, h * 0.2), new THREE.Vector3(-w * 0.1, d * 0.48, h * 0.35), new THREE.Vector3(-w * 0.02, d * 0.52, h * 0.42)];
    addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, Math.max(0.25, w * 0.012), 6, false), mat(THREE, '#e14a42', { roughness: 0.6 }));
    const pts2 = pts.map((p) => p.clone().add(new THREE.Vector3(w * 0.12, 0, 0)));
    addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2), 16, Math.max(0.25, w * 0.012), 6, false), mat(THREE, '#15191c', { roughness: 0.6 }));
    return g;
  }

  function buildWheel(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const R = Math.max(3, h / 2);
    const width = Math.max(2, Math.min(w, d));
    addMesh(g, new THREE.TorusGeometry(R * 0.82, R * 0.18, 12, 36), mat(THREE, part.color || DEFAULTS.wheel, { roughness: 0.9, metalness: 0.02 }), 0, 0, 0, 0, Math.PI / 2, 0);
    addMesh(g, new THREE.CylinderGeometry(R * 0.58, R * 0.58, width, 28), mat(THREE, '#818b91', { metalness: 0.8, roughness: 0.3 }), 0, 0, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      addMesh(g, new THREE.BoxGeometry(R * 0.42, R * 0.08, width * 0.75), mat(THREE, '#b9c3c8', { metalness: 0.65, roughness: 0.35 }),
        Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3, 0, 0, 0, a);
    }
    addMesh(g, new THREE.CylinderGeometry(R * 0.14, R * 0.14, width * 1.2, 18), mat(THREE, '#d8b25c', { metalness: 0.9, roughness: 0.2 }), 0, 0, 0, 0, 0, Math.PI / 2);
    return g;
  }

  function buildMotor(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const r = Math.max(1.5, Math.min(w, d) / 2);
    const len = Math.max(w, d, h);
    addMesh(g, new THREE.CylinderGeometry(r, r, len, 24), mat(THREE, part.color || DEFAULTS.motor, { metalness: 0.75, roughness: 0.3 }), 0, 0, 0, 0, 0, Math.PI / 2);
    addMesh(g, new THREE.CylinderGeometry(r * 0.25, r * 0.25, len * 0.35, 16), mat(THREE, '#d7dde0', { metalness: 0.9, roughness: 0.18 }), len * 0.62, 0, 0, 0, 0, Math.PI / 2);
    addMesh(g, new THREE.CylinderGeometry(r * 0.55, r * 0.55, len * 0.08, 18), mat(THREE, '#c9a24e', { metalness: 0.9, roughness: 0.2 }), len * 0.78, 0, 0, 0, 0, Math.PI / 2);
    return g;
  }

  function buildShell(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const opacity = part.opacity == null ? 0.14 : Math.max(0.03, Math.min(0.4, Number(part.opacity) || 0.14));
    const glass = new THREE.MeshBasicMaterial({
      color: colorOf(THREE, part.color, DEFAULTS.shell),
      transparent: true,
      opacity,
      side: THREE.BackSide,
      depthWrite: false
    });
    addMesh(g, roundedGeo(THREE, w, d, h, Math.min(w, d, h) * 0.08), glass, 0, 0, 0);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(roundedGeo(THREE, w * 0.995, d * 0.995, h * 0.995, Math.min(w, d, h) * 0.08)),
      new THREE.LineBasicMaterial({ color: 0x9bd9f2, transparent: true, opacity: 0.24 })
    );
    g.add(edges);
    return g;
  }

  function buildAntenna(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const pts = [];
    for (let i = 0; i < 34; i += 1) {
      const t = i / 33;
      const a = t * Math.PI * 8;
      pts.push(new THREE.Vector3(Math.cos(a) * w * 0.28, Math.sin(a) * d * 0.28, -h / 2 + t * h));
    }
    addMesh(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, Math.max(0.18, w * 0.035), 6, false),
      mat(THREE, part.color || DEFAULTS.antenna, { metalness: 0.85, roughness: 0.25 }));
    addMesh(g, new THREE.CylinderGeometry(w * 0.12, w * 0.12, h * 0.16, 12), mat(THREE, '#d8dde0', { metalness: 0.5, roughness: 0.4 }), 0, 0, -h * 0.42);
    return g;
  }

  function buildButton(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, new THREE.CylinderGeometry(w / 2, w / 2, h * 0.45, 24), mat(THREE, '#2a3034', { roughness: 0.5, metalness: 0.2 }), 0, 0, -h * 0.18);
    addMesh(g, new THREE.CylinderGeometry(w * 0.36, w * 0.36, h * 0.35, 24), mat(THREE, part.color || DEFAULTS.button, { roughness: 0.4, metalness: 0.15 }), 0, 0, h * 0.18);
    addMesh(g, new THREE.TorusGeometry(w * 0.42, w * 0.04, 8, 24), mat(THREE, '#d8b25c', { metalness: 0.8, roughness: 0.25 }), 0, 0, h * 0.28, Math.PI / 2, 0, 0);
    return g;
  }

  function buildLidar(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const r = Math.max(2, Math.min(w, d) / 2);
    addMesh(g, new THREE.CylinderGeometry(r, r, h * 0.78, 32), mat(THREE, part.color || DEFAULTS.lidar, { roughness: 0.4, metalness: 0.35 }), 0, 0, 0);
    addMesh(g, new THREE.CylinderGeometry(r * 1.02, r * 1.02, h * 0.22, 32), mat(THREE, '#0a1014', { roughness: 0.25, metalness: 0.7 }), 0, 0, h * 0.34);
    addMesh(g, new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.16, 32), mat(THREE, '#83e7ff', { transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.3 }), 0, 0, h * 0.47);
    addMesh(g, new THREE.TorusGeometry(r * 0.86, r * 0.035, 8, 32), mat(THREE, '#d8b25c', { metalness: 0.8, roughness: 0.25 }), 0, 0, h * 0.34, Math.PI / 2, 0, 0);
    return g;
  }

  function buildSpeaker(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const r = Math.max(2, Math.min(w, d) / 2);
    addMesh(g, new THREE.CylinderGeometry(r, r, h, 32), mat(THREE, part.color || DEFAULTS.speaker, { roughness: 0.55, metalness: 0.15 }), 0, 0, 0);
    addMesh(g, new THREE.CylinderGeometry(r * 0.8, r * 0.8, h * 0.12, 32), mat(THREE, '#0b0f12', { roughness: 0.7 }), 0, 0, h * 0.52);
    for (let ring = 0; ring < 3; ring += 1) {
      for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * Math.PI * 2;
        const rr = r * (0.18 + ring * 0.2);
        addMesh(g, new THREE.CylinderGeometry(r * 0.025, r * 0.025, 0.12, 8), mat(THREE, '#07090a', { roughness: 0.8 }),
          Math.cos(a) * rr, Math.sin(a) * rr, h * 0.56);
      }
    }
    return g;
  }

  function buildCamera(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const r = Math.max(2, Math.min(w, d) / 2);
    addMesh(g, new THREE.CylinderGeometry(r, r, h * 0.8, 28), mat(THREE, part.color || DEFAULTS.camera, { roughness: 0.42, metalness: 0.35 }), 0, 0, 0);
    addMesh(g, new THREE.CylinderGeometry(r * 0.62, r * 0.62, h * 0.18, 28), mat(THREE, '#0b1115', { roughness: 0.2, metalness: 0.6 }), 0, 0, h * 0.48);
    addMesh(g, new THREE.CylinderGeometry(r * 0.42, r * 0.42, h * 0.12, 28), mat(THREE, '#49b9ff', { transparent: true, opacity: 0.5, roughness: 0.05, metalness: 0.4 }), 0, 0, h * 0.57);
    addMesh(g, new THREE.TorusGeometry(r * 0.7, r * 0.04, 8, 28), mat(THREE, '#d8b25c', { metalness: 0.8, roughness: 0.2 }), 0, 0, h * 0.47, Math.PI / 2, 0, 0);
    return g;
  }

  function buildLed(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, new THREE.CylinderGeometry(w / 2, w / 2, h, 18), mat(THREE, '#d8dde0', { roughness: 0.35, metalness: 0.2 }), 0, 0, 0);
    addMesh(g, new THREE.CylinderGeometry(w * 0.36, w * 0.36, h * 0.45, 18), mat(THREE, part.color || DEFAULTS.led, { emissive: part.color || DEFAULTS.led, emissiveIntensity: 1.6, roughness: 0.25 }), 0, 0, h * 0.35);
    return g;
  }

  function buildConnector(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, roundedGeo(THREE, w, d, h, Math.min(w, d) * 0.06), mat(THREE, part.color || DEFAULTS.connector, { roughness: 0.6 }), 0, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      addMesh(g, new THREE.BoxGeometry(w * 0.12, d * 0.08, h * 0.8), mat(THREE, '#d9b45f', { metalness: 0.9, roughness: 0.18 }),
        -w * 0.3 + i * w * 0.2, d * 0.42, h * 0.1);
    }
    return g;
  }

  function buildFan(THREE, part, w, d, h) {
    const g = new THREE.Group();
    const R = Math.min(w, d) / 2;
    const bladeH = Math.max(0.6, h * 0.14);
    // 外框和护网，而不是一块实心圆盘
    addMesh(g, new THREE.TorusGeometry(R * 0.94, Math.max(0.5, R * 0.045), 10, 48),
      mat(THREE, '#2a3138', { metalness: 0.35, roughness: 0.45 }), 0, 0, 0);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI;
      addMesh(g, new THREE.BoxGeometry(R * 1.72, Math.max(0.18, R * 0.018), Math.max(0.18, h * 0.05)),
        mat(THREE, '#7c878d', { metalness: 0.55, roughness: 0.4 }), 0, 0, h * 0.32, 0, 0, a);
    }
    // 7 片扇叶
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      addMesh(g, new THREE.BoxGeometry(R * 0.72, R * 0.22, bladeH),
        mat(THREE, part.color || DEFAULTS.fan, { roughness: 0.42, metalness: 0.08 }),
        Math.cos(a) * R * 0.34, Math.sin(a) * R * 0.34, h * 0.16, 0.18, 0, a);
    }
    addMesh(g, new THREE.CylinderGeometry(R * 0.16, R * 0.16, Math.max(0.8, h * 0.35), 24),
      mat(THREE, '#c9a24e', { metalness: 0.8, roughness: 0.25 }), 0, 0, h * 0.24);
    return g;
  }

  function buildGeneric(THREE, part, w, d, h) {
    const g = new THREE.Group();
    addMesh(g, roundedGeo(THREE, w, d, h, Math.min(w, d, h) * 0.12), mat(THREE, part.color || DEFAULTS.generic, { roughness: 0.5, metalness: 0.2 }), 0, 0, 0);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(roundedGeo(THREE, w * 0.99, d * 0.99, h * 0.99, Math.min(w, d, h) * 0.12)),
      new THREE.LineBasicMaterial({ color: 0x071014, transparent: true, opacity: 0.35 }));
    g.add(edges);
    return g;
  }

  function buildPart(THREE, part) {
    THREE_LIB = THREE;
    const kind = normKind(part?.kind, part?.id);
    const w = Math.max(0.5, num(part?.size?.[0], 10));
    const d = Math.max(0.5, num(part?.size?.[1], 10));
    const h = Math.max(0.3, num(part?.size?.[2], 5));
    switch (kind) {
      case 'pcb': return buildPcb(THREE, part, w, d, h);
      case 'mcu': return buildMcu(THREE, part, w, d, h);
      case 'sensor': return buildSensor(THREE, part, w, d, h);
      case 'usb': return buildUsb(THREE, part, w, d, h);
      case 'display': return buildDisplay(THREE, part, w, d, h);
      case 'battery': return buildBattery(THREE, part, w, d, h);
      case 'wheel': return buildWheel(THREE, part, w, d, h);
      case 'motor': return buildMotor(THREE, part, w, d, h);
      case 'shell': return buildShell(THREE, part, w, d, h);
      case 'antenna': return buildAntenna(THREE, part, w, d, h);
      case 'button': return buildButton(THREE, part, w, d, h);
      case 'lidar': return buildLidar(THREE, part, w, d, h);
      case 'speaker': return buildSpeaker(THREE, part, w, d, h);
      case 'camera': return buildCamera(THREE, part, w, d, h);
      case 'led': return buildLed(THREE, part, w, d, h);
      case 'driver': return buildPcb(THREE, part, w, d, h);
      case 'connector': return buildConnector(THREE, part, w, d, h);
      case 'fan': return buildFan(THREE, part, w, d, h);
      default: return buildGeneric(THREE, part, w, d, h);
    }
  }

  function debugBuild(THREE, part) {
    try {
      const node = buildPart(THREE, part);
      const mats = [];
      node.traverse((o) => {
        if (o.isMesh) mats.push({ opacity: o.material?.opacity, transparent: o.material?.transparent, depthWrite: o.material?.depthWrite });
      });
      return { ok: true, type: node?.type, children: node?.children?.length, mats };
    } catch (e) {
      return { ok: false, error: String(e && e.stack || e) };
    }
  }

  window.WishEDAVisual = { buildPart, drawPcb, normKind, debugBuild, KINDS: Array.from(KINDS) };
})();
