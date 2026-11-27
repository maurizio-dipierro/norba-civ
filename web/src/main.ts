import "./style.css";
import type { MapData } from "./types";
import { Camera, project, pointInPoly } from "./hex";
import { buildWorld, draw, computeBorders, type WTile, type GameView } from "./render";
import { newGame, endTurn, apply, claimOptions, bindData, personalityLabel, SEASON_MONTHS, seasonOf, turnLabel,
         serialize, deserialize, advise, ranking, canAfford, type Game } from "./game";
import { chooseHtml, hudHtml, scoreHtml, logHtml, tileGameHtml, endHtml, humanOf, rankingHtml, adviceHtml,
         reportHtml, type TurnReport } from "./gameui";
import { gridDisk } from "h3-js";
import { LENSES, MONTHS, legendFor, type Lens } from "./lenses";
import { tileHtml } from "./ui";

const canvas = document.getElementById("map") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const panel = document.getElementById("panel")!;
const cam = new Camera();
let lens: Lens = "terrain";
let month = -1; // lente Vegetazione: -1 media annua, 0-11 mese
let hover: WTile | null = null, selected: WTile | null = null;

const data: MapData = await (await fetch(`${import.meta.env.BASE_URL}tiles.json`)).json();
const world = buildWorld(data);

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  canvas.style.width = innerWidth + "px"; canvas.style.height = innerHeight + "px";
}
let raf = 0;
const redraw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => draw(ctx, world, cam, lens, hover, selected, ndviMonths(), view)); };

// ---------------------------------------------------------------- partita
let game: Game | null = null;
/** In partita la lente Vegetazione mostra l'NDVI della stagione in corso; fuori partita il mese scelto. */
const ndviMonths = () => (game ? SEASON_MONTHS[seasonOf(game.turn)] : month);
let view: GameView | null = null;
bindData(data);
const $ = (id: string) => document.getElementById(id)!;
const civColor = new Map(data.cities.map(c => [c.istat, c.color]));
const civsHtml = () => data.cities
  .slice().sort((a, b) => (a.name === "Conversano" ? -1 : b.name === "Conversano" ? 1 : b.residents - a.residents))
  .map(c => `<button data-cell="${c.cell}" style="--c:${c.color}" title="Popolazione ${c.civPop}: ${c.residents.toLocaleString("it-IT")} residenti reali"><b>${c.civPop}</b>${c.name}</button>`).join("");

function refreshGame() {
  if (!game) { view = null; $("hud").hidden = true; $("log").hidden = true; $("civs").innerHTML = civsHtml(); renderLegend(); redraw(); return; }
  const me = humanOf(game);
  // esagoni prendibili dal giocatore (con risorse sufficienti o meno: si vede comunque il fronte)
  const claimable = new Set<string>();
  const costs = new Map<string, { c: number; ok: boolean; flip: boolean }>();
  if (!game.over) for (const [h, o] of game.owner) if (o === me.istat)
    for (const n of gridDisk(h, 1)) {
      if (game.owner.get(n) === me.istat || costs.has(n)) continue;
      const a = claimOptions(game, data, me, n).find(x => x.kind === "claim" && x.with === "infl");
      if (a && a.kind === "claim") { claimable.add(n); costs.set(n, { c: a.cost, ok: canAfford(me, a), flip: a.flip }); }
    }
  view = {
    owner: game.owner, restored: game.restored, color: civColor, claimable, costs,
    pop: new Map(game.cities.map(c => [c.istat, c.pop])),
    borders: computeBorders(world.tiles, world.byH, w => game!.owner.get(w.t.h) ?? null, o => civColor.get(o)!),
  };
  $("hud").hidden = false; $("hud").innerHTML = hudHtml(game, data);
  $("log").hidden = false; $("log").innerHTML = logHtml(game);
  $("civs").innerHTML = scoreHtml(game, data);
  renderLegend();
  autosave();
  if (selected) select(selected); else redraw();
}

const SAVE_KEY = "norba-civ-partita";
function autosave() {
  if (!game) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(serialize(game))); } catch { /* storage non disponibile */ }
}
function readAutosave(): any | null {
  try { const s = localStorage.getItem(SAVE_KEY); return s ? JSON.parse(s) : null; } catch { return null; }
}
let bundledSave: boolean | null = null; // salvataggio d'esempio in public/saves (solo in locale)
async function openChoose() {
  if (bundledSave === null) {
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}saves/partita-turno8.json`, { method: "HEAD" });
      bundledSave = r.ok && (r.headers.get("content-type") ?? "").includes("json");
    } catch { bundledSave = false; }
  }
  const a = readAutosave();
  let auto: string | undefined;
  if (a) {
    const me = (a.cities ?? []).find((c: any) => c.human);
    auto = `${me?.name ?? "partita"}, ${turnLabel(a.turn)}${a.over ? " (finita)" : ""}`;
  }
  $("modal").innerHTML = chooseHtml(data, personalityLabel, { auto, bundled: bundledSave });
  $("modal").hidden = false;
}
function resume(raw: any) {
  try { game = deserialize(data, raw); }
  catch (err) { alert("Non riesco a leggere questo salvataggio: " + (err as Error).message); return; }
  $("modal").hidden = true;
  const me = humanOf(game), w = world.byH.get(me.cell)!;
  refreshGame(); flyTo(w.t.lat, w.t.lon, 9); select(w);
  if (game.over) showResults();
}
function download() {
  if (!game) return;
  const blob = new Blob([JSON.stringify(serialize(game))], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `norba-civ-${humanOf(game).name.toLowerCase().replace(/\W+/g, "-")}-turno${game.turn}.json`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Fine turno con resoconto: cosa è cambiato per il giocatore. */
function showResults() {
  if (!game) return;
  $("modal").innerHTML = endHtml(game, data); $("modal").hidden = false;
}

function doEndTurn() {
  if (!game) return;
  if (game.over) return showResults(); // partita finita: mostra di nuovo i risultati
  const me = humanOf(game);
  const before = new Map([...game.owner].filter(([, o]) => o === me.istat));
  const rankFrom = ranking(game).findIndex(x => x.c.human) + 1;
  const popFrom = me.pop, from = turnLabel(game.turn);
  endTurn(game, data);
  const lines: TurnReport["lines"] = [];
  const tname = (h: string) => data.wonders.find(w => w.cell === h)?.name ?? data.tiles.find(t => t.h === h)?.masserie?.[0]?.name ?? "un esagono";
  for (const [h] of before) {
    const o = game.owner.get(h);
    if (o !== me.istat) lines.push({ good: false, h, text: `${game.cities.find(c => c.istat === o)?.name ?? "Qualcuno"} ti ha strappato ${tname(h)}` });
  }
  if (me.pop > popFrom) lines.push({ good: true, text: `${me.name} cresce: popolazione ${me.pop}` });
  if (me.pop < popFrom) lines.push({ good: false, text: `Carestia: popolazione ${me.pop}` });
  // meraviglie prese dai rivali in questa stagione
  for (const w of data.wonders) {
    const o = game.owner.get(w.cell);
    if (o && o !== me.istat && game.taken.get(w.cell) === game.turn - 1)
      lines.push({ good: false, h: w.cell, text: `${game.cities.find(c => c.istat === o)!.name} conquista la meraviglia ${w.name}` });
  }
  const nThreat = advise(game, data).filter(a => a.kind === "threat" && a.text.includes("già")).length;
  if (nThreat) lines.push({ good: false, text: `${nThreat} tuo${nThreat > 1 ? "i esagoni sono" : " esagono è"} a rischio: apri il consigliere 💡` });
  if (!lines.length) lines.push({ good: true, text: "Stagione tranquilla: nessuna perdita ai confini" });
  const rankTo = ranking(game).findIndex(x => x.c.human) + 1;
  refreshGame();
  showReport({ from, to: turnLabel(game.turn), lines, rankFrom, rankTo });
  if (game.over) showResults();
}
let reportTimer = 0;
function showReport(r: TurnReport) {
  const el = $("report"); el.innerHTML = reportHtml(r); el.hidden = false;
  clearTimeout(reportTimer); reportTimer = window.setTimeout(() => { el.hidden = true; }, 9000);
}

function startGame(istat: string) {
  game = newGame(data, istat);
  $("modal").hidden = true;
  const me = humanOf(game), w = world.byH.get(me.cell)!;
  refreshGame(); flyTo(w.t.lat, w.t.lon, 11); select(w);
}

$("play").addEventListener("click", openChoose);
function goto(h: string) {
  const w = world.byH.get(h); if (!w) return;
  $("modal").hidden = true; flyTo(w.t.lat, w.t.lon, Math.max(cam.scale, 12)); select(w);
}
$("modal").addEventListener("click", async e => {
  const el = e.target as HTMLElement;
  const pick = el.closest("button[data-istat]") as HTMLElement | null;
  if (pick) return startGame(pick.dataset.istat!);
  const res = el.closest("button[data-resume]") as HTMLElement | null;
  if (res) {
    const kind = res.dataset.resume;
    if (kind === "auto") return resume(readAutosave());
    if (kind === "bundled") return resume(await (await fetch(`${import.meta.env.BASE_URL}saves/partita-turno8.json`)).json());
    if (kind === "paste") {
      const txt = ($("modal").querySelector("textarea[data-paste]") as HTMLTextAreaElement).value;
      try { return resume(JSON.parse(txt)); } catch { alert("Il testo incollato non è un JSON valido."); return; }
    }
  }
  const gt = el.closest("[data-goto]") as HTMLElement | null;
  if (gt) return goto(gt.dataset.goto!);
  if (el.closest("[data-restart]")) return openChoose();
  if (el.closest("[data-close]") || el.id === "modal") $("modal").hidden = true;
});
$("modal").addEventListener("change", async e => {
  const inp = e.target as HTMLInputElement;
  if (!inp.matches("input[data-file]") || !inp.files?.[0]) return;
  try { resume(JSON.parse(await inp.files[0].text())); } catch { alert("Il file non è un salvataggio valido."); }
});
$("hud").addEventListener("click", e => {
  const el = e.target as HTMLElement;
  if (el.closest("[data-end]")) doEndTurn();
  if (el.closest("[data-results]")) showResults();
  if (el.closest("[data-restart]")) openChoose();
  if (el.closest("[data-rank]") && game) { $("modal").innerHTML = rankingHtml(game, data); $("modal").hidden = false; }
  if (el.closest("[data-advice]") && game) { $("modal").innerHTML = adviceHtml(advise(game, data)); $("modal").hidden = false; }
  if (el.closest("[data-save]")) download();
});
$("report").addEventListener("click", e => {
  const gt = (e.target as HTMLElement).closest("[data-goto]") as HTMLElement | null;
  if (gt) goto(gt.dataset.goto!); else $("report").hidden = true;
});
panel.addEventListener("click", e => {
  const b = (e.target as HTMLElement).closest("button[data-act]") as HTMLElement | null;
  if (!b || !game || !selected) return;
  const a = claimOptions(game, data, humanOf(game), selected.t.h)[Number(b.dataset.act)];
  if (a && apply(game, data, humanOf(game), a)) refreshGame();
});
addEventListener("keydown", e => {
  if (e.key === "Enter" && game && $("modal").hidden && !(e.target as HTMLElement).closest("textarea")) doEndTurn();
});

function pick(sx: number, sy: number): WTile | null {
  const [wx, wy] = cam.toWorld(sx, sy);
  for (const w of world.tiles) if (Math.abs(w.cx - wx) < 6 && Math.abs(w.cy - wy) < 6 && pointInPoly(wx, wy, w.pts)) return w;
  return null;
}

function select(w: WTile | null) {
  selected = w;
  panel.classList.toggle("open", !!w);
  panel.innerHTML = w ? `<button class="close" aria-label="Chiudi">×</button>${game ? tileGameHtml(game, data, w.t.h) : ""}${tileHtml(w.t, data)}` : "";
  panel.querySelector(".close")?.addEventListener("click", () => select(null));
  redraw();
}

function flyTo(lat: number, lon: number, scale = 14) {
  const [x, y] = project(lat, lon);
  cam.scale = scale; cam.x = x - innerWidth / 2 / scale; cam.y = y - innerHeight / 2 / scale; redraw();
}

// --- UI statica ---
document.getElementById("lenses")!.innerHTML = LENSES.map(l =>
  `<button data-lens="${l.id}" class="${l.id === lens ? "on" : ""}">${l.label}</button>`).join("");
document.getElementById("lenses")!.addEventListener("click", e => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  lens = b.dataset.lens as Lens;
  document.querySelectorAll("#lenses button").forEach(x => x.classList.toggle("on", x === b));
  renderLegend(); redraw();
});
document.getElementById("legend")!.addEventListener("click", e => {
  const b = (e.target as HTMLElement).closest("button[data-month]") as HTMLElement | null; if (!b) return;
  month = Number(b.dataset.month); renderLegend(); redraw();
});
function renderLegend() {
  const items = lens === "comuni" ? data.cities.map(c => [c.color, c.name] as [string, string]) : legendFor(lens, data);
  const year = data.meta.ndviYear ?? "";
  const MESI = ["dic", "gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov"];
  const extra = lens === "vegetation" && game ? `<div class="season-now">NDVI di <b>${turnLabel(game.turn)}</b>
      <small>media di ${SEASON_MONTHS[seasonOf(game.turn)].map(m => MESI[(m + 1) % 12]).join(", ")} (Sentinel-2 ${year})</small></div>
      <small class="note">Segue la stagione della partita: a ogni fine turno la mappa cambia. Più verde = più Cibo in questa stagione.</small>`
    : lens === "vegetation" ? `<div class="months">${["Media", ...MONTHS].map((m, i) =>
      `<button data-month="${i - 1}" class="${i - 1 === month ? "on" : ""}">${m}</button>`).join("")}</div>
      <small class="note">Sentinel-2 ${year}: mediana mensile dell'NDVI senza nuvole. Le campagne qui sono verdi d'inverno e secche d'estate.</small>`
    : lens === "yields" ? `<div class="pips"><i style="background:#7ccd4c"></i>Cibo <i style="background:#e8873a"></i>Produzione <i style="background:#f5d142"></i>Oro <i style="background:#c77dff"></i>Cultura <i style="background:#f2f2f2"></i>Fede</div><small class="note">Il numero nel gettone è la resa dell'esagono</small>`
    : lens === "crops" ? `<small class="note">Stima: ettari ISTAT 2020 per comune ripartiti sugli esagoni secondo la firma stagionale NDVI (Sentinel-2) e la copertura del suolo</small>` : "";
  document.getElementById("legend")!.innerHTML = items.map(([c, l]) => `<div><i style="background:${c}"></i>${l}</div>`).join("") + extra;
}
document.getElementById("civs")!.innerHTML = civsHtml();
document.getElementById("civs")!.addEventListener("click", e => {
  const b = (e.target as HTMLElement).closest("button"); if (!b) return;
  const w = world.byH.get(b.dataset.cell!)!; flyTo(w.t.lat, w.t.lon, Math.max(cam.scale, 12)); select(w);
});

// --- interazione: pan, zoom, click, pinch ---
let drag: { x: number; y: number; moved: boolean } | null = null;
const pointers = new Map<number, [number, number]>();
let pinchDist = 0;
canvas.addEventListener("pointerdown", e => {
  canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]);
  drag = { x: e.clientX, y: e.clientY, moved: false };
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchDist = Math.hypot(a[0] - b[0], a[1] - b[1]); }
});
canvas.addEventListener("pointermove", e => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    cam.zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinchDist); pinchDist = d; drag!.moved = true; redraw(); return;
  }
  if (drag && pointers.size === 1) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) { cam.x -= dx / cam.scale; cam.y -= dy / cam.scale; drag.x = e.clientX; drag.y = e.clientY; redraw(); }
  } else {
    const h = pick(e.clientX, e.clientY);
    if (h !== hover) { hover = h; redraw(); }
  }
});
canvas.addEventListener("pointerup", e => {
  pointers.delete(e.pointerId);
  if (drag && !drag.moved && pointers.size === 0) select(pick(e.clientX, e.clientY));
  if (pointers.size === 0) drag = null;
});
canvas.addEventListener("wheel", e => { e.preventDefault(); cam.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); redraw(); }, { passive: false });
addEventListener("keydown", e => { if (e.key === "Escape") select(null); });
addEventListener("resize", () => { resize(); redraw(); });

resize();
cam.fit(world.bounds, innerWidth, innerHeight, 60);
renderLegend();
document.fonts?.ready.then(redraw);
redraw();
(window as any).__norba = { cam, world, select, flyTo, startGame, get game() { return game; },
  endTurn: () => doEndTurn(), resume };
