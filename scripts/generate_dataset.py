"""
Generador del dataset cuántico SCF (Z = 1..103 + 30 iones clave) para la versión web
de M3BN MolStudio — Comparador de Propiedades Periódicas y Orbitales de Schrödinger (s, p, d, f).

Grupo M3BN · INIFTA (UNLP · CONICET) — Dr. Alberto G. Albesa (https://m3bn.github.io/)
"""

import json
import os
import sys
import numpy as np

REA_DIR = r"c:\Users\Adm\Documents\REA"
if REA_DIR not in sys.path:
    sys.path.insert(0, REA_DIR)

import atomic_schrodinger_engine as ase

OUT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(os.path.join(OUT_DIR, "data"), exist_ok=True)

SPECIES_LIST = [(z, 0) for z in range(1, 104)] + [
    (1, -1), (3, 1), (4, 2), (7, -3), (8, -2), (9, -1),
    (11, 1), (12, 2), (13, 3), (15, -3), (16, -2), (17, -1),
    (19, 1), (20, 2), (22, 4), (24, 3), (25, 2), (26, 2), (26, 3),
    (27, 2), (28, 2), (29, 1), (29, 2), (30, 2), (35, -1),
    (37, 1), (38, 2), (53, -1), (55, 1), (56, 2), (60, 3), (92, 4),
]


def _round_list(arr, dec=4):
    return [round(float(x), dec) for x in arr]


def main():
    db = {"elements": [], "species": {}}
    for z, sym, nm, _mass, r_pt, c_pt, blk in ase.PERIODIC_TABLE_DATA:
        db["elements"].append({"Z": z, "sym": sym, "name": nm, "row": r_pt, "col": c_pt, "blk": blk})

    for z, q in SPECIES_LIST:
        res = ase.AtomicSchrodingerSolver.solve_atom(Z=z, charge=q, model="scf", max_n=6)
        props = ase.compute_periodic_properties(res)

        r_max_save = max(props["r_95_ang"] * 2.4, props["r_valence_mean_ang"] * 2.8, 5.5)
        r_max_save = min(r_max_save, float(res["r_ang"][-1]))
        u = np.linspace(0.0, 1.0, 80)
        r_grid = 0.008 + (r_max_save - 0.008) * (u ** 1.65)
        D_interp = np.interp(r_grid, props["r_ang"], props["D_r_ang"])
        Zef_interp = np.interp(r_grid, props["r_ang"], props["Z_eff_r"])

        subs_out = []
        occ_subs = [s for s in res["subshells"] if s["occupancy"] > 0]
        homo_n = max((s["n"] for s in occ_subs), default=1)
        for s in res["subshells"]:
            save_curve = (s["occupancy"] > 0) or (s["n"] <= max(homo_n, 4) and s["l"] <= 3)
            entry = {
                "n": int(s["n"]), "l": int(s["l"]), "sub": s["subshell"],
                "occ": int(s["occupancy"]), "cap": int(s["capacity"]),
                "ev": round(float(s["energy_ev"]), 3),
                "zef": round(float(s["z_eff"]), 3),
                "rmean": round(float(s["r_mean_ang"]), 3),
                "rpeak": round(float(s["r_peak_ang"]), 3),
                "nodes": [round(float(x), 3) for x in s["radial_nodes_ang"]],
            }
            if save_curve:
                R_int = np.interp(r_grid, res["r_ang"], s["R_bohr"])
                entry["R"] = _round_list(R_int, 4)
            subs_out.append(entry)

        key = f"{z}:{q}"
        db["species"][key] = {
            "Z": z, "q": q, "sym": res["symbol"], "name": res["name"],
            "blk": res["block"], "ne": int(res["n_electrons"]),
            "cfg": res["config_short"],
            "period": int(props["period"]), "group": int(props["group"]),
            "homo": props["homo_subshell"], "homo_ev": round(float(props["homo_energy_ev"]), 3),
            "r95": round(float(props["r_95_ang"]), 3),
            "rval": round(float(props["r_valence_mean_ang"]), 3),
            "zef": round(float(props["z_eff_valence"]), 3),
            "ie": round(float(props["ie_quantum_ev"]), 3),
            "chi": round(float(props["chi_quantum_allen"]), 3),
            "alpha": round(float(props["polarizability_ang3"]), 3),
            "ie_exp": round(float(props["ie1_nist_ev"]), 2) if props.get("ie1_nist_ev") else None,
            "chi_exp": round(float(props["chi_pauling_ref"]), 2) if props.get("chi_pauling_ref") else None,
            "rcov_exp": round(float(props["r_cov_exp_ang"]), 2) if props.get("r_cov_exp_ang") else None,
            "r": _round_list(r_grid, 4),
            "Dr": _round_list(D_interp, 4),
            "Zefr": _round_list(Zef_interp, 3),
            "subs": subs_out,
        }

    out_fp = os.path.join(OUT_DIR, "data", "atoms_scf.json")
    with open(out_fp, "w", encoding="utf-8") as f:
        json.dump(db, f, separators=(",", ":"), ensure_ascii=False)
    print(f"Wrote {out_fp} ({os.path.getsize(out_fp) / 1024:.1f} KB, {len(db['species'])} species)")


if __name__ == "__main__":
    main()
