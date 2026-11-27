// Contesa tra comuni — prototipo ridotto: espansione e masserie.
// Regole pure (nessun DOM): stato, rese stagionali, azioni, intelligenza dei comuni avversari.
import { gridDisk, gridDistance } from "h3-js";
import type { MapData, Tile, Yields } from "./types";

export const MAX_TURNS = 40;
export const START_YEAR = 2026;
export const SEASONS = ["Inverno", "Primavera", "Estate", "Autunno"] as const;
export const SEASON_MONTHS = [[11, 0, 1], [2, 3, 4], [5, 6, 7], [8, 9, 10]];

/** Pesi con cui ogni comune valuta un esagono (carattere ricavato dai suoi dati). */
interface Personality { food: number; prod: number; gold: number; culture: number; masseria: number; label: string }
const PERSONALITY: Record<string, Personality> = {
  "072019": { food: 1, prod: 1, gold: 1, culture: 2, masseria: 5, label: "colto: meraviglie e masserie" },
  "072030": { food: 1, prod: 1, gold: 2, culture: 1, masseria: 4, label: "mercante: Oro e costa" },
  "072036": { food: 1, prod: 1.5, gold: 1, culture: 2, masseria: 3, label: "festaiolo: Cultura" },
  "072037": { food: 2, prod: 1, gold: 1.2, culture: 0.5, masseria: 3, label: "viticoltore: campi fertili" },
  "072047": { food: 2, prod: 1, gold: 1, culture: 0.5, masseria: 4, label: "contadino: ciliegeti" },
  "072017": { food: 1, prod: 1.5, gold: 1.5, culture: 1, masseria: 3, label: "turistico: grotte" },
  "072035": { food: 1.2, prod: 0.8, gold: 2, culture: 1, masseria: 3, label: "marinaro: mare e turismo" },
  "072028": { food: 1.5, prod: 1, gold: 1.5, culture: 0.5, masseria: 3, label: "pescatore: costa" },
};

export const personalityLabel = (istat: string) => PERSONALITY[istat]?.label ?? "";

export interface CityState {
  istat: string; name: string; color: string; cell: string;
  pop: number; food: number; prod: number; gold: number; infl: number;
  human: boolean; personality: Personality; worked: string[]; last: Yields;
}
export interface Game {
  turn: number; owner: Map<string, string>; restored: Set<string>; taken: Map<string, number>;
  cities: CityState[]; log: { turn: number; text: string; istat?: string }[]; over: boolean; human: string;
  /** prestigio di ogni comune a ogni turno (per il grafico della classifica) */
  history: Record<string, number[]>;
}

export const seasonOf = (turn: number) => turn % 4;
export const yearOf = (turn: number) => START_YEAR + Math.floor(turn / 4);
export const turnLabel = (turn: number) => `${SEASONS[seasonOf(turn)]} ${yearOf(turn)}`;

const isLand = (t: Tile) => t.terrain !== "coast" && t.terrain !== "ocean";

/** Rese di un esagono in una stagione: il Cibo segue l'NDVI di quei mesi rispetto alla media annua. */
export function seasonalYield(t: Tile, season: number, restored: boolean): Yields {
  const y = { ...t.yields };
  if (t.ndvi && t.ndviMean && t.crops) {
    const m = SEASON_MONTHS[season].reduce((a, k) => a + t.ndvi![k], 0) / 3;
    const f = Math.max(0.5, Math.min(1.5, m / t.ndviMean));
    y.food = Math.round(y.food * f);
  }
  if (restored) { y.food += 1; y.gold += 1; }
  return y;
}

const value = (y: Yields, p?: Personality) =>
  y.food * (p?.food ?? 1.2) + y.prod * (p?.prod ?? 1) + y.gold * (p?.gold ?? 1) + (y.culture + y.faith) * (p?.culture ?? 1);

export function newGame(data: MapData, human: string): Game {
  const tiles = new Map(data.tiles.map(t => [t.h, t]));
  const owner = new Map<string, string>();
  const cities: CityState[] = data.cities.map(c => {
    // territorio iniziale: entro 2 anelli dalla città, solo terra del proprio comune
    for (const h of gridDisk(c.cell, 2)) {
      const t = tiles.get(h);
      if (t && isLand(t) && t.comune === c.istat && !owner.has(h)) owner.set(h, c.istat);
    }
    return { istat: c.istat, name: c.name, color: c.color, cell: c.cell, pop: c.civPop, food: 0, prod: 0,
             gold: 10, infl: 5, human: c.istat === human, personality: PERSONALITY[c.istat], worked: [],
             last: { food: 0, prod: 0, gold: 0, culture: 0, faith: 0 } };
  });
  const g: Game = { turn: 0, owner, restored: new Set(), taken: new Map(), cities, log: [], over: false, human, history: {} };
  for (const c of cities) assignWork(g, data, c);
  recordHistory(g, data);
  g.log.push({ turn: 0, text: "La contesa ha inizio. Ogni comune parte dal suo centro: il resto del territorio è libero." });
  return g;
}

const tileMap = new WeakMap<MapData, Map<string, Tile>>();
function T(data: MapData) {
  let m = tileMap.get(data);
  if (!m) { m = new Map(data.tiles.map(t => [t.h, t])); tileMap.set(data, m); }
  return m;
}

/** I cittadini lavorano gli esagoni migliori del comune (oltre al centro città). */
function assignWork(g: Game, data: MapData, c: CityState) {
  const tiles = T(data), s = seasonOf(g.turn);
  const mine = [...g.owner].filter(([h, o]) => o === c.istat && h !== c.cell).map(([h]) => h);
  mine.sort((a, b) => value(seasonalYield(tiles.get(b)!, s, g.restored.has(b)), c.personality)
                    - value(seasonalYield(tiles.get(a)!, s, g.restored.has(a)), c.personality));
  c.worked = mine.slice(0, c.pop);
}

export const growthNeed = (pop: number) => 15 + 8 * pop;

function cityYield(g: Game, data: MapData, c: CityState): Yields {
  const tiles = T(data), s = seasonOf(g.turn);
  const y: Yields = { food: 2, prod: 1, gold: 2, culture: 1, faith: 1 }; // centro città
  for (const h of [c.cell, ...c.worked]) {
    const ty = seasonalYield(tiles.get(h)!, s, g.restored.has(h));
    for (const k of Object.keys(y) as (keyof Yields)[]) y[k] += ty[k];
  }
  return y;
}

export function previewYield(g: Game, data: MapData, c: CityState) { return cityYield(g, data, c); }

// ---------------------------------------------------------------- azioni

export type Action =
  | { kind: "claim"; h: string; cost: number; with: "infl" | "gold"; flip: boolean }
  | { kind: "restore"; h: string; cost: number };

const distToCity = (c: CityState, h: string) => gridDistance(c.cell, h);

/** Valore "di gioco" dell'esagono, usato anche per il costo. */
function tileWorth(t: Tile, restored: boolean) {
  return value(t.yields) + (t.masserie?.length ? 2 : 0) + (restored ? 2 : 0);
}

/** Tenuta di un esagono già posseduto contro chi prova a strapparlo. */
export function hold(g: Game, data: MapData, h: string): number {
  const o = g.owner.get(h)!; const c = g.cities.find(x => x.istat === o)!; const t = T(data).get(h)!;
  const fresh = g.turn - (g.taken.get(h) ?? -99) < 4 ? 8 : 0; // appena preso: il nuovo padrone lo difende
  return 4 + (g.restored.has(h) ? 25 : 0) + (t.comune === o ? 3 : 0) + Math.max(0, 4 - distToCity(c, h)) * 2 + fresh;
}

/** Cosa può fare la città `c` sull'esagono `h` (null se nulla). */
export function claimOptions(g: Game, data: MapData, c: CityState, h: string): Action[] {
  const t = T(data).get(h);
  if (!t || !isLand(t) || g.over) return [];
  const out: Action[] = [];
  const o = g.owner.get(h);
  if (o === c.istat) {
    if (t.masserie?.length && !g.restored.has(h)) {
      const done = [...g.restored].filter(x => g.owner.get(x) === c.istat).length;
      out.push({ kind: "restore", h, cost: 8 + 3 * done });
    }
    return out;
  }
  // deve confinare con il proprio territorio
  const adj = gridDisk(h, 1).some(n => n !== h && g.owner.get(n) === c.istat);
  if (!adj) return out;
  const d = distToCity(c, h);
  let base = 3 + 1.2 * d + 0.6 * tileWorth(t, g.restored.has(h));
  if (t.comune === c.istat) base *= 0.6; // pretesa storica: è terra del tuo comune reale
  if (o) {
    const rival = g.cities.find(x => x.istat === o)!;
    if (h === rival.cell || distToCity(rival, h) <= 1) return out; // il cuore di una città non si tocca
    base = base * 1.3 + hold(g, data, h);
  }
  const cost = Math.round(base);
  out.push({ kind: "claim", h, cost, with: "infl", flip: !!o });
  out.push({ kind: "claim", h, cost: Math.round(cost * 2.5), with: "gold", flip: !!o });
  return out;
}

export function canAfford(c: CityState, a: Action) {
  return a.kind === "restore" ? c.prod >= a.cost : a.with === "infl" ? c.infl >= a.cost : c.gold >= a.cost;
}

export function apply(g: Game, data: MapData, c: CityState, a: Action): string | null {
  if (!canAfford(c, a)) return null;
  const t = T(data).get(a.h)!;
  const mName = t.masserie?.[0]?.name;
  if (a.kind === "restore") {
    c.prod -= a.cost; g.restored.add(a.h);
    const msg = `${c.name} restaura e fortifica ${mName ?? "una masseria"}.`;
    g.log.push({ turn: g.turn, text: msg, istat: c.istat });
    return msg;
  }
  if (a.with === "infl") c.infl -= a.cost; else c.gold -= a.cost;
  const prev = g.owner.get(a.h);
  g.owner.set(a.h, c.istat);
  g.restored.delete(a.h);
  g.taken.set(a.h, g.turn);
  const what = mName ? mName : t.city ? `l'esagono di ${t.city}` : "un esagono";
  const msg = prev
    ? `${c.name} strappa ${what} a ${g.cities.find(x => x.istat === prev)!.name}.`
    : `${c.name} ${a.with === "gold" ? "compra" : "si espande su"} ${what}.`;
  if (mName || prev || c.human) g.log.push({ turn: g.turn, text: msg, istat: c.istat });
  assignWork(g, data, c);
  if (prev) assignWork(g, data, g.cities.find(x => x.istat === prev)!);
  return msg;
}

// ---------------------------------------------------------------- IA

function frontier(g: Game, c: CityState): string[] {
  const out = new Set<string>();
  for (const [h, o] of g.owner) if (o === c.istat)
    for (const n of gridDisk(h, 1)) if (g.owner.get(n) !== c.istat) out.add(n);
  return [...out];
}

function aiTurn(g: Game, data: MapData, c: CityState) {
  const tiles = T(data), p = c.personality;
  for (let k = 0; k < 3; k++) {
    let best: { a: Action; score: number } | null = null;
    for (const h of frontier(g, c)) {
      const t = tiles.get(h); if (!t) continue;
      for (const a of claimOptions(g, data, c, h)) {
        if (a.kind !== "claim" || !canAfford(c, a)) continue;
        if (a.with === "gold" && c.gold - a.cost < 20) continue; // tiene una riserva
        const v = value(t.yields, p) + (t.masserie?.length ? p.masseria : 0) + (t.comune === c.istat ? 2 : 0)
          + (a.flip ? 1.5 : 0);
        // chi ha accumulato molta Influenza è disposto a spenderla anche per esagoni costosi
        const k = a.with === "gold" ? 0.06 : 0.3 * Math.min(1, 60 / Math.max(1, c.infl));
        const score = v - a.cost * k;
        if (!best || score > best.score) best = { a, score };
      }
    }
    if (!best || best.score <= 0) break;
    apply(g, data, c, best.a);
  }
  // restauri: la masseria migliore che può permettersi
  const mine = [...g.owner].filter(([h, o]) => o === c.istat && tiles.get(h)?.masserie?.length && !g.restored.has(h));
  mine.sort((a, b) => tileWorth(tiles.get(b[0])!, false) - tileWorth(tiles.get(a[0])!, false));
  for (const [h] of mine) {
    const a = claimOptions(g, data, c, h).find(x => x.kind === "restore");
    if (a && canAfford(c, a)) { apply(g, data, c, a); break; }
  }
}

// ---------------------------------------------------------------- fine turno

export function endTurn(g: Game, data: MapData) {
  if (g.over) return;
  // 1) gli avversari muovono
  for (const c of g.cities) if (!c.human) aiTurn(g, data, c);
  // 2) raccolto della stagione, crescita, accumulo
  for (const c of g.cities) {
    assignWork(g, data, c);
    const y = cityYield(g, data, c);
    c.last = y;
    c.food += y.food - 2 * c.pop;
    c.prod += y.prod;
    c.gold += y.gold;
    c.infl += 1 + y.culture + Math.round(y.faith / 2) + Math.floor(c.pop / 2);
    if (c.food >= growthNeed(c.pop)) {
      c.food -= growthNeed(c.pop); c.pop += 1;
      if (c.human) g.log.push({ turn: g.turn, text: `${c.name} cresce: popolazione ${c.pop}.`, istat: c.istat });
    } else if (c.food < 0) {
      if (c.pop > 1) {
        c.pop -= 1;
        g.log.push({ turn: g.turn, text: `Carestia a ${c.name}: la popolazione scende a ${c.pop}.`, istat: c.istat });
      }
      c.food = 0;
    }
  }
  g.turn += 1;
  for (const c of g.cities) assignWork(g, data, c);
  recordHistory(g, data);
  if (g.turn >= MAX_TURNS) {
    g.over = true;
    const w = ranking(g)[0];
    g.log.push({ turn: g.turn, text: `Fine della contesa: vince ${w.c.name} con ${w.score} punti di prestigio.` });
  }
}

export const WONDER_PRESTIGE = 5;
export function prestige(g: Game, data: MapData | null, c: CityState) {
  const tiles = data ? T(data) : null;
  const wonderCells = new Set((data ?? lastData)?.wonders.map(w => w.cell) ?? []);
  let hexes = 0, masserie = 0, fort = 0, wonders = 0;
  for (const [h, o] of g.owner) if (o === c.istat) {
    hexes++;
    if (tiles?.get(h)?.masserie?.length) masserie++;
    if (g.restored.has(h)) fort++;
    if (wonderCells.has(h)) wonders++;
  }
  return { hexes, masserie, fort, wonders,
           score: hexes + 2 * c.pop + 2 * masserie + 3 * fort + WONDER_PRESTIGE * wonders };
}

function recordHistory(g: Game, data: MapData) {
  for (const c of g.cities) {
    const h = (g.history[c.istat] ??= []);
    h[g.turn] = prestige(g, data, c).score;
  }
}

// ---------------------------------------------------------------- salvataggio

/** Stato serializzabile (JSON). */
export function serialize(g: Game) {
  return {
    version: 2, turn: g.turn, human: g.human, over: g.over,
    owner: [...g.owner], restored: [...g.restored], taken: [...g.taken], log: g.log, history: g.history,
    cities: g.cities.map(({ personality, worked, ...c }) => c),
  };
}

/** Ricostruisce una partita da un salvataggio: accetta sia il formato completo sia quello corto
 *  copiato dalla console ({t, o, r, c}). */
export function deserialize(data: MapData, raw: any): Game {
  const turn: number = raw.turn ?? raw.t;
  const owner = new Map<string, string>(raw.owner ?? raw.o);
  const restored = new Set<string>(raw.restored ?? raw.r ?? []);
  const taken = new Map<string, number>(raw.taken ?? []);
  const saved: any[] = raw.cities ?? raw.c;
  if (typeof turn !== "number" || !owner.size || !Array.isArray(saved)) throw new Error("salvataggio non valido");
  const human: string = raw.human ?? saved.find(c => c.human)?.istat;
  const cities: CityState[] = data.cities.map(c => {
    const s = saved.find(x => x.istat === c.istat) ?? {};
    return { istat: c.istat, name: c.name, color: c.color, cell: c.cell,
             pop: s.pop ?? c.civPop, food: s.food ?? 0, prod: s.prod ?? 0, gold: s.gold ?? 0, infl: s.infl ?? 0,
             human: c.istat === human, personality: PERSONALITY[c.istat], worked: [],
             last: s.last ?? { food: 0, prod: 0, gold: 0, culture: 0, faith: 0 } };
  });
  const g: Game = { turn, owner, restored, taken, cities, log: raw.log ?? [], over: !!raw.over, human,
                    history: raw.history ?? {} };
  for (const c of cities) assignWork(g, data, c);
  if (!raw.history) recordHistory(g, data);
  g.log.push({ turn, text: `Partita ripresa da un salvataggio (${turnLabel(turn)}).` });
  return g;
}

// ---------------------------------------------------------------- consigliere

export interface Advice { kind: "claim" | "flip" | "restore" | "threat" | "growth"; h?: string; text: string; cost?: string }

/** Le mosse migliori e le minacce del momento per il giocatore. */
export function advise(g: Game, data: MapData): Advice[] {
  if (g.over) return []; // a partita finita non c'è più niente da consigliare
  const tiles = T(data), me = g.cities.find(c => c.human)!;
  const wonderCells = new Map(data.wonders.map(w => [w.cell, w.name]));
  const out: Advice[] = [];
  const front = new Set<string>();
  for (const [h, o] of g.owner) if (o === me.istat) for (const n of gridDisk(h, 1)) if (g.owner.get(n) !== me.istat) front.add(n);
  const opts: { h: string; a: Action; score: number }[] = [];
  for (const h of front) for (const a of claimOptions(g, data, me, h)) {
    if (a.kind !== "claim") continue;
    const t = tiles.get(h)!;
    const v = tileWorth(t, g.restored.has(h)) + (t.masserie?.length ? 4 : 0) + (wonderCells.has(h) ? 12 : 0);
    opts.push({ h, a, score: v / a.cost });
  }
  const name = (h: string) => wonderCells.get(h) ?? tiles.get(h)!.masserie?.[0]?.name ?? "un esagono";
  const affordable = (a: Action) => canAfford(me, a);
  // 1) meraviglie libere raggiungibili
  for (const o of opts) if (wonderCells.has(o.h) && o.a.kind === "claim" && o.a.with === "infl")
    out.push({ kind: "claim", h: o.h, text: `Prendi la meraviglia ${name(o.h)}: vale ${WONDER_PRESTIGE} di prestigio.`,
               cost: `✨${o.a.cost}${affordable(o.a) ? "" : " (non ancora)"}` });
  // 2) migliori esagoni liberi
  const free = opts.filter(o => o.a.kind === "claim" && !o.a.flip && !wonderCells.has(o.h))
    .sort((x, y) => y.score - x.score);
  const seen = new Set<string>();
  for (const o of free) {
    if (seen.has(o.h) || seen.size >= 3) continue;
    seen.add(o.h);
    const a = o.a as Extract<Action, { kind: "claim" }>;
    const t = tiles.get(o.h)!;
    const cheap = [a, ...opts.filter(x => x.h === o.h).map(x => x.a)].find(affordable) as typeof a | undefined;
    out.push({ kind: "claim", h: o.h,
      text: `${t.masserie?.length ? `Prendi ${name(o.h)}` : "Prendi un esagono ricco"}${t.comune === me.istat ? " (pretesa storica)" : ""}.`,
      cost: cheap ? (cheap.with === "infl" ? `✨${cheap.cost}` : `💰${cheap.cost}`) : `✨${a.cost} (non ancora)` });
  }
  // 3) restauro: prima le masserie minacciate
  const threats: Advice[] = [];
  for (const c of g.cities) if (!c.human) for (const [h, o] of g.owner) if (o === me.istat) {
    const a = claimOptions(g, data, c, h).find(x => x.kind === "claim" && x.with === "infl");
    if (a && a.cost <= c.infl + 10) threats.push({ kind: "threat", h,
      text: a.cost <= c.infl ? `${c.name} può già strapparti ${name(h)}.` : `${c.name} presto potrà strapparti ${name(h)}.`,
      cost: `✨${a.cost} (ne ha ${c.infl})` });
  }
  threats.sort((x, y) => (x.text.includes("già") ? 0 : 1) - (y.text.includes("già") ? 0 : 1));
  const restoreCands = [...g.owner].filter(([h, o]) => o === me.istat && tiles.get(h)!.masserie?.length && !g.restored.has(h))
    .map(([h]) => h).sort((a, b) => (threats.some(t => t.h === b) ? 1 : 0) - (threats.some(t => t.h === a) ? 1 : 0));
  if (restoreCands.length) {
    const r = claimOptions(g, data, me, restoreCands[0]).find(x => x.kind === "restore");
    if (r) out.push({ kind: "restore", h: restoreCands[0],
      text: `Fortifica ${name(restoreCands[0])}${threats.some(t => t.h === restoreCands[0]) ? ": è minacciata" : ""} (+3 prestigio, quasi intoccabile).`,
      cost: `⚙${r.cost}${me.prod >= r.cost ? "" : ` (hai ${me.prod})`}` });
  }
  out.push(...threats.slice(0, 4));
  // 4) crescita
  const need = growthNeed(me.pop), net = me.last.food - 2 * me.pop;
  if (net <= 0) out.push({ kind: "growth", text: `La città non cresce (${net >= 0 ? "+" : ""}${net} Cibo): prendi esagoni con più 🌾.` });
  else {
    const n = Math.max(1, Math.ceil((need - me.food) / net));
    out.push({ kind: "growth", text: `${n === 1 ? "Crescerai al prossimo turno" : `Crescerai tra circa ${n} turni`} (🌾 ${me.food}/${need}).` });
  }
  return out;
}

let lastData: MapData | null = null;
export function bindData(d: MapData) { lastData = d; }
export function ranking(g: Game) {
  return g.cities.map(c => ({ c, ...prestige(g, lastData, c) })).sort((a, b) => b.score - a.score);
}
