"""Masserie da OSM (nomi 'Masseria …', place/historic=farm) e Wikidata (tenute, masserie fortificate)."""
import json
import math
import h3
from ..config import RAW, H3_RES
from ..geo import load_osm

WD_TYPES = {"tenuta", "fortified farm", "masseria", "masseria fortificata", "casale"}
SKIP_TOURISM = set()  # agriturismi e B&B in masseria restano masserie


def _norm(n):
    n = n.lower().replace("masseria", "").replace("mass.", "").replace("jazzo", "")
    return "".join(ch for ch in n if ch.isalnum())


def _km(a, b):
    return math.hypot((a[0] - b[0]) * 111, (a[1] - b[1]) * 84)


PPTR_COMUNI = {"CONVERSANO", "CASTELLANA GROTTE", "MOLA DI BARI", "MONOPOLI", "POLIGNANO A MARE",
               "PUTIGNANO", "RUTIGLIANO", "TURI"}
PPTR_TYPES = {"MASSERIA", "JAZZO", "CASINO", "TRAPPETO", "POSTA"}


def pptr_masserie():
    """Masserie, jazzi, casini e trappeti censiti dal PPTR (siti storico-culturali)."""
    import shapefile
    from pyproj import Transformer
    tr = Transformer.from_crs(32633, 4326, always_xy=True)
    r = shapefile.Reader(str(RAW / "pptr" / "UCP - stratificazione insediativa - siti storico culturali"),
                         encoding="utf-8")
    out = []
    for sr in r.iterShapeRecords():
        rec = sr.record
        tipo, nome = rec["TIPO_SITO"].strip().upper(), rec["DENOMINAZI"].strip()
        if rec["COMUNE"].strip().upper() not in PPTR_COMUNI:
            continue
        if tipo not in PPTR_TYPES and not nome.upper().startswith(("MASSERIA", "JAZZO", "IAZZO")):
            continue
        x0, y0, x1, y1 = sr.shape.bbox
        lon, lat = tr.transform((x0 + x1) / 2, (y0 + y1) / 2)
        periodo = rec["PERIODO"].strip().rstrip(";")
        out.append({"name": nome.title() if nome else tipo.title(), "lat": lat, "lon": lon, "source": "PPTR",
                    "historic": True, "period": None if periodo in ("", "N.C.", "NC") else periodo,
                    "protected": rec["ID_VINCOLO"].strip() not in ("", "N.C.")})
    return out


def masserie(land):
    found = pptr_masserie()
    for e in load_osm("masserie"):
        t = e.get("tags", {})
        name = t.get("name", "")
        if not (name.lower().startswith(("masseria", "mass.", "jazzo", "iazzo"))
                or t.get("place") == "farm" or t.get("historic") == "farm"):
            continue
        lat, lon = (e["lat"], e["lon"]) if e["type"] == "node" else (e["center"]["lat"], e["center"]["lon"])
        found.append({"name": name or "Masseria", "lat": lat, "lon": lon, "source": "OSM",
                      "historic": bool(t.get("historic")) or t.get("heritage") is not None,
                      "tourism": t.get("tourism"), "osm": f"{e['type']}/{e['id']}"})
    from .wonders import CURATED_QIDS
    for it in json.loads((RAW / "wikidata_places.json").read_text()):
        if it["qid"] in CURATED_QIDS:
            continue
        if set(it["types"]) & WD_TYPES or it["name"].lower().startswith("masseria"):
            found.append({"name": it["name"][:1].upper() + it["name"][1:], "lat": it["lat"], "lon": it["lon"],
                          "source": "Wikidata", "historic": True, "qid": it["qid"]})
    # dedup: stesso nome entro 400 m, o qualsiasi entro 60 m
    out = []
    prio = {"PPTR": 0, "Wikidata": 1, "OSM": 2}
    for m in sorted(found, key=lambda m: (prio[m["source"]], not m["historic"])):
        p = (m["lat"], m["lon"])
        key = _norm(m["name"])
        if any((_km(p, (o["lat"], o["lon"])) < 0.5 and _norm(o["name"]) == key)
               or _km(p, (o["lat"], o["lon"])) < 0.12 for o in out):
            continue
        cell = h3.latlng_to_cell(m["lat"], m["lon"], H3_RES)
        if cell in land:
            out.append({**m, "cell": cell, "comune": land[cell]})
    return out
