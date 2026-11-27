"""Sentinel-2 L2A (Copernicus) -> compositi mensili NDVI e NDMI, con maschera nuvole SCL.

Fonte: catalogo STAC Element84 Earth Search (COG pubblici su AWS, nessun account).
I compositi stanno su una griglia unica EPSG:32633 a S2_RES metri allineata ai tile MGRS."""
import json
import os
import math
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import rasterio
import requests
from pyproj import Transformer
from rasterio.transform import from_origin
from rasterio.windows import from_bounds, Window

from .config import RAW, BBOX, S2_YEAR, S2_RES

STAC = "https://earth-search.aws.element84.com/v1/search"
UA = {"User-Agent": "norba-civ/0.1 (open-data map experiment)"}
OUT = RAW / "s2"
SCENES_PER_MONTH_TILE = 2
VALID_SCL = (4, 5, 6, 7)  # vegetazione, suolo nudo, acqua, non classificato
GDAL_ENV = dict(AWS_NO_SIGN_REQUEST="YES", GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR",
                CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif", GDAL_HTTP_MULTIRANGE="YES",
                GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES", VSI_CACHE="TRUE")


def target_grid():
    """Griglia 32633 che copre il BBOX, origine allineata a S2_RES (come i tile MGRS)."""
    s, w, n, e = BBOX
    tr = Transformer.from_crs(4326, 32633, always_xy=True)
    xs, ys = zip(*[tr.transform(lo, la) for lo, la in ((w, s), (w, n), (e, s), (e, n))])
    x0 = math.floor(min(xs) / S2_RES) * S2_RES
    y1 = math.ceil(max(ys) / S2_RES) * S2_RES
    width = math.ceil((max(xs) - x0) / S2_RES)
    height = math.ceil((y1 - min(ys)) / S2_RES)
    return from_origin(x0, y1, S2_RES, S2_RES), width, height


def search(per_tile=SCENES_PER_MONTH_TILE):
    s, w, n, e = BBOX
    feats, body = [], {
        "collections": ["sentinel-2-l2a"], "bbox": [w, s, e, n],
        "datetime": f"{S2_YEAR}-01-01T00:00:00Z/{S2_YEAR}-12-31T23:59:59Z",
        "query": {"eo:cloud_cover": {"lt": 40}}, "limit": 200,
    }
    url = STAC
    while url:
        r = requests.post(url, json=body, headers=UA, timeout=120)
        r.raise_for_status()
        d = r.json()
        feats += d["features"]
        nxt = [l for l in d.get("links", []) if l.get("rel") == "next"]
        url, body = (nxt[0]["href"], nxt[0].get("body", body)) if nxt else (None, None)
    # per mese e tile, le scene meno nuvolose
    groups = defaultdict(list)
    for f in feats:
        p = f["properties"]
        groups[(p["datetime"][5:7], p["grid:code"])].append(f)
    chosen = defaultdict(list)
    for (month, _), fs in groups.items():
        fs.sort(key=lambda f: f["properties"]["eo:cloud_cover"])
        chosen[month] += fs[:per_tile]
    return chosen


def read_band(href, transform, width, height, scale=True):
    """Legge la porzione del COG che cade nella griglia, ricampionata a S2_RES (usa le overview)."""
    out = np.full((height, width), np.nan if scale else 0, dtype="float32" if scale else "uint8")
    with rasterio.open(href) as src:
        gx0, gy1 = transform.c, transform.f
        gx1, gy0 = gx0 + width * S2_RES, gy1 - height * S2_RES
        b = src.bounds
        ix0, ix1 = max(gx0, b.left), min(gx1, b.right)
        iy0, iy1 = max(gy0, b.bottom), min(gy1, b.top)
        if ix0 >= ix1 or iy0 >= iy1:
            return out
        win = from_bounds(ix0, iy0, ix1, iy1, src.transform).round_offsets().round_lengths()
        c0 = int(round((ix0 - gx0) / S2_RES)); r0 = int(round((gy1 - iy1) / S2_RES))
        w = int(round((ix1 - ix0) / S2_RES)); h = int(round((iy1 - iy0) / S2_RES))
        arr = src.read(1, window=win, out_shape=(h, w),
                       resampling=rasterio.enums.Resampling.average if scale else rasterio.enums.Resampling.nearest)
        if scale:
            arr = arr.astype("float32")
            arr[arr == 0] = np.nan  # nodata
            # riflettanza: su Earth Search l'offset BOA (-1000 DN) è già stato rimosso
            # ("earthsearch:boa_offset_applied": true), quindi basta la scala
            arr = arr * 1e-4
        out[r0:r0 + h, c0:c0 + w] = arr
    return out


def scene_indices(feat, transform, width, height):
    a = feat["assets"]
    with rasterio.Env(**GDAL_ENV):
        red = read_band(a["red"]["href"], transform, width, height)
        nir = read_band(a["nir"]["href"], transform, width, height)
        sw = read_band(a["swir16"]["href"], transform, width, height)
        scl = read_band(a["scl"]["href"], transform, width, height, scale=False)
    ok = np.isin(scl, VALID_SCL) & np.isfinite(red) & np.isfinite(nir)
    with np.errstate(invalid="ignore", divide="ignore"):
        ndvi = np.where(ok, (nir - red) / (nir + red), np.nan)
        ndmi = np.where(ok & np.isfinite(sw), (nir - sw) / (nir + sw), np.nan)
    return np.clip(ndvi, -1, 1).astype("float32"), np.clip(ndmi, -1, 1).astype("float32")


def write(path, arr, transform):
    data = np.where(np.isfinite(arr), np.round(arr * 10000), -32768).astype("int16")
    with rasterio.open(path, "w", driver="GTiff", width=arr.shape[1], height=arr.shape[0], count=1,
                       dtype="int16", crs="EPSG:32633", transform=transform, nodata=-32768,
                       compress="lzw", tiled=True) as dst:
        dst.write(data, 1)


def fetch_sentinel2(workers=6):
    OUT.mkdir(parents=True, exist_ok=True)
    transform, width, height = target_grid()
    todo = [f"{m:02d}" for m in range(1, 13)
            if not (OUT / f"ndvi_{S2_YEAR}_{m:02d}.tif").exists()]
    if not todo:
        return
    print(f"  ↓ sentinel-2 {S2_YEAR}: griglia {width}×{height} a {S2_RES} m, mesi {', '.join(todo)}")
    pools = {n: None for n in (SCENES_PER_MONTH_TILE, 4, 8)}
    log_path = OUT / "scenes.json"
    log = json.loads(log_path.read_text()) if log_path.exists() else {}
    for month in todo:
        # aumento le scene finché il mese non è coperto (mesi nuvolosi, es. maggio)
        for n in pools:
            if pools[n] is None:
                pools[n] = search(n)
            feats = pools[n].get(month, [])
            with ThreadPoolExecutor(workers) as ex:
                res = list(ex.map(lambda f: scene_indices(f, transform, width, height), feats))
            if not res:
                break
            import warnings
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", RuntimeWarning)
                ndvi = np.nanmedian(np.stack([r[0] for r in res]), axis=0)
                ndmi = np.nanmedian(np.stack([r[1] for r in res]), axis=0)
            if np.isfinite(ndvi).mean() >= 0.95:
                break
        if not res:
            print(f"    {month}: nessuna scena"); continue
        write(OUT / f"ndvi_{S2_YEAR}_{month}.tif", ndvi, transform)
        write(OUT / f"ndmi_{S2_YEAR}_{month}.tif", ndmi, transform)
        valid = float(np.isfinite(ndvi).mean())
        log[month] = {"scenes": [{"id": f["id"], "cloud": f["properties"]["eo:cloud_cover"]} for f in feats],
                      "validFraction": round(valid, 3)}
        log_path.write_text(json.dumps(log, indent=1))
        print(f"    {month}: {len(feats)} scene, pixel validi {valid:.0%}")


if __name__ == "__main__":
    fetch_sentinel2()
