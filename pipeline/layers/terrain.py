"""DEM Copernicus -> quota media, rilievo, classe di terreno."""
import numpy as np
from ..config import RAW
from ..geo import sample_raster


def elevation(owners, lons, lats, n):
    z = sample_raster(sorted(RAW.glob("dem_N*.tif")), lons, lats)
    z = np.where(np.isnan(z), 0, z)
    out = []
    for i in range(n):
        v = z[owners == i]
        out.append({"elev": float(np.mean(v)), "zmin": float(v.min()), "zmax": float(v.max()),
                    "zstd": float(np.std(v))})
    return out


def classify(t):
    """Terreno base stile Civ (dopo che landcover ha detto se è acqua)."""
    if t["water"]:
        return
    t["terrain"] = "grassland" if t["elev"] < 120 else "plains"
    # Colline: gradino murgiano (>300 m) o versanti ripidi / lame profonde
    t["hills"] = bool(t["elev"] > 330 or t["zstd"] > 14)
