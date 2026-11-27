"""Pipeline completa -> web/public/tiles.json"""
import json
from collections import defaultdict
import h3
from .config import OUT, COMUNI, H3_RES
from .geo import load_osm, cell_points
from .build_grid import build_grid
from .layers import terrain, landcover, features, cities, wonders, crops, masserie, vegetation
from . import yields

R = lambda x: round(x, 1)


def run():
    print("griglia…")
    comuni_poly, land, sea_cand = build_grid()
    cells = sorted(land) + sea_cand
    n = len(cells)
    owners, lons, lats = cell_points(cells)
    print(f"  {len(land)} esagoni di terra, {len(sea_cand)} candidati mare, {len(lons)} punti")

    print("quota…")
    elev = terrain.elevation(owners, lons, lats, n)
    print("copertura suolo…")
    wc = landcover.worldcover(owners, lons, lats, n)
    veg = [None] * n
    if vegetation.available():
        print("vegetazione Sentinel-2…")
        nd, nm = vegetation.sample(lons, lats)
        from .geo import sample_raster
        from .config import RAW
        wcp = sample_raster([RAW / "worldcover_N39E015.tif"], lons, lats)
        veg = vegetation.per_hex(owners, n, nd, nm, wcp)
    feats = load_osm("features")
    lu, lake_names = landcover.osm_landuse(feats, owners, lons, lats, n)

    tiles = {}
    for i, c in enumerate(cells):
        com = land.get(c)
        # mare: acqua in WorldCover, oppure quota 0 nel DEM (Copernicus mette il mare a 0 m)
        sea_dem = elev[i]["zmax"] <= 2 and elev[i]["elev"] <= 1
        water = wc[i]["water"] >= (0.6 if com else 0.5) or (not com and sea_dem)
        if not com and not water:
            # scoglio/molo sulla costa: lo assegno al comune confinante prevalente
            nbs = [land[nb] for nb in h3.grid_ring(c, 1) if nb in land]
            if len(nbs) >= 3 and wc[i]["water"] >= 0.15:
                com = max(set(nbs), key=nbs.count)
            else:
                continue  # terra di altri comuni: fuori mappa
        tiles[c] = {"h": c, "comune": com, "water": water, **elev[i], "wc": wc[i], "lu": lu[i]}
        if veg[i] and not water:
            tiles[c].update(veg[i])

    print("strade, ferrovie, lame, porti…")
    road, rail, lama, marina, edges = features.linear(feats, set(tiles))

    land_cells = {c for c, t in tiles.items() if not t["water"]}
    # laghi: poligoni d'acqua interni (doline, laghi) di almeno ~0,3 ha
    lake_cells = {h3.latlng_to_cell(p.centroid.y, p.centroid.x, H3_RES)
                  for name, p in lake_names if p.area > 3e-7 or name.lower().startswith("lago")}
    for c, t in tiles.items():
        if t["water"]:
            near_land = any(nb in land_cells for nb in h3.grid_ring(c, 1))
            t["terrain"] = "coast" if near_land else "ocean"
            t["hills"] = False
        else:
            terrain.classify(t)
            w, l = t["wc"], t["lu"]
            if c in lake_cells:
                t["feature"] = "lake"
            elif l["forest"] >= 0.3:
                t["feature"] = "woods"
            t["urban"] = w["built"] >= 0.35
            if l["quarry"] >= 0.08 and not t["urban"]:
                t["resource"] = "stone"
        if c in road: t["road"] = road[c]
        if c in rail: t["rail"] = True
        if c in lama and not t["water"]: t["lama"] = lama[c] or True
        if c in marina: t["port"] = True
    print("colture ISTAT…")
    istat = crops.allocate(tiles)
    CROP_RES = {"olive": "olive", "fruit": "cherry", "grapes": "grapes", "veg": "veg",
                "cereals": "wheat", "pasture": "cattle"}
    for t in tiles.values():
        cr = t.get("crops")
        if not cr:
            continue
        k, ha = max(cr.items(), key=lambda kv: kv[1])
        t["mainCrop"] = k
        # risorsa visibile solo dove la coltura è davvero dominante (come le risorse rare di Civ)
        if "resource" not in t and ha >= 0.5 * crops.HEX_HA:
            t["resource"] = CROP_RES[k]

    agr = sorted(t["ndviMean"] for t in tiles.values() if t.get("crops") and "ndviMean" in t)
    if agr:
        q3 = agr[int(len(agr) * 0.75)]
        for t in tiles.values():
            if t.get("crops") and t.get("ndviMean", 0) >= q3:
                t["fertile"] = True

    print("masserie…")
    mass = masserie.masserie(land)
    for m in mass:
        if m["cell"] in tiles:
            tiles[m["cell"]].setdefault("masserie", []).append(
                {k: m[k] for k in ("name", "historic", "source", "qid", "osm", "tourism", "period", "protected")
                 if m.get(k)})

    # pesce: mare costiero vicino a un porto
    for c in marina:
        for nb in h3.grid_disk(c, 2):
            if nb in tiles and tiles[nb]["terrain"] == "coast" and "resource" not in tiles[nb]:
                tiles[nb]["resource"] = "fish"
                break

    print("città, meraviglie, distretti…")
    city_list = cities.cities(land)
    city_cells = {c["cell"]: c for c in city_list}
    wonder_list, sites, stations, hamlets = wonders.classify_places(land, lake_names)
    w_by = defaultdict(list); s_by = defaultdict(list)
    for w in wonder_list: w_by[w["cell"]].append(w)
    for s in sites: s_by[s["cell"]].append(s)
    for s in stations:
        if s["cell"] in tiles: tiles[s["cell"]]["station"] = s["name"]

    for c, t in tiles.items():
        t["yields"] = yields.compute(t, w_by[c], s_by[c], c in city_cells)
        if c in city_cells:
            t["city"] = city_cells[c]["name"]

    districts = place_districts(tiles, city_list, stations, [w["cell"] for w in wonder_list])

    # aggregati per comune
    for city in city_list:
        mine = [t for t in tiles.values() if t["comune"] == city["istat"]]
        city["tiles"] = len(mine)
        city["totals"] = {k: sum(t["yields"][k] for t in mine) for k in mine[0]["yields"]}
        city["areaKm2"] = R(len(mine) * h3.average_hexagon_area(H3_RES, "km^2"))
        city["istatCrops"] = {k: round(v) for k, v in istat[city["istat"]].items()}
        city["masserie"] = sum(len(t.get("masserie", [])) for t in mine)

    out = {
        "meta": {"h3res": H3_RES, "generated": __import__("datetime").date.today().isoformat(),
                 "sources": ["OpenStreetMap (ODbL)", "Copernicus DEM GLO-30", "ESA WorldCover 2021 (CC-BY 4.0)",
                             "Wikidata (CC0) – popolazione ISTAT",
                             "ISTAT – 7° Censimento generale dell'agricoltura 2020 (CC-BY 4.0)",
                             "Copernicus Sentinel-2 L2A (compositi mensili NDVI/NDMI)"],
                 "ndviYear": __import__("pipeline.config", fromlist=["S2_YEAR"]).S2_YEAR},
        "cities": city_list,
        "wonders": wonder_list, "sites": sites, "hamlets": hamlets,
        "districts": districts,
        "edges": [[a, b, k, r] for (a, b, k), r in edges.items() if k != "road"],
        "roads": features.road_lines(set(tiles)),
        "cropLabels": {k: v[0] for k, v in crops.CROPS.items()},
        "tiles": [export_tile(t) for t in tiles.values()],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"scritto {OUT} ({OUT.stat().st_size // 1024} KB, {len(tiles)} esagoni)")
    return out


def export_tile(t):
    lat, lon = h3.cell_to_latlng(t["h"])
    keep = {k: t[k] for k in ("h", "comune", "terrain", "hills", "feature", "urban", "resource", "road",
                              "rail", "lama", "port", "station", "city", "yields", "crops", "mainCrop", "masserie",
                              "ndvi", "ndviMean", "ndviSummer", "ndmiSummer", "pheno", "fertile") if t.get(k) is not None and t.get(k) is not False}
    keep.update({"lat": round(lat, 5), "lon": round(lon, 5), "elev": R(t["elev"]),
                 "zmin": R(t["zmin"]), "zmax": R(t["zmax"]),
                 "wc": {k: v for k, v in t["wc"].items() if v >= 0.02},
                 "lu": {k: v for k, v in t["lu"].items() if v >= 0.02},
                 "poly": [[round(a, 5), round(b, 5)] for a, b in h3.cell_to_boundary(t["h"])]})
    return keep


def place_districts(tiles, city_list, stations, wonder_cells):
    """Distretti stile Civ, ricavati dai dati di ciascun comune."""
    used = {c["cell"] for c in city_list} | set(wonder_cells)
    out = []
    for city in city_list:
        code, center = city["istat"], city["cell"]
        near = [c for c in h3.grid_disk(center, 3)
                if c in tiles and tiles[c]["comune"] == code and c not in used]
        mine = [t for t in tiles.values() if t["comune"] == code]
        faith = sum(t["yields"]["faith"] for t in mine)
        culture = sum(t["yields"]["culture"] for t in mine)
        rules = [
            ("harbor", "Porto", any(t.get("port") for t in mine),
             lambda t: (5 if t.get("port") else 0) + (2 if t["terrain"] == "coast" else 0)),
            ("holy_site", "Luogo sacro", faith >= 3, lambda t: t["yields"]["faith"]),
            ("theater", "Piazza del teatro", culture >= 4, lambda t: t["yields"]["culture"]),
            ("commercial", "Centro commerciale", any(s["cell"] in tiles and tiles[s["cell"]]["comune"] == code
                                                     for s in stations),
             lambda t: (3 if t.get("station") else 0) + t.get("road", 0) + (1 if t.get("rail") else 0)),
            ("industrial", "Zona industriale", sum(1 for t in mine if t.get("urban")) >= 6,
             lambda t: (2 if t.get("urban") else 0) + (2 if t.get("rail") else 0) + t.get("road", 0) / 2
             - (3 if t["yields"]["culture"] + t["yields"]["faith"] else 0)),
        ]
        slots = 1 + (city["civPop"] - 1) // 3
        for kind, label, ok, score in rules:
            if not ok or slots == 0:
                continue
            pool = near if kind != "harbor" else [c for c in h3.grid_disk(center, 6)
                                                  if c in tiles and c not in used
                                                  and (tiles[c]["comune"] in (code, None))]
            if not pool:
                continue
            best = max(pool, key=lambda c: (score(tiles[c]), -h3.grid_distance(center, c)))
            if score(tiles[best]) <= 0:
                continue
            used.add(best)
            slots -= 1
            tiles[best]["district"] = kind
            out.append({"kind": kind, "label": label, "cell": best, "city": city["name"]})
    return out


if __name__ == "__main__":
    run()
