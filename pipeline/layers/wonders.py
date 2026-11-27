"""Meraviglie e siti da Wikidata (regola: notorietà = n. di voci Wikipedia collegate)."""
import json
import h3
from ..config import RAW, H3_RES

NATURAL = {"grotta", "grotta turistica"}
HERITAGE = {"castello", "cattedrale", "basilica minore", "abbazia", "sito archeologico", "chiesa", "monastero"}
FAITH = {"chiesa", "cattedrale", "basilica minore", "abbazia", "edificio religioso", "monastero",
         "santuario", "convento", "chiesa parrocchiale"}
CULTURE = {"pianta monumentale", "castello", "museo", "teatro", "sito archeologico", "faro", "torre", "palazzo",
           "monumento", "torre costiera", "biblioteca", "grotta", "grotta turistica"}
STATION = {"stazione ferroviaria", "fermata ferroviaria"}
HAMLET = {"frazione", "insediamento umano"}
WONDER_MIN_LINKS = 3

# Meraviglie aggiunte a mano (luoghi importanti poco presenti su Wikipedia)
CURATED = [
    {"name": "Castiglione", "qid": "Q111144337", "lat": 40.92272, "lon": 17.1279, "links": None,
     "types": ["borgo medievale abbandonato", "mura megalitiche", "torre"], "kind": "culture",
     "note": "insediamento peuceta, poi borgo medievale con torre e mura sulle fortificazioni megalitiche"},
]
CURATED_QIDS = {c["qid"] for c in CURATED}


def classify_places(land, lake_names):
    items = json.loads((RAW / "wikidata_places.json").read_text())
    wonders, sites, stations, hamlets = [], [], [], []
    for c in CURATED:
        wonders.append({**c, "cell": h3.latlng_to_cell(c["lat"], c["lon"], H3_RES)})
    for it in items:
        if it["qid"] in CURATED_QIDS:
            continue
        cell = h3.latlng_to_cell(it["lat"], it["lon"], H3_RES)
        if cell not in land:
            continue
        types = set(it["types"])
        rec = {"name": it["name"][:1].upper() + it["name"][1:], "qid": it["qid"], "cell": cell, "lat": it["lat"], "lon": it["lon"],
               "links": it["links"], "types": sorted(types)}
        if types & STATION:
            stations.append(rec)
        elif types & HAMLET:
            hamlets.append(rec)
        elif types & NATURAL and it["links"] >= WONDER_MIN_LINKS:
            wonders.append({**rec, "kind": "natural"})
        elif types & HERITAGE and it["links"] >= WONDER_MIN_LINKS:
            wonders.append({**rec, "kind": "faith" if types & FAITH else "culture"})
        elif types & (FAITH | CULTURE):
            sites.append({**rec, "kind": "faith" if types & FAITH else "culture"})

    # Laghi di Conversano (doline carsiche): una meraviglia naturale sul lago più grande
    laghi = [(n, p) for n, p in lake_names if n.lower().startswith("lago")
             and land.get(h3.latlng_to_cell(p.centroid.y, p.centroid.x, H3_RES)) == "072019"]
    if laghi:
        name, p = max(laghi, key=lambda x: x[1].area)
        c = p.centroid
        wonders.append({"name": "Laghi di Conversano", "qid": None,
                        "cell": h3.latlng_to_cell(c.y, c.x, H3_RES), "lat": c.y, "lon": c.x,
                        "links": None, "types": ["dolina carsica"], "kind": "natural",
                        "note": f"{len(laghi)} laghi in OSM, il maggiore è {name}"})
    # Dedup: una meraviglia per esagono (la più nota); le altre diventano siti
    wonders.sort(key=lambda w: -(w["links"] or 99))
    seen, final = set(), []
    for w in wonders:
        if w["cell"] in seen:
            sites.append(w)
        else:
            seen.add(w["cell"]); final.append(w)
    return final, sites, stations, hamlets
