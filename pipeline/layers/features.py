"""OSM lineari e puntuali: strade, ferrovia, lame, porti turistici."""
import h3
from ..config import H3_RES
from ..geo import osm_line, osm_polygon, line_path

ROAD_RANK = {"motorway": 4, "trunk": 4, "primary": 3, "secondary": 2, "tertiary": 1}


def linear(features, cellset):
    road, rail, lama, marina = {}, set(), {}, set()
    edges = {}  # (h1, h2, kind) -> rank: collegamenti tra esagoni adiacenti lungo il tracciato reale

    def path(line, kind, rank=1):
        seq = [c for c in line_path(line, H3_RES)]
        for a, b in zip(seq, seq[1:]):
            if a in cellset and b in cellset and h3.are_neighbor_cells(a, b):
                k = (min(a, b), max(a, b), kind)
                edges[k] = max(edges.get(k, 0), rank)
        return set(seq) & cellset
    for el in features:
        t = el.get("tags", {})
        if el["type"] == "node":
            if t.get("leisure") == "marina" or "harbour" in t:
                marina.add(h3.latlng_to_cell(el["lat"], el["lon"], H3_RES))
            continue
        if t.get("leisure") == "marina" or "harbour" in t:
            p = osm_polygon(el) or osm_line(el)
            if p is not None:
                c = p.centroid
                marina.add(h3.latlng_to_cell(c.y, c.x, H3_RES))
            continue
        line = osm_line(el)
        if line is None:
            continue
        hw, ww = t.get("highway"), t.get("waterway")
        if hw in ROAD_RANK:
            for c in path(line, "road", ROAD_RANK[hw]):
                road[c] = max(road.get(c, 0), ROAD_RANK[hw])
        elif t.get("railway") == "rail":
            rail |= path(line, "rail")
        elif ww in ("stream", "river", "canal") or (ww and "lama" in t.get("name", "").lower()):
            name = t.get("name", "")
            for c in path(line, "lama"):
                if name or c not in lama:
                    lama[c] = name or lama.get(c, "")
    return road, rail, lama, marina, edges


ROAD_LINE_RANK = {**ROAD_RANK, "unclassified": 0}


def road_lines(cellset, tol=0.00015):
    """Strade come polilinee semplificate (tracciato reale), solo quelle che toccano la mappa."""
    from ..geo import load_osm
    out = []
    for el in load_osm("roads"):
        t = el.get("tags", {})
        line = osm_line(el)
        if line is None or t.get("highway") not in ROAD_LINE_RANK:
            continue
        coords = list(line.coords)
        if not any(h3.latlng_to_cell(y, x, H3_RES) in cellset for x, y in coords[::3] + coords[-1:]):
            continue
        simp = line.simplify(tol)
        out.append({"r": ROAD_LINE_RANK[t["highway"]], "n": t.get("name") or t.get("ref") or "",
                    "c": [[round(y, 5), round(x, 5)] for x, y in simp.coords]})
    return out
