import { latLngToCell } from "h3-js";
import type { MapData, Tile, Place } from "./types";
import { Camera, project, rng } from "./hex";
import { fillFor, type Lens } from "./lenses";
import { resourceIcon, masseriaIcon } from "./icons";

export interface WTile { t: Tile; pts: [number, number][]; cx: number; cy: number; nbs: (string | null)[] }
export type Border = { a: [number, number]; b: [number, number]; color: string; inward: [number, number] };
export interface World {
  data: MapData; tiles: WTile[]; byH: Map<string, WTile>;
  bounds: [number, number, number, number];
  borders: Border[];
  links: { kind: "road" | "rail" | "lama"; a: WTile; b: WTile; rank: number }[];
  roads: { r: number; pts: [number, number][] }[];
}

export const RES_LABEL: Record<string, string> = {
  olive: "Olive", wheat: "Grano", grapes: "Uva", stone: "Pietra", fish: "Pesce", cherry: "Ciliegie e frutta",
  veg: "Ortaggi", cattle: "Bestiame",
};
export const DISTRICT: Record<string, { icon: string; color: string }> = {
  harbor: { icon: "⚓", color: "#2f6fa8" }, holy_site: { icon: "🕊️", color: "#efe7c8" },
  theater: { icon: "🎭", color: "#8e44ad" }, commercial: { icon: "💰", color: "#d4a017" },
  industrial: { icon: "⚙️", color: "#a0522d" },
};
export function wonderIcon(w: Place) {
  const ty = w.types.join(" ");
  if (w.kind === "natural") return ty.includes("grotta") ? "🦇" : "💧";
  if (ty.includes("archeolog")) return "🏛️";
  if (w.kind === "faith") return "⛪";
  return "🏰";
}

export function buildWorld(data: MapData): World {
  const tiles: WTile[] = data.tiles.map(t => {
    const pts = t.poly.map(([la, lo]) => project(la, lo));
    const [cx, cy] = project(t.lat, t.lon);
    return { t, pts, cx, cy, nbs: [] as (string | null)[] };
  });
  const byH = new Map(tiles.map(w => [w.t.h, w]));
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const w of tiles) for (const [x, y] of w.pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }

  const color = new Map(data.cities.map(c => [c.istat, c.color]));
  const links: World["links"] = [];
  // vicini per lato (calcolati una volta: servono ai confini, anche quelli dinamici della partita)
  for (const w of tiles) {
    const n = w.t.poly.length;
    for (let i = 0; i < n; i++) {
      const [la1, lo1] = w.t.poly[i], [la2, lo2] = w.t.poly[(i + 1) % n];
      const nb = byH.get(latLngToCell(la1 + la2 - w.t.lat, lo1 + lo2 - w.t.lon, data.meta.h3res));
      w.nbs.push(nb ? nb.t.h : null);
    }
  }
  const borders = computeBorders(tiles, byH, w => w.t.comune ?? null, c => color.get(c)!);
  for (const [a, b, kind, rank] of data.edges) {
    const wa = byH.get(a), wb = byH.get(b);
    if (wa && wb && (kind !== "road" || rank >= 2)) links.push({ kind, a: wa, b: wb, rank });
  }
  const roads = data.roads.map(r => ({ r: r.r, pts: r.c.map(([la, lo]) => project(la, lo)) }))
    .sort((a, b) => a.r - b.r);
  return { data, tiles, byH, bounds: [x0, y0, x1, y1], borders, links, roads };
}

/** Confini politici: lati verso un altro proprietario o verso il fuori mappa (la costa non è un confine). */
export function computeBorders(tiles: WTile[], byH: Map<string, WTile>, ownerOf: (w: WTile) => string | null,
                               colorOf: (owner: string) => string): Border[] {
  const out: Border[] = [];
  for (const w of tiles) {
    const own = ownerOf(w);
    if (!own) continue;
    w.nbs.forEach((h, i) => {
      const nb = h ? byH.get(h) : undefined;
      const water = nb && (nb.t.terrain === "coast" || nb.t.terrain === "ocean");
      if (water || (nb && ownerOf(nb) === own)) return;
      const a = w.pts[i], b = w.pts[(i + 1) % w.pts.length];
      out.push({ a, b, color: colorOf(own), inward: [w.cx - (a[0] + b[0]) / 2, w.cy - (a[1] + b[1]) / 2] });
    });
  }
  return out;
}

function hexPath(ctx: CanvasRenderingContext2D, cam: Camera, pts: [number, number][], shrink = 0, cx = 0, cy = 0) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const px = shrink ? x + (cx - x) * shrink : x, py = shrink ? y + (cy - y) * shrink : y;
    const [sx, sy] = cam.toScreen(px, py);
    i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy);
  });
  ctx.closePath();
}

function decorate(ctx: CanvasRenderingContext2D, w: WTile, sx: number, sy: number, r: number) {
  const t = w.t, rand = rng(t.h);
  const water = t.terrain === "coast" || t.terrain === "ocean";
  if (water) {
    ctx.strokeStyle = "rgba(255,255,255,0.18)"; ctx.lineWidth = Math.max(1, r / 18);
    for (let i = 0; i < 3; i++) {
      const x = sx + (rand() - 0.5) * r, y = sy + (rand() - 0.5) * r;
      ctx.beginPath(); ctx.arc(x, y, r * 0.18, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    }
    return;
  }
  // grana del terreno
  ctx.fillStyle = t.terrain === "grassland" ? "rgba(30,70,10,0.25)" : "rgba(110,80,20,0.22)";
  for (let i = 0; i < 14; i++) {
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r * 0.8;
    ctx.fillRect(sx + Math.cos(a) * d, sy + Math.sin(a) * d, Math.max(1, r / 14), Math.max(1, r / 14));
  }
  if (t.hills) {
    for (let i = 0; i < 3; i++) {
      const x = sx + (i - 1) * r * 0.42 + (rand() - 0.5) * r * 0.15, y = sy + r * 0.25 - (i === 1 ? r * 0.18 : 0);
      const hw = r * 0.32, hh = r * 0.3;
      ctx.beginPath(); ctx.moveTo(x - hw, y); ctx.quadraticCurveTo(x, y - hh * 2, x + hw, y); ctx.closePath();
      ctx.fillStyle = "rgba(120,90,50,0.55)"; ctx.fill();
      ctx.strokeStyle = "rgba(60,40,20,0.5)"; ctx.lineWidth = Math.max(1, r / 25); ctx.stroke();
    }
  }
  if (t.feature === "woods") {
    for (let i = 0; i < 7; i++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r * 0.62;
      const x = sx + Math.cos(a) * d, y = sy + Math.sin(a) * d, s = r * 0.17;
      ctx.fillStyle = "#24501f"; ctx.beginPath();
      ctx.moveTo(x, y - s * 1.6); ctx.lineTo(x + s, y + s * 0.6); ctx.lineTo(x - s, y + s * 0.6); ctx.closePath(); ctx.fill();
    }
  }
  if (t.feature === "lake") {
    ctx.fillStyle = "#3d8fc4"; ctx.strokeStyle = "#cfe6f5"; ctx.lineWidth = Math.max(1, r / 20);
    ctx.beginPath(); ctx.ellipse(sx, sy, r * 0.5, r * 0.32, rand(), 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  if (t.urban && !t.city) {
    ctx.fillStyle = "rgba(90,80,75,0.75)";
    for (let i = 0; i < 6; i++) {
      const x = sx + (rand() - 0.5) * r * 1.1, y = sy + (rand() - 0.5) * r * 1.0, s = r * (0.12 + rand() * 0.1);
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
  }
}

function badge(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, icon: string, bg: string, ring: string) {
  ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2);
  ctx.fillStyle = bg; ctx.fill(); ctx.lineWidth = Math.max(1.5, s / 6); ctx.strokeStyle = ring; ctx.stroke();
  ctx.font = `${s * 1.15}px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;
  ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(icon, x, y + s * 0.06);
}

const YCOL: Record<string, string> = { food: "#7ccd4c", prod: "#e8873a", gold: "#f5d142", culture: "#c77dff", faith: "#f2f2f2" };

/** Stato della partita da mostrare sulla mappa (null = sola esplorazione). */
export interface GameView {
  owner: Map<string, string>; borders: Border[]; pop: Map<string, number>;
  restored: Set<string>; claimable: Set<string>; color: Map<string, string>;
  /** prezzo in Influenza degli esagoni prendibili, e se il giocatore se lo può già permettere */
  costs?: Map<string, { c: number; ok: boolean; flip: boolean }>;
}

export function draw(ctx: CanvasRenderingContext2D, world: World, cam: Camera, lens: Lens,
                     hover: WTile | null, selected: WTile | null, month: number | number[] = -1, game: GameView | null = null) {
  const { width, height } = ctx.canvas, dpr = window.devicePixelRatio || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = width / dpr, H = height / dpr;
  const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H));
  g.addColorStop(0, "#1b2a33"); g.addColorStop(1, "#0b1116");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

  const r = 4.3 * cam.scale; // raggio approssimato dell'esagono in px
  const detail = r > 9;
  const visible = world.tiles.filter(w => {
    const [sx, sy] = cam.toScreen(w.cx, w.cy);
    return sx > -r * 2 && sy > -r * 2 && sx < W + r * 2 && sy < H + r * 2;
  });

  for (const w of visible) {
    hexPath(ctx, cam, w.pts);
    ctx.fillStyle = fillFor(lens, w.t, world.data, month); ctx.fill();
    if (game && w.t.terrain !== "coast" && w.t.terrain !== "ocean") {
      const o = game.owner.get(w.t.h);
      ctx.fillStyle = o ? game.color.get(o)! + "40" : "rgba(8,12,16,0.38)"; // terra contesa più scura
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(0,0,0,0.18)"; ctx.lineWidth = 1; ctx.stroke();
    if ((lens === "terrain" || lens === "yields") && detail) {
      const [sx, sy] = cam.toScreen(w.cx, w.cy);
      ctx.save(); hexPath(ctx, cam, w.pts); ctx.clip(); decorate(ctx, w, sx, sy, r); ctx.restore();
    }
    if (lens === "terrain" && !detail && w.t.hills) {
      hexPath(ctx, cam, w.pts); ctx.fillStyle = "rgba(90,60,30,0.25)"; ctx.fill();
    }
  }

  // lame e ferrovie (collegamenti tra esagoni lungo il tracciato reale)
  for (const l of world.links) {
    if (l.kind === "road") continue;
    const [ax, ay] = cam.toScreen(l.a.cx, l.a.cy), [bx, by] = cam.toScreen(l.b.cx, l.b.cy);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
    if (l.kind === "lama") { ctx.setLineDash([]); ctx.strokeStyle = "rgba(70,150,210,0.85)"; ctx.lineWidth = Math.max(1.5, r / 7); ctx.stroke(); }
  }
  // strade: tracciato OSM, visibili in base allo zoom (statali sempre, poi provinciali, comunali, vicinali)
  if (lens === "terrain" || lens === "yields") {
    const minRank = r > 45 ? 0 : r > 24 ? 1 : r > 9 ? 2 : 3;
    ctx.save(); ctx.beginPath(); // ritaglio sugli esagoni della mappa
    for (const w of visible) w.pts.forEach(([x, y], i) => { const [sx, sy] = cam.toScreen(x, y); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
    ctx.clip();
    for (const pass of [0, 1]) for (const rd of world.roads) {
      if (rd.r < minRank) continue;
      ctx.beginPath();
      rd.pts.forEach(([x, y], i) => { const [sx, sy] = cam.toScreen(x, y); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      const w = rd.r >= 4 ? 3.2 : rd.r === 3 ? 2.6 : rd.r === 2 ? 2 : rd.r === 1 ? 1.5 : 1.1;
      const k = Math.max(0.6, Math.min(2.2, r / 14));
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      if (pass === 0) {
        if (rd.r < 2) continue; // strade minori: solo traccia sottile, niente bordo
        ctx.strokeStyle = rd.r >= 4 ? "#3b3227" : "rgba(60,40,20,0.55)"; ctx.lineWidth = (w + 1.6) * k;
      } else {
        ctx.strokeStyle = rd.r >= 4 ? "#efe3c4" : rd.r === 3 ? "#d8b984" : rd.r === 2 ? "#c19a64"
          : rd.r === 1 ? "rgba(140,105,65,0.75)" : "rgba(140,105,65,0.5)";
        ctx.lineWidth = w * k;
      }
      ctx.stroke();
    }
    ctx.restore();
    // ferrovia sopra le strade
    ctx.lineCap = "butt";
    for (const l of world.links) if (l.kind === "rail") {
      const [ax, ay] = cam.toScreen(l.a.cx, l.a.cy), [bx, by] = cam.toScreen(l.b.cx, l.b.cy);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
      ctx.setLineDash([]); ctx.strokeStyle = "#2b2b2b"; ctx.lineWidth = Math.max(2, r / 7); ctx.stroke();
      ctx.setLineDash([r / 5, r / 5]); ctx.strokeStyle = "#d9d2c0"; ctx.lineWidth = Math.max(1, r / 14); ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  // confini dei comuni: ogni comune disegna il proprio lato, leggermente spostato verso l'interno,
  // così su ogni confine si vedono affiancati i colori di entrambi i comuni
  const borders = game ? game.borders : world.borders;
  for (const b of borders) {
    const [ax, ay] = cam.toScreen(...b.a), [bx, by] = cam.toScreen(...b.b);
    ctx.strokeStyle = "rgba(10,14,18,0.85)"; ctx.lineWidth = Math.max(1, r / 22);
    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  for (const b of borders) {
    const [ax, ay] = cam.toScreen(...b.a), [bx, by] = cam.toScreen(...b.b);
    const lw = Math.max(2, r / 7.5), len = Math.hypot(...b.inward);
    const [ux, uy] = [b.inward[0] / len, b.inward[1] / len];
    const off = lw / 2 + Math.max(0.5, r / 40);
    // accorcio un po' il segmento verso il centro per non sovrapporre gli angoli
    const sh = 0.12, ex = (bx - ax) * sh, ey = (by - ay) * sh;
    ctx.strokeStyle = b.color; ctx.lineWidth = lw; ctx.lineCap = "butt";
    ctx.beginPath(); ctx.moveTo(ax + ux * off + ex * 0.3, ay + uy * off + ey * 0.3);
    ctx.lineTo(bx + ux * off - ex * 0.3, by + uy * off - ey * 0.3); ctx.stroke();
  }

  // risorse
  if (lens === "terrain" && r > 13) {
    for (const w of visible) if (w.t.resource && !w.t.city && !w.t.district) {
      const [sx, sy] = cam.toScreen(w.cx, w.cy);
      resourceIcon(ctx, w.t.resource, sx + r * 0.32, sy + r * 0.3, Math.max(6, r * 0.3));
    }
  }
  // masserie
  if ((lens === "terrain" || lens === "crops" || lens === "yields" || game) && r > 8) {
    for (const w of visible) if (w.t.masserie?.length && !w.t.city) {
      const [sx, sy] = cam.toScreen(w.cx, w.cy);
      const top = lens === "yields";
      const hasW = world.data.wonders.some(x => x.cell === w.t.h);
      masseriaIcon(ctx, top ? sx - (hasW ? r * 0.32 : 0) : sx - r * 0.38, top ? sy - r * 0.42 : sy - r * 0.3, Math.max(4, r * (top ? 0.17 : 0.2)), w.t.masserie.some(m => m.historic),
                   w.t.masserie.length, game?.restored.has(w.t.h) ? game.color.get(game.owner.get(w.t.h)!) : undefined);
    }
  }

  // distretti
  for (const d of world.data.districts) {
    const w = world.byH.get(d.cell); if (!w) continue;
    const [sx, sy] = cam.toScreen(w.cx, w.cy), dd = DISTRICT[d.kind];
    hexPath(ctx, cam, w.pts, 0.25, w.cx, w.cy);
    ctx.fillStyle = dd.color + "cc"; ctx.fill(); ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 1.5; ctx.stroke();
    if (r > 6) { ctx.font = `${r * 0.6}px "Segoe UI Emoji","Noto Color Emoji",sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(dd.icon, sx, sy); }
  }

  // borgate (solo a zoom alto)
  if (r > 22) for (const p of world.data.hamlets) {
    const [x, y] = project(p.lat, p.lon), [sx, sy] = cam.toScreen(x, y);
    ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.fillStyle = "#f3ead2"; ctx.fill();
    label(ctx, p.name, sx, sy - 9, 10, "#f3ead2");
  }

  // città
  for (const c of world.data.cities) {
    const w = world.byH.get(c.cell); if (!w) continue;
    const [sx, sy] = cam.toScreen(w.cx, w.cy);
    hexPath(ctx, cam, w.pts, 0.12, w.cx, w.cy);
    ctx.fillStyle = "#6b5a4a"; ctx.fill(); ctx.strokeStyle = c.color; ctx.lineWidth = Math.max(2, r / 8); ctx.stroke();
    const rand = rng(c.cell);
    for (let i = 0; i < 9; i++) {
      const x = sx + (rand() - 0.5) * r * 1.0, y = sy + (rand() - 0.5) * r * 0.9, s = r * (0.14 + rand() * 0.12);
      ctx.fillStyle = ["#e8dcc4", "#d7c7a8", "#c9b593"][i % 3]; ctx.fillRect(x - s / 2, y - s / 2, s, s);
      ctx.fillStyle = "#9c4a2f"; ctx.fillRect(x - s / 2, y - s / 2, s, s * 0.3);
    }
  }

  // meraviglie
  for (const wd of world.data.wonders) {
    const w = world.byH.get(wd.cell); if (!w) continue;
    let [sx, sy] = cam.toScreen(w.cx, w.cy);
    const small = lens === "yields";
    const s = small ? Math.max(6, r * 0.24) : Math.max(8, r * 0.48);
    if (small) { sx += w.t.masserie?.length ? r * 0.3 : 0; sy -= r * 0.35; }
    else if (w.t.city) { sx += r * 0.55; sy += r * 0.45; }
    ctx.save(); ctx.shadowColor = "#ffd76a"; ctx.shadowBlur = s;
    badge(ctx, sx, sy - r * 0.1, s, wonderIcon(wd), wd.kind === "natural" ? "#16404f" : "#3b2a12", "#f0c75e");
    ctx.restore();
    if (r > 16 && !small) label(ctx, wd.name, sx, sy + s + 8, Math.max(10, r * 0.22), "#f6e7b0");
  }

  // rese: un gettone per tipo con il numero (Cibo, Produzione, Oro, Cultura, Fede).
  // Disegnati sopra a masserie, distretti e meraviglie, nella metà bassa dell'esagono (la metà alta è per le icone).
  if (lens === "yields" && r > 6) {
    const order = ["food", "prod", "gold", "culture", "faith"] as const;
    const s = Math.max(5, r * 0.19), per = 3;
    for (const w of visible) {
      const [sx, sy] = cam.toScreen(w.cx, w.cy);
      const items = order.filter(k => w.t.yields[k] > 0);
      const rows = Math.ceil(items.length / per);
      items.forEach((k, i) => {
        const row = Math.floor(i / per), col = i % per, nrow = Math.min(per, items.length - row * per);
        const x = sx + (col - (nrow - 1) / 2) * s * 2.25, y = sy + r * 0.22 + (row - (rows - 1) / 2) * s * 2.15;
        ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fillStyle = YCOL[k]; ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.7)"; ctx.lineWidth = 1; ctx.stroke();
        ctx.fillStyle = "#151515"; ctx.font = `700 ${s * 1.25}px "Barlow Condensed", sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(w.t.yields[k]), x, y + s * 0.08);
      });
    }
  }

  // stendardi delle città per ultimi, sopra a tutto
  for (const c of world.data.cities) {
    const w = world.byH.get(c.cell); if (!w) continue;
    const [sx, sy] = cam.toScreen(w.cx, w.cy);
    banner(ctx, c.name, game?.pop.get(c.istat) ?? c.civPop, c.color, sx, sy - r * 1.05, Math.max(13, Math.min(21, r * 0.5)));
  }

  // esagoni che il giocatore può prendere: tratteggio
  if (game && game.claimable.size) {
    ctx.setLineDash([Math.max(3, r / 5), Math.max(2, r / 7)]); ctx.strokeStyle = "rgba(255,240,200,0.85)";
    ctx.lineWidth = Math.max(1.2, r / 16);
    for (const w of visible) if (game.claimable.has(w.t.h)) { hexPath(ctx, cam, w.pts, 0.1, w.cx, w.cy); ctx.stroke(); }
    ctx.setLineDash([]);
    // cartellino con il prezzo in ✨: oro se te lo puoi permettere, scuro se no, rosso se è di un rivale
    if (game.costs && r > 12) for (const w of visible) {
      const k = game.costs.get(w.t.h); if (!k) continue;
      const [sx, sy] = cam.toScreen(w.cx, w.cy), fs = Math.max(10, Math.min(15, r * 0.3));
      const txt = `✨${k.c}`; ctx.font = `700 ${fs}px "Barlow Condensed", sans-serif`;
      const tw = ctx.measureText(txt).width + fs * 0.8, th = fs * 1.35, y0 = sy + r * 0.48;
      ctx.beginPath(); ctx.roundRect(sx - tw / 2, y0 - th / 2, tw, th, th / 2);
      ctx.fillStyle = k.ok ? (k.flip ? "#c0392b" : "#e9c46a") : "rgba(20,24,28,0.85)"; ctx.fill();
      ctx.strokeStyle = k.ok ? "#1a1408" : "#6b6352"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = k.ok ? (k.flip ? "#fff" : "#1a1408") : "#cfc6ad"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(txt, sx, y0 + 1);
    }
  }

  if (hover) { hexPath(ctx, cam, hover.pts); ctx.strokeStyle = "rgba(255,255,255,0.8)"; ctx.lineWidth = 2; ctx.stroke(); }
  if (selected) { hexPath(ctx, cam, selected.pts); ctx.strokeStyle = "#ffd76a"; ctx.lineWidth = 3; ctx.stroke(); }
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string) {
  ctx.font = `600 ${size}px "Barlow Condensed", "Source Sans 3", sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,0.8)"; ctx.strokeText(text, x, y);
  ctx.fillStyle = color; ctx.fillText(text, x, y);
}

function banner(ctx: CanvasRenderingContext2D, name: string, pop: number, color: string, x: number, y: number, size: number) {
  ctx.font = `700 ${size}px "Barlow Condensed", "Source Sans 3", sans-serif`;
  const tw = ctx.measureText(name.toUpperCase()).width, h = size * 1.7, pw = h, w = tw + pw + size * 1.2;
  const x0 = x - w / 2, y0 = y - h / 2;
  ctx.save(); ctx.shadowColor = "rgba(0,0,0,0.6)"; ctx.shadowBlur = 6;
  ctx.fillStyle = "#14191d"; roundRect(ctx, x0, y0, w, h, h / 2); ctx.fill(); ctx.restore();
  ctx.fillStyle = color; roundRect(ctx, x0 + 2, y0 + 2, w - 4, h - 4, h / 2 - 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x0 + pw / 2 + 1, y, h / 2 - 3, 0, Math.PI * 2); ctx.fillStyle = "#14191d"; ctx.fill();
  ctx.strokeStyle = "#e9c46a"; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(String(pop), x0 + pw / 2 + 1, y + 1);
  ctx.textAlign = "left"; ctx.fillText(name.toUpperCase(), x0 + pw + size * 0.4, y + 1);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
