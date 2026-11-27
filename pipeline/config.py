"""Configurazione: comuni, area e griglia."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "web" / "public" / "tiles.json"

H3_RES = 8          # ~0,74 km² per esagono
SEA_RINGS = 2       # anelli di mare attorno alla costa

# Conversano + comuni confinanti. Codici ISTAT (6 cifre) e colore "civiltà".
COMUNI = {
    "072019": {"name": "Conversano",        "color": "#c0392b"},
    "072017": {"name": "Castellana Grotte", "color": "#8e44ad"},
    "072028": {"name": "Mola di Bari",      "color": "#2980b9"},
    "072030": {"name": "Monopoli",          "color": "#16a085"},
    "072035": {"name": "Polignano a Mare",  "color": "#f39c12"},
    "072036": {"name": "Putignano",         "color": "#d35400"},
    "072037": {"name": "Rutigliano",        "color": "#27ae60"},
    "072047": {"name": "Turi",              "color": "#7f8c8d"},
}

# bbox (sud, ovest, nord, est) che contiene tutti gli 8 comuni, con margine
BBOX = (40.75, 16.85, 41.15, 17.55)

S2_YEAR = 2025      # anno dei compositi NDVI Sentinel-2
S2_RES = 20         # risoluzione (m) della griglia dei compositi, EPSG:32633
