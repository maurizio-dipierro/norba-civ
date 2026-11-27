"""ESA WorldCover + OSM landuse -> frazioni di copertura per esagono."""
import numpy as np
from ..config import RAW
from ..geo import sample_raster, fraction_in, osm_polygon

WC = {10: "tree", 20: "shrub", 30: "grass", 40: "crop", 50: "built", 60: "bare", 80: "water", 90: "wetland"}


def worldcover(owners, lons, lats, n):
    v = sample_raster([RAW / "worldcover_N39E015.tif"], lons, lats)
    tot = np.bincount(owners, minlength=n)
    res = [{} for _ in range(n)]
    for code, name in WC.items():
        f = np.bincount(owners, weights=(v == code), minlength=n) / np.maximum(tot, 1)
        for i in range(n):
            res[i][name] = round(float(f[i]), 3)
    return res


def osm_landuse(features, owners, lons, lats, n):
    groups = {"olive": [], "cherry": [], "orchard": [], "vineyard": [], "forest": [],
              "quarry": [], "lake": []}
    lake_names = []
    for el in features:
        t = el.get("tags", {})
        lu, nat = t.get("landuse"), t.get("natural")
        key = None
        if lu == "orchard":
            key = {"olive_trees": "olive", "cherry_trees": "cherry"}.get(t.get("trees"), "orchard")
        elif lu == "vineyard":
            key = "vineyard"
        elif lu == "forest" or nat == "wood":
            key = "forest"
        elif lu == "quarry":
            key = "quarry"
        elif nat == "water" and t.get("water") not in ("wastewater", "basin", "reservoir", "pond") \
                and "piscina" not in t.get("name", "").lower():
            key = "lake"
        if not key:
            continue
        p = osm_polygon(el)
        if p is None or p.is_empty:
            continue
        groups[key].append(p)
        if key == "lake":
            lake_names.append((t.get("name", ""), p))
    fr = {k: fraction_in(v, owners, lons, lats, n) for k, v in groups.items()}
    return [{k: round(float(fr[k][i]), 3) for k in fr} for i in range(n)], lake_names
