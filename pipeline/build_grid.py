"""Confini comunali -> esagoni H3 di terra + fascia di mare."""
import h3
from shapely.geometry import mapping
from .config import COMUNI, H3_RES, SEA_RINGS
from .geo import load_osm, osm_polygon


def build_grid():
    comuni_poly = {}
    for el in load_osm("comuni"):
        code = el["tags"].get("ref:ISTAT")
        if code in COMUNI:
            comuni_poly[code] = osm_polygon(el)
    missing = set(COMUNI) - set(comuni_poly)
    assert not missing, f"confini mancanti: {missing}"

    land = {}
    for code, poly in comuni_poly.items():
        for c in h3.geo_to_cells(mapping(poly), H3_RES):
            land[c] = code

    candidates = set()
    for c in land:
        candidates |= set(h3.grid_disk(c, SEA_RINGS))
    candidates -= set(land)
    return comuni_poly, land, sorted(candidates)
