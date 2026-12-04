/**
 * app.js — Aplicación Web Interactiva M3BN MolStudio:
 *   • Pestaña 1: Comparador Periódico Átomo A vs Átomo B (WebGL 3D + D(r) + Z_ef(r) + Tabla + Explicación Causal)
 *   • Pestaña 2: Explorador de Orbitales de Schrödinger (s, p, d, f) (WebGL 3D + R(r)/P(r) + Niveles + Mapa Nodal 2D)
 *
 * Grupo M3BN · INIFTA (UNLP · CONICET) — Dr. Alberto G. Albesa (https://m3bn.github.io/)
 */

let DB = null;
const CHARGES_BY_Z = {};

const state = {
  // Pestaña 1: Comparador
  cmpA: { Z: 3, q: 0, orb: "HOMO" },
  cmpB: { Z: 9, q: 0, orb: "HOMO" },
  cmpStyle: "crystal",
  cmpIso: 0.20,
  cmpCommonScale: true,
  cmpPlotMode: "density",
  cmpRotX: 0.35,
  cmpRotY: -0.52,
  cmpZoom: 1.0,

  // Pestaña 2: Explorador individual
  sgl: { Z: 60, q: 0, n: 4, l: 3, m: 0, style: "crystal", iso: 0.20, plane: "XZ" },
  sglRotX: 0.35,
  sglRotY: -0.52,
  sglZoom: 1.0,
};

let stageCmpA = null;
let stageCmpB = null;
let stageSgl = null;
let ptTarget = "A";

// ============================================================================
// MOTOR WEBGL THREE.JS PARA ORBITALES 3D HERMÉTICOS
// ============================================================================
class OrbitalStage {
  constructor(mountEl, onDrag, onWheel, onResize = null) {
    this.mountEl = mountEl;
    this.onResize = onResize;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 200);
    this.camera.position.set(0, 0, 12);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "default" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x070b14, 1);
    const dom = this.renderer.domElement;
    dom.style.position = "absolute";
    dom.style.inset = "0";
    dom.style.width = "100%";
    dom.style.height = "100%";
    dom.style.display = "block";
    mountEl.innerHTML = "";
    mountEl.appendChild(dom);

    // Iluminación estudio (Phong/Standard con brillo cristalino)
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.62));
    const dir1 = new THREE.DirectionalLight(0xffffff, 0.95);
    dir1.position.set(-4, 6, 8);
    this.scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.45);
    dir2.position.set(5, -4, 6);
    this.scene.add(dir2);

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.ringsGroup = new THREE.Group();
    this.scene.add(this.ringsGroup);

    // Interacción mouse + touch (1 dedo rotar, 2 dedos pellizco para zoom en Android)
    const activePtrs = new Map();
    let prevPinchDist = 0;

    dom.addEventListener("pointerdown", e => {
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { dom.setPointerCapture(e.pointerId); } catch (_) {}
      if (activePtrs.size === 2) {
        const [p1, p2] = [...activePtrs.values()];
        prevPinchDist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      }
    });
    dom.addEventListener("pointermove", e => {
      if (!activePtrs.has(e.pointerId)) return;
      const prev = activePtrs.get(e.pointerId);
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePtrs.size === 1) {
        onDrag(dx, dy);
      } else if (activePtrs.size === 2) {
        const [p1, p2] = [...activePtrs.values()];
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        if (prevPinchDist > 5) {
          onWheel((prevPinchDist - dist) * 4);
        }
        prevPinchDist = dist;
      }
    });
    const endPtr = e => {
      activePtrs.delete(e.pointerId);
      if (activePtrs.size < 2) prevPinchDist = 0;
    };
    dom.addEventListener("pointerup", endPtr);
    dom.addEventListener("pointercancel", endPtr);
    dom.addEventListener("wheel", e => {
      e.preventDefault();
      onWheel(e.deltaY);
    }, { passive: false });

    dom.addEventListener("webglcontextlost", e => { e.preventDefault(); }, false);
    dom.addEventListener("webglcontextrestored", () => { this.resize(); }, false);

    new ResizeObserver(() => this.resize()).observe(mountEl);
    this.resize();
  }

  resize() {
    const w = this.mountEl.clientWidth;
    const h = this.mountEl.clientHeight;
    if (w < 10 || h < 10) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    if (this.onResize) this.onResize();
    else this.render();
  }

  clearGroup(grp) {
    while (grp.children.length > 0) {
      const obj = grp.children[0];
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        if (Array.isArray(obj.material)) obj.material.forEach(m => m.dispose());
        else obj.material.dispose();
      }
      grp.remove(obj);
    }
  }

  setOrbitalContent(sp, n, l, m, style, iso, showAxes = false, ringColorHex = null) {
    this.clearGroup(this.root);
    this.clearGroup(this.ringsGroup);

    // Núcleo central dorado
    const nuc = new THREE.Mesh(
      new THREE.SphereGeometry(0.11, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 })
    );
    this.root.add(nuc);

    let maxR = Math.max(sp.r95, sp.rval, 0.7);
    if (style === "cloud") {
      const cl = sampleBornCloud(sp, n, l, m, 2400);
      if (cl.maxR > maxR) maxR = cl.maxR;
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.BufferAttribute(cl.positions, 3));
      geom.setAttribute("color", new THREE.BufferAttribute(cl.colors, 3));
      const mat = new THREE.PointsMaterial({ size: 0.085, vertexColors: true, transparent: true, opacity: 0.9 });
      this.root.add(new THREE.Points(geom, mat));
    } else {
      const cut = (style === "cutaway");
      const wire = (style === "wire");
      const res = extractOrbitalMeshes(sp, n, l, m, iso, 29, cut);
      if (res.maxMeshR > maxR) maxR = res.maxMeshR;
      for (const mp of res.meshes) {
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.BufferAttribute(mp.positions, 3));
        geom.setAttribute("normal", new THREE.BufferAttribute(mp.normals, 3));
        const baseCol = mp.phase > 0 ? 0x38bdf8 : 0xfb7185;
        const mat = new THREE.MeshPhongMaterial({
          color: baseCol,
          specular: 0x99d5ff,
          shininess: 55,
          side: THREE.DoubleSide,
          wireframe: wire,
          transparent: !wire,
          opacity: cut ? 0.94 : 0.92,
        });
        this.root.add(new THREE.Mesh(geom, mat));
      }
    }

    if (showAxes) {
      const axLen = maxR * 1.15;
      const addAxis = (v, col) => {
        const g = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-v[0] * axLen, -v[1] * axLen, -v[2] * axLen),
          new THREE.Vector3(v[0] * axLen, v[1] * axLen, v[2] * axLen),
        ]);
        this.root.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.45 })));
      };
      addAxis([1, 0, 0], 0xef4444);
      addAxis([0, 1, 0], 0x10b981);
      addAxis([0, 0, 1], 0x38bdf8);
    }

    if (ringColorHex !== null) {
      const makeRing = (rad, col, dash) => {
        const pts = [];
        const seg = 96;
        for (let i = 0; i <= seg; i++) {
          const th = (2 * Math.PI * i) / seg;
          pts.push(new THREE.Vector3(Math.cos(th) * rad, Math.sin(th) * rad, 0));
        }
        const g = new THREE.BufferGeometry().setFromPoints(pts);
        const line = new THREE.Line(
          g,
          new THREE.LineDashedMaterial({ color: col, dashSize: dash, gapSize: dash * 0.55, transparent: true, opacity: 0.96 })
        );
        line.computeLineDistances();
        this.ringsGroup.add(line);
      };
      makeRing(sp.r95, ringColorHex, Math.max(0.08, sp.r95 * 0.08));
      makeRing(sp.rval, 0xfacc15, Math.max(0.05, sp.rval * 0.05));
    }

    return maxR;
  }

  setCameraForRadius(fitRadius, rotX, rotY, zoom) {
    this.root.rotation.set(rotX, rotY, 0);
    const fovRad = (this.camera.fov * Math.PI) / 180;
    const minAspect = Math.min(1.0, this.camera.aspect);
    const dist = (fitRadius * 1.38) / (Math.tan(fovRad / 2) * minAspect) / Math.max(0.45, Math.min(2.6, zoom));
    this.camera.position.set(0, 0, Math.max(2.0, dist));
    this.camera.lookAt(0, 0, 0);
    this.render();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}

// ============================================================================
// UTILIDADES DE BASE DE DATOS Y SELECTORES
// ============================================================================
function getSpecies(Z, q) {
  const key = `${Z}:${q}`;
  if (DB.species[key]) return DB.species[key];
  return DB.species[`${Z}:0`];
}

function formatChargeOpt(q) {
  if (q === 0) return "0 (neutro)";
  return q > 0 ? `+${q}` : `${q}`;
}

function populateChargeSelect(selEl, Z, currentQ) {
  const qs = CHARGES_BY_Z[Z] || [0];
  selEl.innerHTML = "";
  for (const q of qs) {
    const opt = document.createElement("option");
    opt.value = String(q);
    opt.textContent = formatChargeOpt(q);
    selEl.appendChild(opt);
  }
  const chosen = qs.includes(currentQ) ? currentQ : 0;
  selEl.value = String(chosen);
  return chosen;
}

function populateOrbitalSelect(selEl, sp, currentOrb) {
  selEl.innerHTML = "";
  const o0 = document.createElement("option");
  o0.value = "HOMO";
  o0.textContent = `HOMO (${sp.homo})`;
  selEl.appendChild(o0);
  for (const s of sp.subs) {
    const opt = document.createElement("option");
    opt.value = s.sub;
    opt.textContent = `${s.sub} (${s.occ}/${s.cap})`;
    selEl.appendChild(opt);
  }
  const valid = ["HOMO", ...sp.subs.map(s => s.sub)];
  const chosen = valid.includes(currentOrb) ? currentOrb : "HOMO";
  selEl.value = chosen;
  return chosen;
}

function resolveOrbitalNL(sp, orbChoice) {
  if (orbChoice && orbChoice !== "HOMO") {
    const found = sp.subs.find(s => s.sub === orbChoice);
    if (found) return { n: found.n, l: found.l, label: found.sub };
  }
  const h = getHomoSubshell(sp);
  return { n: h.n, l: h.l, label: `HOMO ${h.sub}` };
}

// ============================================================================
// PESTAÑA 1: COMPARADOR PERIÓDICO ÁTOMO A vs ÁTOMO B
// ============================================================================
let lastCmpMaxRA = 2.0;
let lastCmpMaxRB = 2.0;

function refreshComparator(rebuildMeshes = true) {
  const spA = getSpecies(state.cmpA.Z, state.cmpA.q);
  const spB = getSpecies(state.cmpB.Z, state.cmpB.q);
  const cmp = compareSpecies(spA, spB);
  const orbA = resolveOrbitalNL(spA, state.cmpA.orb);
  const orbB = resolveOrbitalNL(spB, state.cmpB.orb);

  document.getElementById("cmp-rel-title").textContent = cmp.title;
  document.getElementById("cmp-scale-badge").textContent = state.cmpCommonScale
    ? "Misma escala espacial (Å)"
    : "Escala independiente por recuadro";

  document.getElementById("hud-a-name").textContent = `${cmp.labelA} (Z=${spA.Z}, ${spA.ne} e⁻)`;
  document.getElementById("hud-a-orb").textContent = `${orbA.label} · ε(HOMO) = ${spA.homo_ev.toFixed(2)} eV`;
  document.getElementById("hud-a-bot").textContent = `r(ρ=0.001) = ${spA.r95.toFixed(2)} Å   ⟨r⟩val = ${spA.rval.toFixed(2)} Å`;

  document.getElementById("hud-b-name").textContent = `${cmp.labelB} (Z=${spB.Z}, ${spB.ne} e⁻)`;
  document.getElementById("hud-b-orb").textContent = `${orbB.label} · ε(HOMO) = ${spB.homo_ev.toFixed(2)} eV`;
  document.getElementById("hud-b-bot").textContent = `r(ρ=0.001) = ${spB.r95.toFixed(2)} Å   ⟨r⟩val = ${spB.rval.toFixed(2)} Å`;

  if (rebuildMeshes) {
    lastCmpMaxRA = stageCmpA.setOrbitalContent(spA, orbA.n, orbA.l, 0, state.cmpStyle, state.cmpIso, false, 0x22c55e);
    lastCmpMaxRB = stageCmpB.setOrbitalContent(spB, orbB.n, orbB.l, 0, state.cmpStyle, state.cmpIso, false, 0x22c55e);
  }
  updateComparatorCameras();

  // Tabla estructurada
  document.getElementById("th-a").textContent = `A: ${cmp.labelA}`;
  document.getElementById("th-b").textContent = `B: ${cmp.labelB}`;
  const tbody = document.getElementById("cmp-tbody");
  tbody.innerHTML = "";
  const rows = [
    ["Radio isodensidad ρ=0.001", `${spA.r95.toFixed(2)} Å`, `${spB.r95.toFixed(2)} Å`,
      `Δ = ${(spB.r95 - spA.r95 >= 0 ? "+" : "")}${(spB.r95 - spA.r95).toFixed(2)} Å` +
      (spA.rcov_exp && spB.rcov_exp ? ` · r_cov exp: ${spA.rcov_exp.toFixed(2)} vs ${spB.rcov_exp.toFixed(2)} Å` : "")],
    ["Radio medio ⟨r⟩ valencia", `${spA.rval.toFixed(2)} Å`, `${spB.rval.toFixed(2)} Å`,
      `Δ = ${(spB.rval - spA.rval >= 0 ? "+" : "")}${(spB.rval - spA.rval).toFixed(2)} Å · HOMO ${spA.homo} vs ${spB.homo}`],
    ["Carga nuclear efectiva Z_ef", spA.zef.toFixed(2), spB.zef.toFixed(2),
      `Δ = ${(spB.zef - spA.zef >= 0 ? "+" : "")}${(spB.zef - spA.zef).toFixed(2)} (apantallamiento)`],
    ["Energía ionización −ε_HOMO", `${spA.ie.toFixed(2)} eV`, `${spB.ie.toFixed(2)} eV`,
      spA.ie_exp && spB.ie_exp ? `NIST EI₁: ${spA.ie_exp.toFixed(2)} vs ${spB.ie_exp.toFixed(2)} eV`
        : `Δ = ${(spB.ie - spA.ie >= 0 ? "+" : "")}${(spB.ie - spA.ie).toFixed(2)} eV`],
    ["Electronegatividad χ (Allen)", spA.chi.toFixed(2), spB.chi.toFixed(2),
      spA.chi_exp && spB.chi_exp ? `Pauling: ${spA.chi_exp.toFixed(2)} vs ${spB.chi_exp.toFixed(2)}`
        : `Δ = ${(spB.chi - spA.chi >= 0 ? "+" : "")}${(spB.chi - spA.chi).toFixed(2)}`],
    ["Polarizabilidad α (Kirkwood)", `${spA.alpha.toFixed(2)} Å³`, `${spB.alpha.toFixed(2)} Å³`,
      `Razón B/A = ${(spB.alpha / Math.max(spA.alpha, 1e-5)).toFixed(2)}×`],
  ];
  for (const [prop, va, vb, note] of rows) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${prop}</td><td class="num txt-a">${va}</td><td class="num txt-b">${vb}</td><td>${note}</td>`;
    tbody.appendChild(tr);
  }

  // Configuraciones y explicación causal
  document.getElementById("cmp-cfgs").innerHTML =
    `<span class="txt-a">A = ${cmp.labelA}: ${spA.cfg}</span><span class="txt-b">B = ${cmp.labelB}: ${spB.cfg}</span>`;
  const ul = document.getElementById("cmp-insights");
  ul.innerHTML = "";
  for (const txt of cmp.insights) {
    const li = document.createElement("li");
    li.textContent = txt;
    ul.appendChild(li);
  }

  document.getElementById("cmp-plot-legend").innerHTML =
    `<span class="txt-a">■ A: ${cmp.labelA}</span><span class="txt-b">■ B: ${cmp.labelB}</span>`;
  drawComparisonPlots(spA, spB);
}

function updateComparatorCameras() {
  const rBig = Math.max(lastCmpMaxRA, lastCmpMaxRB, 0.7);
  stageCmpA.setCameraForRadius(state.cmpCommonScale ? rBig : lastCmpMaxRA, state.cmpRotX, state.cmpRotY, state.cmpZoom);
  stageCmpB.setCameraForRadius(state.cmpCommonScale ? rBig : lastCmpMaxRB, state.cmpRotX, state.cmpRotY, state.cmpZoom);
}

function setupHiDPI(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(260, Math.round(rect.width));
  const h = Math.max(180, Math.round(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawComparisonPlots(spA, spB) {
  if (state.cmpPlotMode === "wavefn") {
    drawComparisonWavefnPlots(spA, spB);
    return;
  }
  const cv = document.getElementById("cv-cmp-plots");
  const { ctx, w, h } = setupHiDPI(cv);
  ctx.fillStyle = "#080c16";
  ctx.fillRect(0, 0, w, h);

  const rLim = Math.max(spA.r95, spB.r95) * 1.38;
  const padL = 38, padR = 14;
  const mid = h * 0.52;
  const xOf = r => padL + (r / rLim) * (w - padL - padR);

  // Panel superior: D(r) = 4πr²ρ(r) [escala √]
  const y0 = 10, y1 = mid - 12;
  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1;
  ctx.strokeRect(padL, y0, w - padL - padR, y1 - y0);
  ctx.fillStyle = "#e2e8f0"; ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText("Distribución radial de capas D(r) = 4πr²ρ(r)  [escala √]", padL + 6, y0 + 13);

  const curves = [
    { sp: spA, col: "#38bdf8" },
    { sp: spB, col: "#f472b6" },
  ];
  let dMax = 1e-6;
  for (const c of curves) {
    for (let i = 0; i < c.sp.r.length; i++) {
      if (c.sp.r[i] <= rLim) dMax = Math.max(dMax, Math.sqrt(Math.max(0, c.sp.Dr[i])));
    }
  }
  for (const c of curves) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < c.sp.r.length; i++) {
      const rv = c.sp.r[i];
      if (rv > rLim) break;
      const sx = xOf(rv);
      const sy = y1 - (Math.sqrt(Math.max(0, c.sp.Dr[i])) / dMax) * (y1 - y0 - 22);
      if (!started) { ctx.moveTo(sx, sy); started = true; } else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = c.col; ctx.lineWidth = 2.1; ctx.stroke();

    // Línea vertical discontinua en r(ρ=0.001)
    const xr = xOf(c.sp.r95);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = c.col; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(xr, y0 + 18); ctx.lineTo(xr, y1); ctx.stroke();
    ctx.restore();
  }

  // Panel inferior: Z_ef(r) (escala log)
  const y2 = mid + 6, y3 = h - 22;
  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1;
  ctx.strokeRect(padL, y2, w - padL - padR, y3 - y2);
  ctx.fillStyle = "#e2e8f0"; ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText("Carga nuclear efectiva Z_ef(r) = Z − N_e(<r)  (escala log)", padL + 6, y2 + 13);

  const zTop = Math.log10(Math.max(spA.Z, spB.Z) + 1);
  for (const c of curves) {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < c.sp.r.length; i++) {
      const rv = c.sp.r[i];
      if (rv > rLim) break;
      const sx = xOf(rv);
      const sy = y3 - (Math.log10(Math.max(0, c.sp.Zefr[i]) + 1) / zTop) * (y3 - y2 - 22);
      if (!started) { ctx.moveTo(sx, sy); started = true; } else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = c.col; ctx.lineWidth = 2.1; ctx.stroke();
  }

  ctx.fillStyle = "#94a3b8"; ctx.font = "10px Segoe UI, sans-serif"; ctx.textAlign = "center";
  for (let k = 0; k <= 4; k++) {
    const rv = (rLim * k) / 4;
    ctx.fillText(`${rv.toFixed(1)} Å`, xOf(rv), h - 7);
  }
  ctx.textAlign = "left";
}

function drawComparisonWavefnPlots(spA, spB) {
  const cv = document.getElementById("cv-cmp-plots");
  const { ctx, w, h } = setupHiDPI(cv);
  ctx.fillStyle = "#080c16";
  ctx.fillRect(0, 0, w, h);

  const orbA = resolveOrbitalNL(spA, state.cmpA.orb);
  const orbB = resolveOrbitalNL(spB, state.cmpB.orb);
  const subA = getSubshell(spA, orbA.n, orbA.l);
  const subB = getSubshell(spB, orbB.n, orbB.l);

  const rLim = Math.max(
    computeExtentAng(spA, orbA.n, orbA.l),
    computeExtentAng(spB, orbB.n, orbB.l),
    spA.r95 * 1.25, spB.r95 * 1.25, 2.2
  );
  const padL = 38, padR = 14;
  const mid = h * 0.50;
  const xOf = r => padL + (r / rLim) * (w - padL - padR);

  const nPts = 120;
  const rs = [];
  for (let i = 0; i < nPts; i++) rs.push(0.01 + (rLim - 0.01) * (i / (nPts - 1)));

  const items = [
    { sp: spA, orb: orbA, sub: subA, col: "#38bdf8", lbl: formatIonLabel(spA) },
    { sp: spB, orb: orbB, sub: subB, col: "#f472b6", lbl: formatIonLabel(spB) },
  ];

  // --- Panel superior: Función de onda radial R_{n,l}(r) (con signo y nodos radiales) ---
  const y0 = 10, y1 = mid - 10, yZero = 0.5 * (y0 + y1);
  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1;
  ctx.strokeRect(padL, y0, w - padL - padR, y1 - y0);
  ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = "#475569";
  ctx.beginPath(); ctx.moveTo(padL, yZero); ctx.lineTo(w - padR, yZero); ctx.stroke(); ctx.restore();
  ctx.fillStyle = "#e2e8f0"; ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText(
    `Función de onda radial R(r): ${items[0].lbl} ${orbA.n}${L_SYMBOLS[orbA.l]} (${orbA.n - orbA.l - 1}R) vs ${items[1].lbl} ${orbB.n}${L_SYMBOLS[orbB.l]} (${orbB.n - orbB.l - 1}R)`,
    padL + 6, y0 + 13
  );

  for (const it of items) {
    const rVis = rs.map(rv => evalRadial(it.sp, it.orb.n, it.orb.l, rv) * Math.pow(Math.max(rv, 0.05), 0.65));
    const maxV = Math.max(...rVis.map(Math.abs), 1e-9);
    ctx.beginPath();
    for (let i = 0; i < nPts; i++) {
      const sx = xOf(rs[i]), sy = yZero - (rVis[i] / maxV) * (0.38 * (y1 - y0));
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = it.col; ctx.lineWidth = 2.0; ctx.stroke();

    // Puntos en los nodos radiales R(r) = 0
    if (it.sub && it.sub.nodes) {
      for (const rn of it.sub.nodes) {
        if (rn <= rLim) {
          ctx.fillStyle = it.col;
          ctx.beginPath(); ctx.arc(xOf(rn), yZero, 3.2, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  // --- Panel inferior: Densidad radial P(r) = r² |R_{n,l}(r)|² ---
  const y2 = mid + 6, y3 = h - 22;
  ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 1;
  ctx.strokeRect(padL, y2, w - padL - padR, y3 - y2);
  ctx.fillStyle = "#e2e8f0"; ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText("Probabilidad radial del orbital P(r) = r²|R(r)|²  (línea punteada: ⟨r⟩)", padL + 6, y2 + 13);

  const pCurves = items.map(it => {
    const arr = rs.map(rv => {
      const rr = rv / BOHR_TO_ANG;
      const R = evalRadial(it.sp, it.orb.n, it.orb.l, rv);
      return rr * rr * R * R;
    });
    return { it, arr };
  });
  let maxP = 1e-9;
  for (const c of pCurves) for (const v of c.arr) if (v > maxP) maxP = v;

  for (const { it, arr } of pCurves) {
    ctx.beginPath();
    for (let i = 0; i < nPts; i++) {
      const sx = xOf(rs[i]), sy = y3 - (arr[i] / maxP) * (y3 - y2 - 22);
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = it.col; ctx.lineWidth = 2.1; ctx.stroke();

    if (it.sub && it.sub.rmean <= rLim) {
      const xm = xOf(it.sub.rmean);
      ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = it.col; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(xm, y2 + 18); ctx.lineTo(xm, y3); ctx.stroke();
      ctx.restore();
    }
  }

  ctx.fillStyle = "#94a3b8"; ctx.font = "10px Segoe UI, sans-serif"; ctx.textAlign = "center";
  for (let k = 0; k <= 4; k++) {
    const rv = (rLim * k) / 4;
    ctx.fillText(`${rv.toFixed(1)} Å`, xOf(rv), h - 7);
  }
  ctx.textAlign = "left";
}

// ============================================================================
// PESTAÑA 2: EXPLORADOR DE ÁTOMO INDIVIDUAL Y ORBITALES (s, p, d, f)
// ============================================================================
let lastSglMaxR = 2.5;

function syncSingleSelectors(autoSelectValence = false) {
  const sp = getSpecies(state.sgl.Z, state.sgl.q);
  if (autoSelectValence) {
    const blkL = { s: 0, p: 1, d: 2, f: 3 }[sp.blk] ?? 0;
    const match = sp.subs.filter(s => s.l === blkL && s.occ > 0);
    const chosen = match.length ? match[match.length - 1] : getHomoSubshell(sp);
    state.sgl.n = chosen.n;
    state.sgl.l = chosen.l;
    state.sgl.m = 0;
  }
  state.sgl.n = Math.max(1, Math.min(6, state.sgl.n));
  const maxL = Math.min(3, state.sgl.n - 1);
  if (state.sgl.l > maxL) state.sgl.l = maxL;

  const selN = document.getElementById("sgl-n");
  selN.innerHTML = [1, 2, 3, 4, 5, 6].map(v => `<option value="${v}">${v}</option>`).join("");
  selN.value = String(state.sgl.n);

  const selL = document.getElementById("sgl-l");
  selL.innerHTML = Array.from({ length: maxL + 1 }, (_, i) => `<option value="${i}">${i} (${L_SYMBOLS[i]})</option>`).join("");
  selL.value = String(state.sgl.l);

  const angList = ANGULAR_ORBITALS_BY_L[state.sgl.l];
  if (!angList.some(d => d.m === state.sgl.m)) state.sgl.m = 0;
  const selM = document.getElementById("sgl-m");
  selM.innerHTML = angList.map(d => `<option value="${d.m}">${state.sgl.n}${d.title}</option>`).join("");
  selM.value = String(state.sgl.m);

  // Botonera de las (2l+1) orientaciones reales (incluidos los 7 orbitales f)
  const chips = document.getElementById("sgl-m-chips");
  chips.innerHTML = "";
  for (const d of angList) {
    const btn = document.createElement("button");
    btn.className = "btn-chip" + (d.m === state.sgl.m ? " active" : "");
    btn.textContent = `${state.sgl.n}${d.key}`;
    btn.onclick = () => { state.sgl.m = d.m; syncSingleSelectors(false); refreshSingleView(); };
    chips.appendChild(btn);
  }
}

function refreshSingleView() {
  const sp = getSpecies(state.sgl.Z, state.sgl.q);
  const { n, l, m, style, iso } = state.sgl;
  const sub = getSubshell(sp, n, l);
  const ang = ANGULAR_ORBITALS_BY_L[l].find(d => d.m === m) || ANGULAR_ORBITALS_BY_L[l][0];

  document.getElementById("sgl-atom-hdr").textContent = `${formatIonLabel(sp)} — ${sp.name} (Z=${sp.Z}, ${sp.ne} e⁻)`;
  document.getElementById("sgl-cfg").textContent = `Configuración: ${sp.cfg}`;
  const rNodes = sub.nodes.length ? sub.nodes.map(v => `${v.toFixed(2)} Å`).join(", ") : "ninguno";
  document.getElementById("sgl-orb-meta").innerHTML =
    `<b>Orbital:</b> ${n}${ang.title} · <b>Z_ef:</b> ${sub.zef.toFixed(2)}<br>` +
    `<b>Energía ε:</b> ${sub.ev.toFixed(2)} eV · <b>⟨r⟩:</b> ${sub.rmean.toFixed(2)} Å · <b>Pico P(r):</b> ${sub.rpeak.toFixed(2)} Å<br>` +
    `<b>Nodos (${n - 1}):</b> ${n - l - 1} radial(es) [${rNodes}] + ${l} angular(es)`;

  document.getElementById("sgl-3d-title").textContent = `${formatIonLabel(sp)} · Orbital ${n}${ang.title} (ε = ${sub.ev.toFixed(2)} eV)`;
  document.getElementById("sgl-nodal-desc").textContent = ang.nodal;

  // Tabla de subcapas
  const tbody = document.getElementById("sgl-subs-tbody");
  tbody.innerHTML = "";
  for (const s of sp.subs) {
    const tr = document.createElement("tr");
    if (s.n === n && s.l === l) tr.className = "sel-row";
    tr.style.cursor = "pointer";
    tr.innerHTML = `<td><b>${s.sub}</b></td><td>${s.occ}/${s.cap}</td><td class="num">${s.ev.toFixed(2)}</td><td class="num">${s.rmean.toFixed(2)}</td><td>${s.n - s.l - 1}R+${s.l}A</td>`;
    tr.onclick = () => { state.sgl.n = s.n; state.sgl.l = s.l; syncSingleSelectors(false); refreshSingleView(); };
    tbody.appendChild(tr);
  }

  lastSglMaxR = stageSgl.setOrbitalContent(sp, n, l, m, style, iso, true, null);
  stageSgl.setCameraForRadius(lastSglMaxR, state.sglRotX, state.sglRotY, state.sglZoom);

  drawSingleRadialPlot(sp, n, l);
  drawSingleEnergyPlot(sp, n, l);
  drawSingleSlicePlot(sp, n, l, m, state.sgl.plane);
}

function drawSingleRadialPlot(sp, n, l) {
  const cv = document.getElementById("cv-sgl-radial");
  const { ctx, w, h } = setupHiDPI(cv);
  ctx.fillStyle = "#080c16"; ctx.fillRect(0, 0, w, h);

  const sub = getSubshell(sp, n, l);
  const rLim = Math.min(sp.r[sp.r.length - 1], Math.max(2.2, computeExtentAng(sp, n, l) * 1.12));
  const padL = 40, padR = 14, mid = h * 0.48;
  const xOf = r => padL + (r / rLim) * (w - padL - padR);

  // R(r)
  const y0 = 14, y1 = mid - 14, yZero = 0.5 * (y0 + y1);
  ctx.strokeStyle = "#1e293b"; ctx.strokeRect(padL, y0, w - padL - padR, y1 - y0);
  ctx.save(); ctx.setLineDash([3, 3]); ctx.strokeStyle = "#475569";
  ctx.beginPath(); ctx.moveTo(padL, yZero); ctx.lineTo(w - padR, yZero); ctx.stroke(); ctx.restore();
  ctx.fillStyle = "#38bdf8"; ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText(`Función Radial R_${n},${l}(r) y Nodos Radiales`, padL + 6, y0 + 13);

  const rs = [], rVis = [];
  let maxRV = 1e-9;
  for (let i = 0; i < 90; i++) {
    const rv = 0.01 + (rLim - 0.01) * (i / 89);
    const val = evalRadial(sp, n, l, rv) * Math.pow(Math.max(rv, 0.05), 0.65);
    rs.push(rv); rVis.push(val);
    maxRV = Math.max(maxRV, Math.abs(val));
  }
  ctx.beginPath();
  for (let i = 0; i < rs.length; i++) {
    const sx = xOf(rs[i]), sy = yZero - (rVis[i] / maxRV) * (0.42 * (y1 - y0));
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2; ctx.stroke();

  for (const rn of sub.nodes) {
    if (rn <= rLim) {
      const nx = xOf(rn);
      ctx.fillStyle = "#facc15";
      ctx.beginPath(); ctx.arc(nx, yZero, 4, 0, Math.PI * 2); ctx.fill();
      ctx.font = "bold 9px Consolas, monospace";
      ctx.fillText(`${rn.toFixed(2)}Å`, nx - 12, yZero - 7);
    }
  }

  // P(r) = r²|R(r)|²
  const y2 = mid + 10, y3 = h - 24;
  ctx.strokeStyle = "#1e293b"; ctx.strokeRect(padL, y2, w - padL - padR, y3 - y2);
  ctx.fillStyle = "#10b981"; ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText(`P(r) = r²|R(r)|²  (capa n = ${n})`, padL + 6, y2 + 13);

  const pal = ["#38bdf8", "#10b981", "#f59e0b", "#c084fc"];
  const maxL = Math.min(3, n - 1);
  let maxP = 1e-9;
  const pCurves = [];
  for (let lv = 0; lv <= maxL; lv++) {
    const arr = rs.map(rv => {
      const rr = rv / BOHR_TO_ANG;
      const R = evalRadial(sp, n, lv, rv);
      return rr * rr * R * R;
    });
    for (const v of arr) maxP = Math.max(maxP, v);
    pCurves.push({ lv, arr });
  }
  for (let idx = 0; idx < pCurves.length; idx++) {
    const { lv, arr } = pCurves[idx];
    const isFoc = (lv === l);
    ctx.save();
    if (!isFoc) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    for (let i = 0; i < rs.length; i++) {
      const sx = xOf(rs[i]), sy = y3 - (arr[i] / maxP) * (0.82 * (y3 - y2));
      if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.strokeStyle = pal[lv]; ctx.lineWidth = isFoc ? 2.4 : 1.3; ctx.stroke();
    ctx.restore();
    ctx.fillStyle = pal[lv]; ctx.font = "bold 10px Segoe UI, sans-serif";
    ctx.fillText(`${n}${L_SYMBOLS[lv]}`, w - padR - 26 - idx * 32, y2 + 13);
  }

  ctx.fillStyle = "#94a3b8"; ctx.font = "10px Segoe UI, sans-serif"; ctx.textAlign = "center";
  for (let k = 0; k <= 4; k++) ctx.fillText(`${((rLim * k) / 4).toFixed(1)} Å`, xOf((rLim * k) / 4), h - 8);
  ctx.textAlign = "left";
}

function drawSingleEnergyPlot(sp, nSel, lSel) {
  const cv = document.getElementById("cv-sgl-energy");
  const { ctx, w, h } = setupHiDPI(cv);
  ctx.fillStyle = "#080c16"; ctx.fillRect(0, 0, w, h);

  const subs = sp.subs.filter(s => s.n <= 6);
  const eMap = ev => (ev < 0 ? -Math.log10(1 + Math.abs(ev)) : Math.log10(1 + ev));
  const ys = subs.map(s => eMap(s.ev));
  const yMin = Math.min(...ys) - 0.15, yMax = Math.max(...ys) + 0.18;
  const padL = 44, padR = 12, padT = 32, padB = 20;
  const colW = (w - padL - padR) / 4;
  const pal = ["#38bdf8", "#10b981", "#f59e0b", "#c084fc"];

  ctx.fillStyle = "#facc15"; ctx.font = "bold 11px Segoe UI, sans-serif";
  ctx.fillText(`Niveles ε(n,l) y Regla de Hund — ${formatIonLabel(sp)}`, 12, 16);

  for (let lv = 0; lv < 4; lv++) {
    const cx = padL + (lv + 0.5) * colW;
    ctx.fillStyle = pal[lv]; ctx.font = "bold 11px Segoe UI, sans-serif"; ctx.textAlign = "center";
    ctx.fillText(`l=${lv} (${L_SYMBOLS[lv]})`, cx, padT - 4);
    ctx.strokeStyle = "#1e293b";
    ctx.beginPath(); ctx.moveTo(padL + lv * colW, padT); ctx.lineTo(padL + lv * colW, h - padB); ctx.stroke();
  }

  for (const s of subs) {
    const frac = (eMap(s.ev) - yMin) / Math.max(yMax - yMin, 1e-6);
    const sy = (h - padB) - frac * (h - padT - padB);
    const nBox = 2 * s.l + 1;
    const bw = Math.min(14, (colW - 22) / nBox);
    const x0 = padL + (s.l + 0.5) * colW - 0.5 * nBox * bw;
    const isSel = (s.n === nSel && s.l === lSel);
    const up = Math.min(nBox, s.occ), dn = Math.max(0, s.occ - nBox);

    for (let bi = 0; bi < nBox; bi++) {
      const bx = x0 + bi * bw;
      ctx.fillStyle = isSel ? "#172554" : "#0f172a";
      ctx.strokeStyle = isSel ? "#facc15" : pal[s.l];
      ctx.lineWidth = isSel ? 1.8 : 1;
      ctx.fillRect(bx, sy - 6, bw - 1, 12);
      ctx.strokeRect(bx, sy - 6, bw - 1, 12);
      const spTxt = bi < dn ? "↑↓" : (bi < up ? "↑" : "");
      if (spTxt) {
        ctx.fillStyle = "#f8fafc"; ctx.font = "bold 8px Consolas, monospace"; ctx.textAlign = "center";
        ctx.fillText(spTxt, bx + 0.5 * bw, sy + 3);
      }
    }
    ctx.fillStyle = isSel ? "#facc15" : "#cbd5e1";
    ctx.font = "bold 9px Segoe UI, sans-serif"; ctx.textAlign = "right";
    ctx.fillText(s.sub, x0 - 3, sy + 3);
  }
  ctx.textAlign = "left";
}

function drawSingleSlicePlot(sp, n, l, m, plane) {
  const cv = document.getElementById("cv-sgl-slice");
  const { ctx, w, h } = setupHiDPI(cv);
  ctx.fillStyle = "#080c16"; ctx.fillRect(0, 0, w, h);

  const side = Math.max(140, Math.min(w - 28, h - 42));
  const ext = computeExtentAng(sp, n, l);
  const res = 110;
  const vals = new Float32Array(res * res);
  let maxV = 1e-12;

  for (let iy = 0; iy < res; iy++) {
    const v = ext - (2 * ext * iy) / (res - 1);
    for (let ix = 0; ix < res; ix++) {
      const u = -ext + (2 * ext * ix) / (res - 1);
      let x = 0, y = 0, z = 0;
      if (plane === "XZ") { x = u; z = v; }
      else if (plane === "XY") { x = u; y = v; }
      else { y = u; z = v; }
      const r = Math.hypot(x, y, z);
      const p = evalRadial(sp, n, l, r) * evalRealYlm(l, m, x, y, z, r);
      vals[iy * res + ix] = p;
      if (Math.abs(p) > maxV) maxV = Math.abs(p);
    }
  }

  const off = document.createElement("canvas");
  off.width = res; off.height = res;
  const octx = off.getContext("2d");
  const img = octx.createImageData(res, res);
  const d = img.data;
  for (let iy = 0; iy < res; iy++) {
    for (let ix = 0; ix < res; ix++) {
      const k = iy * res + ix;
      const g = Math.sign(vals[k]) * Math.pow(Math.abs(vals[k]) / maxV, 0.55);
      let rC = 10, gC = 14, bC = 26;
      if (g > 0) { rC = 10 + 46 * g; gC = 18 + 175 * g; bC = 32 + 216 * g; }
      else if (g < 0) { const t = -g; rC = 20 + 225 * t; gC = 14 + 62 * t; bC = 28 + 105 * t; }
      // Línea nodal dorada
      if (ix < res - 1 && iy < res - 1) {
        const gR = vals[k + 1] / maxV, gD = vals[k + res] / maxV, g0 = vals[k] / maxV;
        if (((g0 * gR < 0) && Math.abs(g0) + Math.abs(gR) > 0.015) ||
            ((g0 * gD < 0) && Math.abs(g0) + Math.abs(gD) > 0.015)) {
          rC = 250; gC = 204; bC = 21;
        }
      }
      const p4 = k * 4;
      d[p4] = Math.min(255, rC); d[p4 + 1] = Math.min(255, gC); d[p4 + 2] = Math.min(255, bC); d[p4 + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);

  const x0 = Math.round((w - side) / 2), y0 = 24;
  ctx.drawImage(off, x0, y0, side, side);
  ctx.strokeStyle = "#334155"; ctx.strokeRect(x0, y0, side, side);
  ctx.fillStyle = "#facc15"; ctx.font = "bold 11px Segoe UI, sans-serif"; ctx.textAlign = "center";
  ctx.fillText(`Plano ${plane} (±${ext.toFixed(1)} Å) — Líneas doradas: Nodos ψ = 0`, w / 2, 14);
  ctx.textAlign = "left";
}

// ============================================================================
// TABLA PERIÓDICA INTERACTIVA (MODAL)
// ============================================================================
function buildPeriodicTableModal() {
  const grid = document.getElementById("pt-grid");
  grid.innerHTML = "";
  const blkClass = { s: "blk-s", p: "blk-p", d: "blk-d", f: "blk-f" };
  for (const el of DB.elements) {
    const btn = document.createElement("button");
    btn.className = `pt-cell ${blkClass[el.blk] || "blk-s"}`;
    btn.dataset.z = String(el.Z);
    btn.style.gridRow = String(el.row);
    btn.style.gridColumn = String(el.col);
    btn.title = `${el.Z} - ${el.sym} (${el.name})`;
    btn.innerHTML = `<span class="z-num">${el.Z}</span>${el.sym}`;
    btn.onclick = () => {
      document.getElementById("pt-modal").classList.add("hidden");
      if (ptTarget === "A") {
        state.cmpA.Z = el.Z;
        document.getElementById("cmp-elem-a").value = String(el.Z);
        state.cmpA.q = populateChargeSelect(document.getElementById("cmp-q-a"), el.Z, 0);
        state.cmpA.orb = populateOrbitalSelect(document.getElementById("cmp-orb-a"), getSpecies(el.Z, state.cmpA.q), "HOMO");
        refreshComparator(true);
      } else if (ptTarget === "B") {
        state.cmpB.Z = el.Z;
        document.getElementById("cmp-elem-b").value = String(el.Z);
        state.cmpB.q = populateChargeSelect(document.getElementById("cmp-q-b"), el.Z, 0);
        state.cmpB.orb = populateOrbitalSelect(document.getElementById("cmp-orb-b"), getSpecies(el.Z, state.cmpB.q), "HOMO");
        refreshComparator(true);
      } else {
        state.sgl.Z = el.Z;
        document.getElementById("sgl-elem").value = String(el.Z);
        state.sgl.q = populateChargeSelect(document.getElementById("sgl-q"), el.Z, 0);
        syncSingleSelectors(true);
        refreshSingleView();
      }
    };
    grid.appendChild(btn);
  }
}

function openPeriodicTable(target) {
  ptTarget = target;
  const curZ = target === "A" ? state.cmpA.Z : (target === "B" ? state.cmpB.Z : state.sgl.Z);
  document.getElementById("pt-modal-title").textContent =
    target === "A" ? "🗂️ Seleccioná el Átomo A (Z = 1..103)" :
    target === "B" ? "🗂️ Seleccioná el Átomo B (Z = 1..103)" :
    "🗂️ Seleccioná un Átomo para Explorar Orbitales (Z = 1..103)";
  document.querySelectorAll(".pt-cell").forEach(c => {
    c.classList.toggle("selected", Number(c.dataset.z) === curZ);
  });
  document.getElementById("pt-modal").classList.remove("hidden");
}

// ============================================================================
// INICIALIZACIÓN
// ============================================================================
async function init() {
  const resp = await fetch("data/atoms_scf.json");
  DB = await resp.json();

  for (const key of Object.keys(DB.species)) {
    const [zStr, qStr] = key.split(":");
    const z = Number(zStr), q = Number(qStr);
    if (!CHARGES_BY_Z[z]) CHARGES_BY_Z[z] = [];
    CHARGES_BY_Z[z].push(q);
  }
  for (const z of Object.keys(CHARGES_BY_Z)) CHARGES_BY_Z[z].sort((a, b) => a - b);

  // Poblar selectores de elementos
  const optHtml = DB.elements.map(e => `<option value="${e.Z}">${e.Z} - ${e.sym} (${e.name}) [${e.blk}]</option>`).join("");
  for (const id of ["cmp-elem-a", "cmp-elem-b", "sgl-elem"]) {
    document.getElementById(id).innerHTML = optHtml;
  }

  buildPeriodicTableModal();

  // Escenarios WebGL 3D
  const onCmpDrag = (dx, dy) => {
    state.cmpRotY += dx * 0.011;
    state.cmpRotX += dy * 0.011;
    updateComparatorCameras();
  };
  const onCmpWheel = dy => {
    state.cmpZoom = Math.max(0.55, Math.min(2.3, state.cmpZoom * (dy < 0 ? 1.1 : 1 / 1.1)));
    updateComparatorCameras();
  };
  const onCmpResize = () => { if (stageCmpA && stageCmpB && DB) updateComparatorCameras(); };
  stageCmpA = new OrbitalStage(document.getElementById("gl-cmp-a"), onCmpDrag, onCmpWheel, onCmpResize);
  stageCmpB = new OrbitalStage(document.getElementById("gl-cmp-b"), onCmpDrag, onCmpWheel, onCmpResize);

  const onSglResize = () => {
    if (stageSgl && DB) stageSgl.setCameraForRadius(lastSglMaxR, state.sglRotX, state.sglRotY, state.sglZoom);
  };
  stageSgl = new OrbitalStage(
    document.getElementById("gl-single"),
    (dx, dy) => {
      state.sglRotY += dx * 0.011;
      state.sglRotX += dy * 0.011;
      stageSgl.setCameraForRadius(lastSglMaxR, state.sglRotX, state.sglRotY, state.sglZoom);
    },
    dy => {
      state.sglZoom = Math.max(0.55, Math.min(2.5, state.sglZoom * (dy < 0 ? 1.1 : 1 / 1.1)));
      stageSgl.setCameraForRadius(lastSglMaxR, state.sglRotX, state.sglRotY, state.sglZoom);
    },
    onSglResize
  );

  window.addEventListener("orientationchange", () => setTimeout(() => {
    stageCmpA.resize(); stageCmpB.resize(); stageSgl.resize();
    if (document.getElementById("tab-compare").classList.contains("active")) {
      drawComparisonPlots(getSpecies(state.cmpA.Z, state.cmpA.q), getSpecies(state.cmpB.Z, state.cmpB.q));
    } else {
      refreshSingleView();
    }
  }, 150));

  // Pestañas principales
  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".tab-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      const tabId = btn.dataset.tab;
      document.getElementById(`tab-${tabId}`).classList.add("active");
      if (tabId === "compare") {
        stageCmpA.resize(); stageCmpB.resize();
        refreshComparator(false);
      } else {
        stageSgl.resize();
        refreshSingleView();
      }
    };
  });

  // Sub-pestañas del gráfico radial del comparador: D(r)/Z_ef(r) vs Función de Onda R(r)/P(r)
  document.querySelectorAll(".mini-tab").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".mini-tab").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.cmpPlotMode = btn.dataset.cmpplot;
      drawComparisonPlots(getSpecies(state.cmpA.Z, state.cmpA.q), getSpecies(state.cmpB.Z, state.cmpB.q));
    };
  });

  // Sub-pestañas derechas del explorador individual
  document.querySelectorAll(".sub-tab").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".sub-tab").forEach(b => b.classList.remove("active"));
      document.querySelectorAll(".sub-panel").forEach(p => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(`subtab-${btn.dataset.subtab}`).classList.add("active");
      refreshSingleView();
    };
  });

  // Eventos Comparador A vs B
  document.getElementById("cmp-elem-a").onchange = e => {
    state.cmpA.Z = Number(e.target.value);
    state.cmpA.q = populateChargeSelect(document.getElementById("cmp-q-a"), state.cmpA.Z, 0);
    state.cmpA.orb = populateOrbitalSelect(document.getElementById("cmp-orb-a"), getSpecies(state.cmpA.Z, state.cmpA.q), "HOMO");
    refreshComparator(true);
  };
  document.getElementById("cmp-q-a").onchange = e => {
    state.cmpA.q = Number(e.target.value);
    state.cmpA.orb = populateOrbitalSelect(document.getElementById("cmp-orb-a"), getSpecies(state.cmpA.Z, state.cmpA.q), "HOMO");
    refreshComparator(true);
  };
  document.getElementById("cmp-orb-a").onchange = e => { state.cmpA.orb = e.target.value; refreshComparator(true); };

  document.getElementById("cmp-elem-b").onchange = e => {
    state.cmpB.Z = Number(e.target.value);
    state.cmpB.q = populateChargeSelect(document.getElementById("cmp-q-b"), state.cmpB.Z, 0);
    state.cmpB.orb = populateOrbitalSelect(document.getElementById("cmp-orb-b"), getSpecies(state.cmpB.Z, state.cmpB.q), "HOMO");
    refreshComparator(true);
  };
  document.getElementById("cmp-q-b").onchange = e => {
    state.cmpB.q = Number(e.target.value);
    state.cmpB.orb = populateOrbitalSelect(document.getElementById("cmp-orb-b"), getSpecies(state.cmpB.Z, state.cmpB.q), "HOMO");
    refreshComparator(true);
  };
  document.getElementById("cmp-orb-b").onchange = e => { state.cmpB.orb = e.target.value; refreshComparator(true); };

  document.getElementById("cmp-pt-a").onclick = () => openPeriodicTable("A");
  document.getElementById("cmp-pt-b").onclick = () => openPeriodicTable("B");
  document.getElementById("sgl-pt").onclick = () => openPeriodicTable("single");
  document.getElementById("pt-close").onclick = () => document.getElementById("pt-modal").classList.add("hidden");
  document.getElementById("pt-modal").onclick = e => { if (e.target.id === "pt-modal") e.target.classList.add("hidden"); };

  document.getElementById("cmp-swap").onclick = () => {
    const tmp = { ...state.cmpA };
    state.cmpA = { ...state.cmpB };
    state.cmpB = tmp;
    applyComparatorControls();
    refreshComparator(true);
  };

  document.getElementById("cmp-preset").onchange = e => {
    const [aStr, bStr] = e.target.value.split("|");
    const [za, qa] = aStr.split(":").map(Number);
    const [zb, qb] = bStr.split(":").map(Number);
    state.cmpA = { Z: za, q: qa, orb: "HOMO" };
    state.cmpB = { Z: zb, q: qb, orb: "HOMO" };
    applyComparatorControls();
    refreshComparator(true);
  };

  document.getElementById("cmp-style").onchange = e => { state.cmpStyle = e.target.value; refreshComparator(true); };
  document.getElementById("cmp-iso").oninput = e => {
    state.cmpIso = Number(e.target.value);
    document.getElementById("cmp-iso-val").textContent = state.cmpIso.toFixed(2);
    refreshComparator(true);
  };
  document.getElementById("cmp-common-scale").onchange = e => {
    state.cmpCommonScale = e.target.checked;
    refreshComparator(false);
  };

  // Eventos Explorador Individual
  document.getElementById("sgl-elem").onchange = e => {
    state.sgl.Z = Number(e.target.value);
    state.sgl.q = populateChargeSelect(document.getElementById("sgl-q"), state.sgl.Z, 0);
    syncSingleSelectors(true);
    refreshSingleView();
  };
  document.getElementById("sgl-q").onchange = e => {
    state.sgl.q = Number(e.target.value);
    syncSingleSelectors(true);
    refreshSingleView();
  };
  document.getElementById("sgl-n").onchange = e => { state.sgl.n = Number(e.target.value); syncSingleSelectors(false); refreshSingleView(); };
  document.getElementById("sgl-l").onchange = e => { state.sgl.l = Number(e.target.value); syncSingleSelectors(false); refreshSingleView(); };
  document.getElementById("sgl-m").onchange = e => { state.sgl.m = Number(e.target.value); syncSingleSelectors(false); refreshSingleView(); };
  document.getElementById("sgl-style").onchange = e => { state.sgl.style = e.target.value; refreshSingleView(); };
  document.getElementById("sgl-iso").oninput = e => {
    state.sgl.iso = Number(e.target.value);
    document.getElementById("sgl-iso-val").textContent = state.sgl.iso.toFixed(2);
    refreshSingleView();
  };
  document.querySelectorAll('input[name="sgl-plane"]').forEach(r => {
    r.onchange = e => { state.sgl.plane = e.target.value; drawSingleSlicePlot(getSpecies(state.sgl.Z, state.sgl.q), state.sgl.n, state.sgl.l, state.sgl.m, state.sgl.plane); };
  });
  document.querySelectorAll(".quick-presets .btn-chip").forEach(b => {
    b.onclick = () => {
      const [spStr, nS, lS, mS] = b.dataset.sgl.split("|");
      const [z, q] = spStr.split(":").map(Number);
      state.sgl.Z = z; state.sgl.q = q;
      state.sgl.n = Number(nS); state.sgl.l = Number(lS); state.sgl.m = Number(mS);
      document.getElementById("sgl-elem").value = String(z);
      populateChargeSelect(document.getElementById("sgl-q"), z, q);
      syncSingleSelectors(false);
      refreshSingleView();
    };
  });

  window.addEventListener("resize", () => {
    const cmpActive = document.getElementById("tab-compare").classList.contains("active");
    if (cmpActive) drawComparisonPlots(getSpecies(state.cmpA.Z, state.cmpA.q), getSpecies(state.cmpB.Z, state.cmpB.q));
    else refreshSingleView();
  });

  // Estado inicial
  applyComparatorControls();
  document.getElementById("sgl-elem").value = String(state.sgl.Z);
  populateChargeSelect(document.getElementById("sgl-q"), state.sgl.Z, state.sgl.q);
  syncSingleSelectors(false);
  refreshComparator(true);

  document.getElementById("loading-overlay").classList.add("hidden");
}

function applyComparatorControls() {
  document.getElementById("cmp-elem-a").value = String(state.cmpA.Z);
  state.cmpA.q = populateChargeSelect(document.getElementById("cmp-q-a"), state.cmpA.Z, state.cmpA.q);
  state.cmpA.orb = populateOrbitalSelect(document.getElementById("cmp-orb-a"), getSpecies(state.cmpA.Z, state.cmpA.q), state.cmpA.orb);

  document.getElementById("cmp-elem-b").value = String(state.cmpB.Z);
  state.cmpB.q = populateChargeSelect(document.getElementById("cmp-q-b"), state.cmpB.Z, state.cmpB.q);
  state.cmpB.orb = populateOrbitalSelect(document.getElementById("cmp-orb-b"), getSpecies(state.cmpB.Z, state.cmpB.q), state.cmpB.orb);
}

init().catch(err => {
  console.error(err);
  document.getElementById("loading-overlay").innerHTML =
    `<div class="loader-box"><p style="color:#fb7185">Error al cargar la base cuántica: ${err.message}</p></div>`;
});
