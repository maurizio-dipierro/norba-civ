"""Rese stile Civ per esagono. Regole volutamente semplici e modificabili."""

BASE = {
    "grassland": {"food": 2, "prod": 0, "gold": 0},
    "plains":    {"food": 1, "prod": 1, "gold": 0},
    "coast":     {"food": 1, "prod": 0, "gold": 1},
    "ocean":     {"food": 1, "prod": 0, "gold": 0},
}
RESOURCE = {
    "olive":    {"food": 1, "gold": 1},
    "cherry":   {"food": 1, "gold": 1},
    "grapes":   {"food": 1, "gold": 1},
    "veg":      {"food": 2},
    "wheat":    {"food": 1},
    "cattle":   {"food": 1, "prod": 1},
    "stone":    {"prod": 1},
    "fish":     {"food": 1},
}


def compute(t, wonders_here, sites_here, is_city):
    y = {"food": 0, "prod": 0, "gold": 0, "culture": 0, "faith": 0}
    for k, v in BASE[t["terrain"]].items():
        y[k] += v
    if t.get("hills"):
        y["prod"] += 1
    if t.get("feature") == "woods":
        y["prod"] += 1
    if t.get("feature") == "lake":
        y["food"] += 1; y["gold"] += 1
    if t.get("fertile"):
        y["food"] += 1  # NDVI medio nel quartile più alto: terra più produttiva
    if t.get("lama"):
        y["food"] += 1  # suoli più fertili nel fondo delle lame
    for k, v in RESOURCE.get(t.get("resource"), {}).items():
        y[k] += v
    if t.get("road", 0) >= 3:
        y["gold"] += 1
    if t.get("rail"):
        y["prod"] += 1
    if t.get("urban"):
        y["prod"] += 1; y["gold"] += 1
    if t.get("port"):
        y["gold"] += 2
    for w in wonders_here:
        y["culture" if w["kind"] != "faith" else "faith"] += 3
        y["culture"] += 1
    for s in sites_here:
        y[s["kind"]] += 1
    # masserie: centri agricoli del territorio (max 2 contano), quelle storiche danno cultura
    for m in t.get("masserie", [])[:2]:
        y["food"] += 1; y["gold"] += 1
        if m.get("historic"):
            y["culture"] += 1
    if is_city:
        y["food"] = max(y["food"], 2); y["prod"] = max(y["prod"], 1); y["gold"] += 1
    return y
