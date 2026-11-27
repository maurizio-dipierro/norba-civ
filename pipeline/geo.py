"""Utility geometriche: OSM -> shapely, campionamento raster su esagoni."""
import json
import h3
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from shapely.geometry import LineString, Polygon, MultiPolygon
from shapely.ops import polygonize, unary_union, linemerge
from .config import RAW, BBOX

SAMPLE_RES = 11  # 343 punti di campionamento per esagono res 8


def load_osm(name):
    return json.loads((RAW / f"osm_{name}.json").read_text())["elements"]


def _line(geom):
    return LineString([(p["lon"], p["lat"]) for p in geom if p])


def osm_polygon(el):
    """Way chiusa o relation multipolygon -> (Multi)Polygon, oppure None."""
    if el["type"] == "way":
        g = el.get("geometry") or []
        if len(g) >= 4 and g[0] == g[-1]:
            p = Polygon([(q["lon"], q["lat"]) for q in g])
            return p if p.is_valid else p.buffer(0)
        return None
    if el["type"] == "relation":
        outers = [_line(m["geometry"]) for m in el.get("members", [])
                  if m.get("type") == "way" and m.get("role") in ("outer", "") and m.get("geometry")]
        inners = [_line(m["geometry"]) for m in el.get("members", [])
                  if m.get("type") == "way" and m.get("role") == "inner" and m.get("geometry")]
        if not outers:
            return None
        outer = unary_union(list(polygonize(linemerge(outers))))
        if inners:
            outer = outer.difference(unary_union(list(polygonize(linemerge(inners)))))
        return outer if not outer.is_empty else None
    return None


def osm_line(el):
    g = el.get("geometry")
    return _line(g) if g and len(g) >= 2 else None


def cell_points(cells):
    """Per ogni esagono, i centri dei figli a SAMPLE_RES. Ritorna (owner_idx, lon, lat)."""
    owners, lons, lats = [], [], []
    for i, c in enumerate(cells):
        for ch in h3.cell_to_children(c, SAMPLE_RES):
            la, lo = h3.cell_to_latlng(ch)
            owners.append(i); lons.append(lo); lats.append(la)
    return np.array(owners), np.array(lons), np.array(lats)


def sample_raster(paths, lons, lats, nodata=None, crs=None):
    """Campiona uno o più raster (mosaico) nei punti dati. Lettura a finestra sul BBOX.
    Con `crs` (es. 32633) i punti vengono proiettati e il raster è letto per intero."""
    out = np.full(lons.shape, np.nan)
    s, w, n, e = BBOX
    if crs is not None:
        from pyproj import Transformer
        lons, lats = Transformer.from_crs(4326, crs, always_xy=True).transform(lons, lats)
    for p in paths:
        with rasterio.open(p) as ds:
            if crs is not None:
                win = rasterio.windows.Window(0, 0, ds.width, ds.height)
            else:
                win = from_bounds(w, s, e, n, ds.transform).round_offsets().round_lengths()
            arr = ds.read(1, window=win, boundless=True, fill_value=0).astype(float)
            if ds.nodata is not None:
                arr[arr == ds.nodata] = np.nan
            t = ds.window_transform(win)
            cols = ((lons - t.c) / t.a).astype(int)
            rows = ((lats - t.f) / t.e).astype(int)
            ok = (rows >= 0) & (rows < arr.shape[0]) & (cols >= 0) & (cols < arr.shape[1])
            # solo i punti che cadono davvero nella tile
            b = ds.bounds
            ok &= (lons >= b.left) & (lons < b.right) & (lats > b.bottom) & (lats <= b.top)
            out[ok] = arr[rows[ok], cols[ok]]
    return out


def fraction_in(polys, owners, lons, lats, ncells):
    """Frazione di punti di ogni esagono che cade dentro l'unione dei poligoni."""
    import shapely
    inside = np.zeros(lons.shape, bool)
    for poly in polys:
        x0, y0, x1, y1 = poly.bounds
        m = (lons >= x0) & (lons <= x1) & (lats >= y0) & (lats <= y1) & ~inside
        if m.any():
            inside[m] = shapely.contains_xy(poly, lons[m], lats[m])
    tot = np.bincount(owners, minlength=ncells)
    hit = np.bincount(owners, weights=inside, minlength=ncells)
    return hit / np.maximum(tot, 1)


def line_cells(line, res, step=0.0003):
    """Esagoni attraversati da una linea (densificata a ~30 m)."""
    import shapely
    dense = shapely.segmentize(line, step)
    return {h3.latlng_to_cell(y, x, res) for x, y in dense.coords}


def line_path(line, res, step=0.0003):
    """Sequenza ordinata (senza ripetizioni consecutive) degli esagoni lungo una linea."""
    import shapely
    dense = shapely.segmentize(line, step)
    seq = []
    for x, y in dense.coords:
        c = h3.latlng_to_cell(y, x, res)
        if not seq or seq[-1] != c:
            seq.append(c)
    return seq
