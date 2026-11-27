import type { Tile, MapData } from "./types";

export type Lens = "terrain" | "yields" | "crops" | "vegetation" | "comuni" | "elevation" | "landcover";
export const LENSES: { id: Lens; label: string }[] = [
  { id: "terrain", label: "Terreno" }, { id: "yields", label: "Rese" }, { id: "crops", label: "Colture" },
  { id: "vegetation", label: "Vegetazione" }, { id: "comuni", label: "Comuni" },
  { id: "elevation", label: "Altimetria" }, { id: "landcover", label: "Uso del suolo" },
];

export const TERRAIN_COLOR: Record<string, string> = {
  grassland: "#6f9a3c", plains: "#b3a457", coast: "#3f8fb5", ocean: "#1f4f78",
};
export const CROP_COLOR: Record<string, string> = {
  olive: "#6b8e23", fruit: "#c0392b", grapes: "#7b3fa0", veg: "#e67e22", cereals: "#e9c46a", pasture: "#9fd18b",
};
export const TERRAIN_LABEL: Record<string, string> = {
  grassland: "Prateria", plains: "Pianura", coast: "Costa", ocean: "Mare",
};
const WC_COLOR: Record<string, string> = {
  tree: "#2e7d32", shrub: "#8d9a3a", grass: "#c5d86d", crop: "#e8c547", built: "#c0392b",
  bare: "#bbb", water: "#2a7ab8", wetland: "#3fa9a0",
};
export const WC_LABEL: Record<string, string> = {
  tree: "Alberi (uliveti/boschi)", shrub: "Arbusti/macchia", grass: "Prati/pascoli", crop: "Seminativi",
  built: "Costruito", bare: "Suolo nudo", water: "Acqua", wetland: "Zone umide",
};

function ramp(t: number) { // altimetria: verde -> ocra -> marrone -> bianco
  const stops = [[0, [60, 130, 70]], [0.35, [180, 170, 90]], [0.7, [150, 100, 60]], [1, [235, 230, 220]]] as const;
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
    const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], f = (t - t0) / (t1 - t0);
    return `rgb(${c0.map((v, k) => Math.round(v + (c1[k] - v) * f)).join(",")})`;
  }
  return "#fff";
}

export const MONTHS = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];
export const PHENO_LABEL: Record<string, string> = {
  tree: "Chioma arborea", olive: "Firma olivo", fruit: "Firma ciliegio/frutta", irrigated: "Verde estivo (irriguo)",
  flat: "Piatto tutto l'anno (tendoni)", cereal: "Ciclo dei cereali", pasture: "Prato/pascolo",
};

/** NDVI: suolo nudo (marrone) -> vegetazione rada (ocra) -> verde pieno. */
export function ndviColor(v: number) {
  const stops = [[0.05, [120, 85, 50]], [0.25, [196, 170, 92]], [0.45, [140, 180, 70]], [0.65, [55, 140, 50]], [0.85, [15, 80, 30]]] as const;
  if (v <= stops[0][0]) return `rgb(${stops[0][1].join(",")})`;
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) {
    const [t0, c0] = stops[i - 1], [t1, c1] = stops[i], f = (v - t0) / (t1 - t0);
    return `rgb(${c0.map((x, k) => Math.round(x + (c1[k] - x) * f)).join(",")})`;
  }
  return `rgb(${stops[stops.length - 1][1].join(",")})`;
}

/** month: 0-11, -1 = media annua, oppure un elenco di mesi da mediare (la stagione della partita) */
export function fillFor(lens: Lens, t: Tile, data: MapData, month: number | number[] = -1): string {
  const water = t.terrain === "coast" || t.terrain === "ocean";
  if (lens === "terrain" || lens === "yields") return TERRAIN_COLOR[t.terrain];
  if (water) return lens === "elevation" ? "#1f4f78" : "#20374d";
  if (lens === "crops") return t.mainCrop ? CROP_COLOR[t.mainCrop] : t.urban ? "#7a6f68" : "#3d4a3a";
  if (lens === "vegetation") {
    if (!t.ndvi) return t.urban ? "#7a6f68" : "#3d4a3a";
    if (Array.isArray(month)) return ndviColor(month.reduce((a, m) => a + t.ndvi![m], 0) / month.length);
    return ndviColor(month < 0 ? t.ndviMean! : t.ndvi[month]);
  }
  if (lens === "comuni") return data.cities.find(c => c.istat === t.comune)?.color ?? "#555";
  if (lens === "elevation") return ramp(t.elev / 440);
  const [k] = Object.entries(t.wc).filter(([k]) => k in WC_COLOR).sort((a, b) => b[1] - a[1])[0] ?? ["crop"];
  return WC_COLOR[k];
}
export const legendFor = (lens: Lens, data?: MapData): [string, string][] =>
  lens === "crops" ? Object.entries(CROP_COLOR).map(([k, c]) => [c, data?.cropLabels[k] ?? k] as [string, string])
    .concat([["#7a6f68", "Urbano"], ["#3d4a3a", "Bosco / incolto"]])
  : lens === "landcover" ? Object.entries(WC_COLOR).filter(([k]) => k !== "bare" && k !== "wetland").map(([k, c]) => [c, WC_LABEL[k]])
  : lens === "vegetation" ? [[ndviColor(0.1), "NDVI 0,1 suolo nudo"], [ndviColor(0.3), "0,3 vegetazione rada/secca"],
      [ndviColor(0.5), "0,5 coltura verde"], [ndviColor(0.7), "0,7 vegetazione densa"]]
  : lens === "elevation" ? [[ramp(0), "0 m"], [ramp(0.35), "150 m"], [ramp(0.7), "300 m"], [ramp(1), "440 m"]]
  : lens === "terrain" || lens === "yields" ? Object.entries(TERRAIN_COLOR).map(([k, c]) => [c, TERRAIN_LABEL[k]])
  : [];
