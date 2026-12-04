/**
 * quantum_math.js — Armónicos Esféricos Reales (s, 3p, 5d, 7f), Marching Tetrahedra Hermético (0->7),
 * Nube de Probabilidad de Born |ψ|² y Motor Causal de Propiedades Periódicas.
 *
 * Grupo M3BN · INIFTA (UNLP · CONICET) — Dr. Alberto G. Albesa (https://m3bn.github.io/)
 */

const L_SYMBOLS = ["s", "p", "d", "f"];
const BOHR_TO_ANG = 0.529177210903;

const ANGULAR_ORBITALS_BY_L = {
  0: [{ m: 0, key: "s", title: "s (m=0)", nodal: "0 nodos angulares (simetría esférica)" }],
  1: [
    { m: 0, key: "p_z", title: "p_z (m=0)", nodal: "1 plano nodal (z = 0)" },
    { m: 1, key: "p_x", title: "p_x (m=+1)", nodal: "1 plano nodal (x = 0)" },
    { m: -1, key: "p_y", title: "p_y (m=-1)", nodal: "1 plano nodal (y = 0)" },
  ],
  2: [
    { m: 0, key: "d_z2", title: "d_z² (m=0)", nodal: "2 conos nodales (3z² = r²)" },
    { m: 1, key: "d_xz", title: "d_xz (m=+1)", nodal: "2 planos nodales (x = 0, z = 0)" },
    { m: -1, key: "d_yz", title: "d_yz (m=-1)", nodal: "2 planos nodales (y = 0, z = 0)" },
    { m: 2, key: "d_x2-y2", title: "d_x²-y² (m=+2)", nodal: "2 planos nodales (x = ±y)" },
    { m: -2, key: "d_xy", title: "d_xy (m=-2)", nodal: "2 planos nodales (x = 0, y = 0)" },
  ],
  3: [
    { m: 0, key: "f_z3", title: "f_z³ (m=0)", nodal: "1 plano nodal (z=0) + 2 conos nodales" },
    { m: 1, key: "f_xz2", title: "f_xz² (m=+1)", nodal: "1 plano (x=0) + 2 conos (5z²=r²)" },
    { m: -1, key: "f_yz2", title: "f_yz² (m=-1)", nodal: "1 plano (y=0) + 2 conos (5z²=r²)" },
    { m: 2, key: "f_z(x2-y2)", title: "f_z(x²-y²) (m=+2)", nodal: "3 planos nodales (z=0, x=±y)" },
    { m: -2, key: "f_xyz", title: "f_xyz (m=-2)", nodal: "3 planos nodales (x=0, y=0, z=0)" },
    { m: 3, key: "f_x(x2-3y2)", title: "f_x(x²-3y²) (m=+3)", nodal: "3 planos nodales verticales" },
    { m: -3, key: "f_y(3x2-y2)", title: "f_y(3x²-y²) (m=-3)", nodal: "3 planos nodales verticales" },
  ],
};

function evalRealYlm(l, m, x, y, z, r) {
  const rr = Math.max(r, 1e-12);
  const ux = x / rr, uy = y / rr, uz = z / rr;
  if (l === 0) return 0.28209479177387814; // 1/(2*sqrt(pi))
  if (l === 1) {
    const c = 0.4886025119029199; // sqrt(3/(4*pi))
    if (m === 0) return c * uz;
    if (m === 1) return c * ux;
    return c * uy;
  }
  if (l === 2) {
    if (m === 0) return 0.31539156525252005 * (3 * uz * uz - 1);
    if (m === 1) return 1.0925484305920792 * ux * uz;
    if (m === -1) return 1.0925484305920792 * uy * uz;
    if (m === 2) return 0.5462742152960396 * (ux * ux - uy * uy);
    return 1.0925484305920792 * ux * uy;
  }
  // l === 3 (7 orbitales f reales)
  if (m === 0) return 0.3731763325901154 * uz * (5 * uz * uz - 3);
  if (m === 1) return 0.4570457994644658 * ux * (5 * uz * uz - 1);
  if (m === -1) return 0.4570457994644658 * uy * (5 * uz * uz - 1);
  if (m === 2) return 1.445305721320277 * uz * (ux * ux - uy * uy);
  if (m === -2) return 2.890611442640554 * ux * uy * uz;
  if (m === 3) return 0.5900435899266435 * ux * (ux * ux - 3 * uy * uy);
  return 0.5900435899266435 * uy * (3 * ux * ux - uy * uy);
}

function factorial(k) {
  let r = 1;
  for (let i = 2; i <= k; i++) r *= i;
  return r;
}

function assocLaguerre(p, k, x) {
  if (p <= 0) return 1.0;
  if (p === 1) return 1.0 + k - x;
  let L0 = 1.0, L1 = 1.0 + k - x;
  for (let j = 2; j <= p; j++) {
    const L2 = ((2 * j - 1 + k - x) * L1 - (j - 1 + k) * L0) / j;
    L0 = L1; L1 = L2;
  }
  return L1;
}

function evalRadialAnalytical(n, l, zEff, rAng) {
  const rB = Math.max(rAng / BOHR_TO_ANG, 1e-8);
  const rho = (2.0 * zEff * rB) / n;
  const p = n - l - 1;
  const norm = Math.sqrt(Math.pow((2 * zEff) / n, 3) * (factorial(p) / (2 * n * factorial(n + l))));
  return norm * Math.exp(-0.5 * rho) * Math.pow(rho, l) * assocLaguerre(p, 2 * l + 1, rho);
}

function interpArray(xs, ys, x) {
  const n = xs.length;
  if (x <= xs[0]) return ys[0];
  if (x >= xs[n - 1]) return ys[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] <= x) lo = mid; else hi = mid;
  }
  const t = (x - xs[lo]) / Math.max(xs[hi] - xs[lo], 1e-12);
  return ys[lo] + t * (ys[hi] - ys[lo]);
}

function getSubshell(sp, n, l) {
  return sp.subs.find(s => s.n === n && s.l === l) || sp.subs[sp.subs.length - 1];
}

function getHomoSubshell(sp) {
  const occ = sp.subs.filter(s => s.occ > 0);
  if (!occ.length) return sp.subs[0];
  return occ.reduce((best, s) => (s.ev > best.ev ? s : best), occ[0]);
}

function evalRadial(sp, n, l, rAng) {
  const sub = sp.subs.find(s => s.n === n && s.l === l);
  if (sub && sub.R) {
    if (rAng > sp.r[sp.r.length - 1]) return 0.0;
    return interpArray(sp.r, sub.R, rAng);
  }
  const zef = sub ? sub.zef : Math.max(1.0, sp.zef);
  return evalRadialAnalytical(n, l, zef, rAng);
}

function computeExtentAng(sp, n, l) {
  const sub = getSubshell(sp, n, l);
  const rMean = sub ? sub.rmean : sp.rval;
  return Math.max(1.4, Math.min(14.0, rMean * 2.15 + 0.65));
}

// 6 tetraedros de Kuhn exactos a lo largo de la diagonal 0=(0,0,0) -> 7=(1,1,1) (malla 100% hermética)
const KUHN_TETS = [
  [0, 4, 6, 7],
  [0, 4, 5, 7],
  [0, 2, 6, 7],
  [0, 2, 3, 7],
  [0, 1, 5, 7],
  [0, 1, 3, 7],
];

/**
 * Extrae geometrías WebGL (posiciones + normales suaves) para las dos fases (+1 y -1)
 * usando Marching Tetrahedra hermético.
 */
function extractOrbitalMeshes(sp, n, l, m, isoFraction = 0.20, gridRes = 30, cutaway = false) {
  const ext = computeExtentAng(sp, n, l);
  const ax = new Float32Array(gridRes);
  for (let i = 0; i < gridRes; i++) ax[i] = -ext + (2 * ext * i) / (gridRes - 1);

  const N = gridRes;
  const psi = new Float32Array(N * N * N);
  const subInfo = getSubshell(sp, n, l);
  const outerNodeR = (l === 0 && subInfo && subInfo.nodes && subInfo.nodes.length > 0)
    ? subInfo.nodes[subInfo.nodes.length - 1]
    : 0.0;
  let maxAbs = 0.0;
  let maxAbsOuter = 0.0;
  let idx = 0;
  for (let ix = 0; ix < N; ix++) {
    const x = ax[ix];
    for (let iy = 0; iy < N; iy++) {
      const y = ax[iy];
      for (let iz = 0; iz < N; iz++) {
        const z = ax[iz];
        const r = Math.hypot(x, y, z);
        let v = evalRadial(sp, n, l, r) * evalRealYlm(l, m, x, y, z, r);
        const av = Math.abs(v);
        if (av > maxAbs) maxAbs = av;
        if (r >= outerNodeR && av > maxAbsOuter) maxAbsOuter = av;
        if (cutaway && x > 0 && z > 0) v = 0.0;
        psi[idx++] = v;
      }
    }
  }
  const refMax = (outerNodeR > 0.0 && maxAbsOuter > 1e-12) ? maxAbsOuter : maxAbs;
  if (refMax < 1e-12) return { meshes: [], extent: ext, maxMeshR: ext * 0.6 };

  const iso = Math.max(0.02, Math.min(0.85, isoFraction)) * refMax;
  const meshes = [];
  let maxMeshR = 0.0;
  const gStrideX = N * N, gStrideY = N;

  for (const phase of [1, -1]) {
    const posArr = [];
    const ptsC = new Array(8);
    const valC = new Float64Array(8);

    const interpEdge = (u, v) => {
      const denom = valC[v] - valC[u];
      let t = Math.abs(denom) > 1e-14 ? (iso - valC[u]) / denom : 0.5;
      t = Math.max(0.01, Math.min(0.99, t));
      const p1 = ptsC[u], p2 = ptsC[v];
      const px = p1[0] + t * (p2[0] - p1[0]);
      const py = p1[1] + t * (p2[1] - p1[1]);
      const pz = p1[2] + t * (p2[2] - p1[2]);
      const rr = Math.hypot(px, py, pz);
      if (rr > maxMeshR) maxMeshR = rr;
      return [px, py, pz];
    };

    for (let ix = 0; ix < N - 1; ix++) {
      const x0 = ax[ix], x1 = ax[ix + 1];
      for (let iy = 0; iy < N - 1; iy++) {
        const y0 = ax[iy], y1 = ax[iy + 1];
        for (let iz = 0; iz < N - 1; iz++) {
          const b000 = ix * gStrideX + iy * gStrideY + iz;
          valC[0] = phase * psi[b000];
          valC[1] = phase * psi[b000 + 1];
          valC[2] = phase * psi[b000 + gStrideY];
          valC[3] = phase * psi[b000 + gStrideY + 1];
          valC[4] = phase * psi[b000 + gStrideX];
          valC[5] = phase * psi[b000 + gStrideX + 1];
          valC[6] = phase * psi[b000 + gStrideX + gStrideY];
          valC[7] = phase * psi[b000 + gStrideX + gStrideY + 1];

          let cMin = valC[0], cMax = valC[0];
          for (let k = 1; k < 8; k++) {
            if (valC[k] < cMin) cMin = valC[k];
            if (valC[k] > cMax) cMax = valC[k];
          }
          if (cMax < iso || cMin >= iso) continue;

          const z0 = ax[iz], z1 = ax[iz + 1];
          ptsC[0] = [x0, y0, z0]; ptsC[1] = [x0, y0, z1];
          ptsC[2] = [x0, y1, z0]; ptsC[3] = [x0, y1, z1];
          ptsC[4] = [x1, y0, z0]; ptsC[5] = [x1, y0, z1];
          ptsC[6] = [x1, y1, z0]; ptsC[7] = [x1, y1, z1];

          for (let ti = 0; ti < 6; ti++) {
            const tet = KUHN_TETS[ti];
            const ins = [], out = [];
            for (let k = 0; k < 4; k++) {
              const u = tet[k];
              if (valC[u] >= iso) ins.push(u); else out.push(u);
            }
            const ni = ins.length;
            if (ni === 0 || ni === 4) continue;
            if (ni === 1) {
              const va = interpEdge(ins[0], out[0]);
              const vb = interpEdge(ins[0], out[1]);
              const vc = interpEdge(ins[0], out[2]);
              posArr.push(...va, ...vb, ...vc);
            } else if (ni === 3) {
              const va = interpEdge(out[0], ins[0]);
              const vb = interpEdge(out[0], ins[1]);
              const vc = interpEdge(out[0], ins[2]);
              posArr.push(...va, ...vc, ...vb);
            } else {
              const v00 = interpEdge(ins[0], out[0]);
              const v01 = interpEdge(ins[0], out[1]);
              const v10 = interpEdge(ins[1], out[0]);
              const v11 = interpEdge(ins[1], out[1]);
              posArr.push(...v00, ...v01, ...v11, ...v00, ...v11, ...v10);
            }
          }
        }
      }
    }
    if (posArr.length > 0) {
      // Asegurar orientación consistente usando gradiente numérico de psi
      const pos = new Float32Array(posArr);
      const norm = new Float32Array(pos.length);
      const h = Math.max(ext * 0.015, 0.02);
      for (let i = 0; i < pos.length; i += 3) {
        const px = pos[i], py = pos[i + 1], pz = pos[i + 2];
        const fx = phase * evalRadial(sp, n, l, Math.hypot(px + h, py, pz)) * evalRealYlm(l, m, px + h, py, pz, Math.hypot(px + h, py, pz))
                 - phase * evalRadial(sp, n, l, Math.hypot(px - h, py, pz)) * evalRealYlm(l, m, px - h, py, pz, Math.hypot(px - h, py, pz));
        const fy = phase * evalRadial(sp, n, l, Math.hypot(px, py + h, pz)) * evalRealYlm(l, m, px, py + h, pz, Math.hypot(px, py + h, pz))
                 - phase * evalRadial(sp, n, l, Math.hypot(px, py - h, pz)) * evalRealYlm(l, m, px, py - h, pz, Math.hypot(px, py - h, pz));
        const fz = phase * evalRadial(sp, n, l, Math.hypot(px, py, pz + h)) * evalRealYlm(l, m, px, py, pz + h, Math.hypot(px, py, pz + h))
                 - phase * evalRadial(sp, n, l, Math.hypot(px, py, pz - h)) * evalRealYlm(l, m, px, py, pz - h, Math.hypot(px, py, pz - h));
        const len = Math.hypot(fx, fy, fz) || 1.0;
        norm[i] = -fx / len; norm[i + 1] = -fy / len; norm[i + 2] = -fz / len;
      }
      meshes.push({ phase, positions: pos, normals: norm });
    }
  }
  return { meshes, extent: ext, maxMeshR: maxMeshR || ext * 0.6 };
}

function sampleBornCloud(sp, n, l, m, nPoints = 2200) {
  const ext = computeExtentAng(sp, n, l);
  let maxP = 0.0;
  for (let i = 0; i < 600; i++) {
    const x = (Math.random() * 2 - 1) * ext;
    const y = (Math.random() * 2 - 1) * ext;
    const z = (Math.random() * 2 - 1) * ext;
    const r = Math.hypot(x, y, z);
    const v = evalRadial(sp, n, l, r) * evalRealYlm(l, m, x, y, z, r);
    if (v * v > maxP) maxP = v * v;
  }
  maxP = Math.max(maxP, 1e-12);
  const pos = [], col = [];
  let maxR = 0.5;
  let tries = 0;
  while (pos.length / 3 < nPoints && tries < nPoints * 65) {
    tries++;
    const x = (Math.random() * 2 - 1) * ext;
    const y = (Math.random() * 2 - 1) * ext;
    const z = (Math.random() * 2 - 1) * ext;
    const r = Math.hypot(x, y, z);
    if (r > ext) continue;
    const v = evalRadial(sp, n, l, r) * evalRealYlm(l, m, x, y, z, r);
    if (Math.random() * maxP <= v * v) {
      pos.push(x, y, z);
      if (r > maxR) maxR = r;
      if (v >= 0) col.push(0.22, 0.74, 0.97); else col.push(0.98, 0.44, 0.52);
    }
  }
  return { positions: new Float32Array(pos), colors: new Float32Array(col), maxR };
}

function formatIonLabel(sp) {
  if (sp.q === 0) return sp.sym;
  const absQ = Math.abs(sp.q);
  const sup = (absQ > 1 ? String(absQ) : "") + (sp.q > 0 ? "+" : "−");
  return sp.sym + sup;
}

function compareSpecies(a, b) {
  const la = formatIonLabel(a), lb = formatIonLabel(b);
  let title = `Comparación Cuántica General: ${la} vs ${lb}`;
  if (a.Z === b.Z && a.q !== b.q) {
    title = `Efecto de la Ionización sobre el Mismo Núcleo (${la} vs ${lb})`;
  } else if (a.ne === b.ne && a.Z !== b.Z) {
    title = `Serie Isoelectrónica (${a.ne} e⁻): ${la} vs ${lb}`;
  } else if (a.q === 0 && b.q === 0 && a.group === b.group && a.group > 0) {
    const lanth = (a.period === 5 && b.period === 6 && a.group >= 4 && a.group <= 11) ||
                  (b.period === 5 && a.period === 6 && a.group >= 4 && a.group <= 11);
    title = lanth
      ? `Contracción Lantánida (bloque 4f): ${la} vs ${lb} (Grupo ${a.group})`
      : `Tendencia en un Mismo Grupo (Columna ${a.group}: ${la} vs ${lb})`;
  } else if (a.q === 0 && b.q === 0 && a.period === b.period) {
    title = `Tendencia en un Mismo Período (Fila ${a.period}: ${la} vs ${lb})`;
  }

  const insights = [];
  if (a.Z === b.Z && a.q !== b.q) {
    const [cat, ref] = a.q > b.q ? [a, b] : [b, a];
    insights.push(
      `Mismo núcleo (Z = ${a.Z}), pero ${formatIonLabel(cat)} tiene menos repulsión electrón-electrón (${cat.ne} vs ${ref.ne} e⁻): la nube se contrae de ${ref.r95.toFixed(2)} Å a ${cat.r95.toFixed(2)} Å y la energía de ionización −ε_HOMO salta de ${ref.ie.toFixed(2)} a ${cat.ie.toFixed(2)} eV.`
    );
  } else if (a.ne === b.ne && a.Z !== b.Z) {
    const [hi, lo] = a.Z > b.Z ? [a, b] : [b, a];
    insights.push(
      `Idéntico número de electrones (${a.ne} e⁻), pero ${formatIonLabel(hi)} tiene mayor carga nuclear (Z = ${hi.Z} vs ${lo.Z}): mayor atracción sin apantallamiento extra contrae el radio de ${lo.r95.toFixed(2)} Å a ${hi.r95.toFixed(2)} Å y eleva −ε_HOMO de ${lo.ie.toFixed(2)} a ${hi.ie.toFixed(2)} eV.`
    );
  } else if (title.includes("Contracción Lantánida")) {
    insights.push(
      `Aunque uno suma una capa principal extra y +32 protones, los 14 electrones 4f apantallan muy mal la carga nuclear por su geometría difusa (l = 3): los radios cuánticos quedan casi idénticos (${a.r95.toFixed(2)} Å vs ${b.r95.toFixed(2)} Å).`
    );
  } else if (a.q === 0 && b.q === 0 && a.period === b.period) {
    const [hi, lo] = a.Z > b.Z ? [a, b] : [b, a];
    insights.push(
      `En el período ${a.period} los electrones se agregan a la misma capa principal (n = ${a.period}), por lo que el apantallamiento interno apenas crece mientras Z sube de ${lo.Z} a ${hi.Z}: Z_ef(HOMO) aumenta (${lo.zef.toFixed(2)} → ${hi.zef.toFixed(2)}), el radio se contrae (${lo.r95.toFixed(2)} → ${hi.r95.toFixed(2)} Å) y suben −ε_HOMO y χ.`
    );
  } else if (a.q === 0 && b.q === 0 && a.group === b.group && a.group > 0) {
    const [hi, lo] = a.period > b.period ? [a, b] : [b, a];
    insights.push(
      `Al bajar en el grupo ${a.group}, ${formatIonLabel(hi)} agrega capas completas (HOMO ${hi.homo} vs ${lo.homo}) con más nodos radiales: la densidad se desplaza hacia afuera (⟨r⟩val: ${lo.rval.toFixed(2)} → ${hi.rval.toFixed(2)} Å), baja la energía de ionización (${lo.ie.toFixed(2)} → ${hi.ie.toFixed(2)} eV) y la nube se vuelve mucho más polarizable.`
    );
  }

  const [bigger, smaller] = a.r95 >= b.r95 ? [a, b] : [b, a];
  const ratioAlpha = Math.max(a.alpha, b.alpha) / Math.max(Math.min(a.alpha, b.alpha), 1e-4);
  insights.push(
    `Distribución radial y tamaño: el contorno cuántico ρ = 0.001 e/Bohr³ es mayor en ${formatIonLabel(bigger)} (${bigger.r95.toFixed(2)} Å) que en ${formatIonLabel(smaller)} (${smaller.r95.toFixed(2)} Å); su polarizabilidad eléctrica α es ${ratioAlpha.toFixed(2)}× mayor.`
  );
  const [hard, soft] = a.chi >= b.chi ? [a, b] : [b, a];
  insights.push(
    `Electronegatividad y enlace: ${formatIonLabel(hard)} retiene sus electrones de valencia con mayor energía media (χ_Allen = ${hard.chi.toFixed(2)} vs ${soft.chi.toFixed(2)}), tendiendo a atraer densidad electrónica frente a ${formatIonLabel(soft)}.`
  );

  return { title, labelA: la, labelB: lb, insights };
}
