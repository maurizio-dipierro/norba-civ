"""Scarica le fonti in data/raw (con cache: non riscarica ciò che esiste)."""
import json
import time
import requests
from .config import RAW, BBOX, COMUNI

OVERPASS = "https://overpass-api.de/api/interpreter"
UA = {"User-Agent": "norba-civ/0.1 (open-data map experiment)"}


def _get(url, dest, **kw):
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    print(f"  ↓ {dest.name}")
    r = requests.get(url, headers=UA, timeout=600, **kw)
    r.raise_for_status()
    dest.write_bytes(r.content)
    return dest


def _overpass(name, query):
    dest = RAW / f"osm_{name}.json"
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    print(f"  ↓ overpass {name}")
    for attempt in range(4):
        r = requests.post(OVERPASS, data={"data": query}, headers=UA, timeout=600)
        if r.status_code == 200:
            dest.write_bytes(r.content)
            return dest
        print(f"    overpass {r.status_code}, riprovo…")
        time.sleep(20 * (attempt + 1))
    r.raise_for_status()


def fetch_all():
    RAW.mkdir(parents=True, exist_ok=True)
    s, w, n, e = BBOX
    bb = f"{s},{w},{n},{e}"
    codes = "|".join(COMUNI)

    # Confini comunali
    _overpass("comuni", f"""[out:json][timeout:300];
      relation["boundary"="administrative"]["admin_level"="8"]["ref:ISTAT"~"^({codes})$"]({bb});
      out geom;""")

    # Strade, ferrovie, acqua, porti, cave, colture, luoghi
    _overpass("features", f"""[out:json][timeout:300];
      (
        way["highway"~"^(motorway|trunk|primary|secondary|tertiary)$"]({bb});
        way["railway"="rail"]({bb});
        way["waterway"]({bb});
        way["natural"="water"]({bb});
        relation["natural"="water"]({bb});
        way["landuse"~"^(quarry|orchard|vineyard|forest|farmland)$"]({bb});
        relation["landuse"~"^(quarry|orchard|vineyard|forest)$"]({bb});
        way["natural"="wood"]({bb});
        nwr["harbour"]({bb});
        nwr["leisure"="marina"]({bb});
        way["natural"="coastline"]({bb});
      );
      out geom;""")

    _overpass("places", f"""[out:json][timeout:120];
      node["place"~"^(town|city|village)$"]({bb});
      out;""")

    # Copernicus DEM GLO-30 (bucket pubblico AWS)
    for lat in ("40", "41"):
        for lon in ("016", "017"):
            name = f"Copernicus_DSM_COG_10_N{lat}_00_E{lon}_00_DEM"
            _get(f"https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif",
                 RAW / f"dem_N{lat}E{lon}.tif")

    # ESA WorldCover 2021 (tile 3x3°: N39E015 copre 39-42N, 15-18E)
    _get("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
         "ESA_WorldCover_10m_2021_v200_N39E015_Map.tif",
         RAW / "worldcover_N39E015.tif")

    # Popolazione da Wikidata (dato ISTAT, P1082) via codice ISTAT (P635)
    dest = RAW / "population.json"
    if not dest.exists():
        print("  ↓ wikidata popolazione")
        vals = " ".join(f'"{c}"' for c in COMUNI)
        q = f"""SELECT ?istat ?pop ?date WHERE {{
          VALUES ?istat {{ {vals} }}
          ?c wdt:P635 ?istat; p:P1082 ?st. ?st ps:P1082 ?pop.
          OPTIONAL {{ ?st pq:P585 ?date }} }}"""
        r = requests.get("https://query.wikidata.org/sparql",
                         params={"query": q, "format": "json"}, headers=UA, timeout=120)
        r.raise_for_status()
        best = {}
        for b in r.json()["results"]["bindings"]:
            c, pop, d = b["istat"]["value"], int(float(b["pop"]["value"])), b.get("date", {}).get("value", "")
            if c not in best or d > best[c][1]:
                best[c] = (pop, d)
        dest.write_text(json.dumps({c: {"pop": p, "date": d[:10]} for c, (p, d) in best.items()}, indent=1))

    fetch_wikidata_places()
    fetch_istat_crops()

    # Masserie: nomi "Masseria …", place/historic=farm (con centro per le aree)
    _overpass("masserie", f"""[out:json][timeout:300];
      (
        nwr["name"~"^(Masseria|Mass\\.|Jazzo|Iazzo)",i]({bb});
        nwr["place"="farm"]({bb});
        nwr["historic"="farm"]({bb});
        nwr["building"="farm"]["name"]({bb});
      );
      out center tags;""")

    fetch_pptr()

    from .sentinel2 import fetch_sentinel2
    fetch_sentinel2()

    # Strade come polilinee (per disegnarle con il tracciato reale)
    _overpass("roads", f"""[out:json][timeout:300];
      way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified)$"]({bb});
      out geom;""")



PPTR_ZIP = ("https://pugliacon.regione.puglia.it/documents/96721/1422101/"
            "PPTR_Sistema_Tutele_DGR_1155_26_04112026_review.zip/c5d414c7-0d17-5800-e2e6-80513df196f5")
PPTR_LAYERS = ["UCP - stratificazione insediativa - siti storico culturali"]


def fetch_pptr():
    """PPTR Regione Puglia, Sistema delle tutele (shapefile, ~170 MB): estraggo solo i layer usati."""
    import zipfile
    d = RAW / "pptr"
    d.mkdir(exist_ok=True)
    z = _get(PPTR_ZIP, d / "pptr_tutele.zip")
    with zipfile.ZipFile(z) as zf:
        for name in zf.namelist():
            base = name.rsplit("/", 1)[-1]
            if name.startswith("__MACOSX") or base.rsplit(".", 1)[0] not in PPTR_LAYERS:
                continue
            if not (d / base).exists():
                (d / base).write_bytes(zf.read(name))


def fetch_istat_crops():
    """ISTAT, 7° Censimento generale dell'agricoltura 2020: SAU per tipo di coltivazione, per comune."""
    dest = RAW / "istat_crops_2020.csv"
    if dest.exists():
        return dest
    print("  ↓ istat censimento agricoltura 2020")
    key = "A." + "+".join(COMUNI) + ".."
    r = requests.get(f"https://esploradati.istat.it/SDMXWS/rest/data/IT1,DF_DCAT_CENSAGRIC2020_CROPS_ALL,1.0/{key}",
                     headers={**UA, "Accept": "application/vnd.sdmx.data+csv;version=1.0.0"}, timeout=300)
    r.raise_for_status()
    dest.write_bytes(r.content)
    return dest


def fetch_wikidata_places():
    """Luoghi notevoli (con coordinate) situati negli 8 comuni, con n. di sitelink."""
    dest = RAW / "wikidata_places.json"
    if dest.exists():
        return dest
    print("  ↓ wikidata luoghi")
    vals = " ".join(f'"{c}"' for c in COMUNI)
    q = f"""SELECT ?item ?itemLabel ?istat ?coord ?links ?typeLabel WHERE {{
      VALUES ?istat {{ {vals} }}
      ?com wdt:P635 ?istat. ?item wdt:P131 ?com; wdt:P625 ?coord; wikibase:sitelinks ?links.
      OPTIONAL {{ ?item wdt:P31 ?type }}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "it,en". }} }}"""
    r = requests.get("https://query.wikidata.org/sparql",
                     params={"query": q, "format": "json"}, headers=UA, timeout=120)
    r.raise_for_status()
    items = {}
    for b in r.json()["results"]["bindings"]:
        qid = b["item"]["value"].rsplit("/", 1)[1]
        lon, lat = map(float, b["coord"]["value"][6:-1].split())
        it = items.setdefault(qid, {"qid": qid, "name": b["itemLabel"]["value"], "istat": b["istat"]["value"],
                                    "lat": lat, "lon": lon, "links": int(b["links"]["value"]), "types": []})
        t = b.get("typeLabel", {}).get("value")
        if t and t not in it["types"]:
            it["types"].append(t)
    dest.write_text(json.dumps(list(items.values()), ensure_ascii=False, indent=1))
    return dest


if __name__ == "__main__":
    fetch_all()
