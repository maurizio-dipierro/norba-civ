export type Yields = { food: number; prod: number; gold: number; culture: number; faith: number };
export interface Tile {
  h: string; comune?: string; terrain: "grassland" | "plains" | "coast" | "ocean";
  hills?: boolean; feature?: "woods" | "lake"; urban?: boolean; resource?: string;
  road?: number; rail?: boolean; lama?: string | true; port?: boolean; station?: string;
  city?: string; district?: string; yields: Yields;
  crops?: Record<string, number>; mainCrop?: string; masserie?: Masseria[];
  ndvi?: number[]; ndviMean?: number; ndviSummer?: number; ndmiSummer?: number;
  pheno?: Record<string, number>; fertile?: boolean;
  lat: number; lon: number; elev: number; zmin: number; zmax: number;
  wc: Record<string, number>; lu: Record<string, number>; poly: [number, number][];
}
export interface Masseria {
  name: string; source: "PPTR" | "OSM" | "Wikidata"; historic?: boolean; period?: string;
  protected?: boolean; qid?: string; osm?: string; tourism?: string;
}
export interface City {
  istat: string; name: string; color: string; cell: string; lat: number; lon: number;
  residents: number; residentsDate: string; civPop: number; tiles: number; areaKm2: number; totals: Yields;
  istatCrops: Record<string, number>; masserie: number;
}
export interface Place {
  name: string; qid: string | null; cell: string; lat: number; lon: number; links: number | null;
  types: string[]; kind?: "natural" | "faith" | "culture"; note?: string;
}
export interface District { kind: string; label: string; cell: string; city: string }
export interface MapData {
  meta: { h3res: number; generated: string; sources: string[]; ndviYear?: number };
  cities: City[]; wonders: Place[]; sites: Place[]; hamlets: Place[]; districts: District[]; tiles: Tile[];
  edges: [string, string, "road" | "rail" | "lama", number][];
  roads: { r: number; n: string; c: [number, number][] }[];
  cropLabels: Record<string, string>;
}
