"""Città (una per comune) e borgate, da OSM place + popolazione Wikidata/ISTAT."""
import json
import math
import h3
from ..config import RAW, COMUNI, H3_RES
from ..geo import load_osm


def civ_pop(residents):
    return max(1, round(math.log2(residents / 1000)) + 1)


def cities(land):
    pop = json.loads((RAW / "population.json").read_text())
    places = {e["tags"]["name"]: e for e in load_osm("places")}
    out = []
    for code, c in COMUNI.items():
        node = places[c["name"]]
        cell = h3.latlng_to_cell(node["lat"], node["lon"], H3_RES)
        if land.get(cell) != code:  # centro sulla costa: esagono di terra più vicino
            cell = min((x for x, k in land.items() if k == code), key=lambda x: h3.grid_distance(cell, x))
        p = pop[code]
        out.append({"istat": code, "name": c["name"], "color": c["color"], "cell": cell,
                    "lat": node["lat"], "lon": node["lon"], "residents": p["pop"],
                    "residentsDate": p["date"], "civPop": civ_pop(p["pop"])})
    return out
