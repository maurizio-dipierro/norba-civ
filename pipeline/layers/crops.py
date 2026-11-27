"""Colture per esagono: totali ISTAT (Censimento agricoltura 2020, ettari per comune)
ripartiti sugli esagoni in proporzione alla copertura del suolo osservata (WorldCover + OSM).

Nota: ISTAT attribuisce la superficie al comune del centro aziendale, quindi i totali
sono un'ottima stima della vocazione del comune ma non una mappa parcellare."""
import csv
from collections import defaultdict
import h3
from ..config import RAW, H3_RES

# ISTAT -> classi di gioco
CROPS = {
    "olive":   ("Olivo", ["OLIV"]),
    "fruit":   ("Ciliegio e frutta", ["FRUIT"]),
    "grapes":  ("Vite (vino e uva da tavola)", ["VINEY"]),
    "veg":     ("Ortaggi", ["VEGFR"]),
    "cereals": ("Cereali e seminativi", ["ARLAND"]),  # meno le ortive, v. sotto
    "pasture": ("Prati e pascoli", ["PGRAPM"]),
}
HEX_HA = h3.average_hexagon_area(H3_RES, "km^2") * 100


def load_istat():
    tot = defaultdict(dict)
    for r in csv.DictReader(open(RAW / "istat_crops_2020.csv", encoding="utf-8")):
        if r["DATA_TYPE"] == "ARU":  # superficie agricola utilizzata (ettari)
            tot[r["REF_AREA"]][r["TYPE_OF_CROP"]] = float(r["OBS_VALUE"])
    out = {}
    for code, v in tot.items():
        out[code] = {k: sum(v.get(c, 0) for c in codes) for k, (_, codes) in CROPS.items()}
        out[code]["cereals"] = max(0.0, out[code]["cereals"] - v.get("VEGFR", 0))
        out[code]["sau"] = v.get("ALL", 0)
    return out


def weights(t):
    """Peso di ogni coltura nell'esagono. Con Sentinel-2: firme fenologiche NDVI + indizi OSM.
    Senza: euristica WorldCover + quota."""
    w, l = t["wc"], t["lu"]
    if t["water"] or t.get("urban"):
        return None
    ph = t.get("pheno")
    if ph:
        nf = max(0.0, 1 - l["forest"])  # i boschi non sono coltivati
        return {
            "olive":   nf * ph["olive"] + 3 * l["olive"],
            "fruit":   nf * ph["fruit"] + 3 * (l["orchard"] + l["cherry"]),
            "grapes":  0.6 * ph["irrigated"] + ph["flat"] + 4 * l["vineyard"],
            "veg":     0.6 * ph["irrigated"],
            "cereals": ph["cereal"],
            "pasture": ph["pasture"] + 0.02,
        }
    free = max(0.0, 1 - l["forest"] - w["built"] - w["water"])
    tree, open_ = w["tree"] * free, (w["crop"] + w["grass"] + 0.5 * w["shrub"]) * free
    z = min(1.0, max(0.0, t["elev"] / 420))
    return {
        # olivo: alberi, prevalente in pianura costiera; ciliegio/frutta: alberi, più all'interno
        "olive":   tree * (1.5 - z) + 3 * l["olive"],
        "fruit":   tree * (0.5 + z) + 3 * (l["orchard"] + l["cherry"]),
        # vite a tendone: in WorldCover appare come seminativo/prato
        "grapes":  open_ * 0.8 + tree * 0.2 + 4 * l["vineyard"],
        "veg":     open_ * (1.2 - z),
        "cereals": open_ * (0.4 + z),
        "pasture": (w["grass"] + w["shrub"]) * free * (0.2 + z) ** 2,
    }


def allocate(tiles):
    istat = load_istat()
    W = {c: weights(t) for c, t in tiles.items() if t.get("comune")}
    sums = defaultdict(lambda: defaultdict(float))
    for c, wt in W.items():
        if wt:
            for k, v in wt.items():
                sums[tiles[c]["comune"]][k] += v
    for c, wt in W.items():
        t = tiles[c]
        if not wt:
            continue
        code = t["comune"]
        ha = {k: istat[code][k] * v / sums[code][k] if sums[code][k] else 0 for k, v in wt.items()}
        # non più della superficie dell'esagono: riscalo se serve
        s = sum(ha.values())
        if s > HEX_HA * 0.95:
            ha = {k: v * HEX_HA * 0.95 / s for k, v in ha.items()}
        t["crops"] = {k: round(v, 1) for k, v in ha.items() if v >= 0.5}
    return istat
