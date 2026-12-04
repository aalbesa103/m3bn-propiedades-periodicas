# M3BN MolStudio Web — Propiedades Periódicas y Orbitales de Schrödinger (s, p, d, f)

Aplicación web interactiva y gratuita (100% estática, acelerada con WebGL Three.js) para explorar cómo las **propiedades periódicas** emergen de la **distribución electrónica** calculada mediante la Ecuación de Schrödinger Radial Kohn-Sham (SCF) para los **103 elementos (`Z = 1..103`) + 32 iones clave**.

**Autor:** Dr. Alberto G. Albesa · **Grupo M3BN** · **INIFTA (UNLP · CONICET)** — https://m3bn.github.io/

## Acceso Online (GitHub Pages)
👉 **https://aalbesa103.github.io/m3bn-propiedades-periodicas/**

## Funcionalidades
1. **⚖️ Comparador Periódico (`Átomo A vs Átomo B`)**:
   - Selección interactiva de **Átomo A / Átomo B** (desplegable + Tabla Periódica por bloques `s, p, d, f`), carga iónica y orbital (`HOMO` o cualquier subcapa `1s..6f`).
   - Casos clásicos listos: `Li → F` (Período), `Li ↓ K` (Grupo), `Na vs Na⁺`, `Cl vs Cl⁻`, `Ne vs Na⁺` y `O²⁻ vs Mg²⁺` (Isoelectrónicos), `Zr vs Hf` (Contracción Lantánida `4f`), `Fe vs Fe²⁺`.
   - Visualización **WebGL 3D** lado a lado en **misma escala espacial (Å)** o escala independiente (`Cristal 3D`, `Corte Nodal`, `Nube |ψ|²`, `Malla 3D`), con aros de contorno cuántico de Bader ($\rho = 0.001\,e/\text{Bohr}^3$) y $\langle r\rangle_{\text{val}}$.
   - Gráficos radiales superpuestos de $D(r) = 4\pi r^2\rho(r)$ y $Z_{\text{ef}}(r)$, tabla comparativa con referencias NIST/Pauling y explicación causal.
2. **⚛️ Explorador de Orbitales (`s, p, d, f`)**:
   - Todos los 16 armónicos esféricos reales (incluidos los **7 orbitales `f`**), funciones radiales $R_{n,l}(r)$ y $P(r) = r^2|R(r)|^2$, diagrama de niveles $\varepsilon(n,l)$ con regla de Hund y mapa nodal 2D (`XZ`, `XY`, `YZ`).
