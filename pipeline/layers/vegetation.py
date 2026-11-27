"""NDVI/NDMI mensili Sentinel-2 sugli esagoni e 'firme' fenologiche per punto di campionamento.

Le firme sono pesi continui (0–1) per punto, mediati sull'esagono: non una classificazione,
ma un indizio di dove, dentro ciascun comune, stanno le diverse colture ISTAT.
  tree      chioma arborea (WorldCover albero, oppure verde sia d'inverno sia d'estate)
  olive     albero il cui verde crolla tra aprile e maggio (erba sotto gli ulivi che secca)
  fruit     albero che tiene tra aprile e maggio (ciliegio/frutta che mette le foglie)
  irrigated terra aperta verde d'estate (vigneti a tendone, ortaggi irrigui)
  flat      terra aperta bassa e piatta tutto l'anno (tendoni coperti da teli)
  cereal    verde in inverno-primavera, secco d'estate (seminativi)
  pasture   prati e arbusti con poca variazione stagionale"""
import numpy as np
from ..config import RAW, S2_YEAR
from ..geo import sample_raster

S2 = RAW / "s2"
MONTHS = [f"{m:02d}" for m in range(1, 13)]
PHENO = ("tree", "olive", "fruit", "irrigated", "flat", "cereal", "pasture")


def available():
    return all((S2 / f"ndvi_{S2_YEAR}_{m}.tif").exists() for m in MONTHS)


def sample(lons, lats):
    """Matrici (punti × 12) di NDVI e NDMI."""
    nd = np.stack([sample_raster([S2 / f"ndvi_{S2_YEAR}_{m}.tif"], lons, lats, crs=32633) / 1e4 for m in MONTHS], 1)
    nm = np.stack([sample_raster([S2 / f"ndmi_{S2_YEAR}_{m}.tif"], lons, lats, crs=32633) / 1e4 for m in MONTHS], 1)
    return nd, nm


def _c(x):
    return np.clip(x, 0, 1)


def signatures(nd, nm, wc):
    W = nd[:, [11, 0, 1]].mean(1)       # inverno
    P = nd[:, [2, 3]].mean(1)           # marzo-aprile
    S = nd[:, [5, 6, 7]].mean(1)        # giugno-agosto
    AMP = nd.max(1) - nd.min(1)
    D = nd[:, 3] - nd[:, 4]             # aprile - maggio
    ag = np.isin(wc, (10, 20, 30, 40)).astype(float)
    is_tree = (wc == 10).astype(float)
    tree = ag * np.maximum(is_tree, _c((S - 0.30) / 0.1) * _c((W - 0.40) / 0.1))
    d = _c(D / 0.15)
    open_ = ag * (1 - tree)
    return {
        "tree": tree,
        "olive": tree * (0.3 + 0.7 * d),
        "fruit": tree * (1 - 0.7 * d),
        "irrigated": open_ * _c((S - 0.30) / 0.12),
        "flat": open_ * ((AMP < 0.25) & (W < 0.5) & (S >= 0.24)),
        "cereal": open_ * _c((P - S - 0.2) / 0.2),
        "pasture": ag * np.isin(wc, (20, 30)) * _c((0.35 - AMP) / 0.2),
    }


def per_hex(owners, n, nd, nm, wc):
    """Statistiche per esagono: profilo NDVI mensile, medie, firme fenologiche."""
    tot = np.bincount(owners, minlength=n).astype(float)
    mean = lambda v: np.bincount(owners, weights=np.nan_to_num(v), minlength=n) / np.maximum(tot, 1)
    sig = signatures(nd, nm, wc)
    prof = np.stack([mean(nd[:, k]) for k in range(12)], 1)
    ndmi_s = mean(nm[:, [6, 7]].mean(1))
    sig_m = {k: mean(v) for k, v in sig.items()}
    out = []
    for i in range(n):
        out.append({"ndvi": [round(float(x), 3) for x in prof[i]],
                    "ndviMean": round(float(prof[i].mean()), 3),
                    "ndviSummer": round(float(prof[i, 5:8].mean()), 3),
                    "ndmiSummer": round(float(ndmi_s[i]), 3),
                    "pheno": {k: round(float(sig_m[k][i]), 3) for k in sig}})
    return out
