import type { MapData, Place, Tile, City } from "./types";
import { TERRAIN_LABEL, WC_LABEL, CROP_COLOR, MONTHS, PHENO_LABEL, ndviColor } from "./lenses";
import { RES_LABEL, DISTRICT, wonderIcon } from "./render";

const Y = [["food", "🌾", "Cibo"], ["prod", "⚙️", "Produzione"], ["gold", "💰", "Oro"],
           ["culture", "🎭", "Cultura"], ["faith", "🕊️", "Fede"]] as const;
const ROAD = ["", "Strada locale", "Strada provinciale", "Strada statale", "Superstrada / SS16"];
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmt = (n: number) => n.toLocaleString("it-IT");

export const yieldRow = (y: Record<string, number>) =>
  `<div class="yields">${Y.map(([k, i, l]) => `<span title="${l}" class="y y-${k}">${i} ${y[k] ?? 0}</span>`).join("")}</div>`;

function placeLink(p: Place) {
  const name = esc(p.name);
  return p.qid ? `<a href="https://www.wikidata.org/wiki/${p.qid}" target="_blank" rel="noopener">${name}</a>` : name;
}

/** Grafico NDVI mensile (SVG inline). */
function ndviChart(v: number[]) {
  const W = 300, H = 92, pl = 26, pb = 16, pt = 6, x = (i: number) => pl + (i * (W - pl - 6)) / 11;
  const y = (n: number) => pt + (1 - Math.max(0, Math.min(0.9, n)) / 0.9) * (H - pt - pb);
  const grid = [0.2, 0.4, 0.6, 0.8].map(g => `<line x1="${pl}" x2="${W - 6}" y1="${y(g)}" y2="${y(g)}" class="g"/><text x="${pl - 4}" y="${y(g) + 3}" text-anchor="end">${g.toFixed(1)}</text>`).join("");
  const pts = v.map((n, i) => `${x(i)},${y(n)}`).join(" ");
  const dots = v.map((n, i) => `<circle cx="${x(i)}" cy="${y(n)}" r="3.2" fill="${ndviColor(n)}"><title>${MONTHS[i]}: ${n.toFixed(2)}</title></circle>`).join("");
  const labels = MONTHS.map((m, i) => `<text x="${x(i)}" y="${H - 3}" text-anchor="middle">${m[0]}</text>`).join("");
  return `<svg class="ndvi" viewBox="0 0 ${W} ${H}" role="img" aria-label="NDVI mensile">${grid}<polyline points="${pts}"/>${dots}${labels}</svg>`;
}

function vegHtml(t: Tile, data: MapData) {
  if (!t.ndvi) return "";
  const ph = Object.entries(t.pheno ?? {}).filter(([k, v]) => k !== "tree" && v >= 0.03).sort((a, b) => b[1] - a[1]);
  return `<h3>Vegetazione · NDVI Sentinel-2 ${data.meta.ndviYear ?? ""}</h3>${ndviChart(t.ndvi)}
    <div class="kv"><span>NDVI medio · estivo</span><b>${(t.ndviMean ?? 0).toFixed(2)} · ${(t.ndviSummer ?? 0).toFixed(2)}${t.fertile ? ' <span class="tag">terra fertile +1 🌾</span>' : ""}</b></div>
    <div class="kv"><span>Umidità estiva (NDMI)</span><b>${(t.ndmiSummer ?? 0).toFixed(2)}</b></div>
    ${ph.length ? `<h3>Firme stagionali</h3>${ph.map(([k, v]) =>
      `<div class="bar"><span>${PHENO_LABEL[k] ?? k}</span><i style="width:${Math.round(Math.min(1, v) * 100)}%"></i><em>${Math.round(v * 100)}%</em></div>`).join("")}` : ""}`;
}

export function tileHtml(t: Tile, data: MapData): string {
  const city = data.cities.find(c => c.istat === t.comune);
  const water = t.terrain === "coast" || t.terrain === "ocean";
  const title = t.city ?? [TERRAIN_LABEL[t.terrain], t.hills && "collinare", t.feature === "woods" && "con bosco",
    t.feature === "lake" && "con lago"].filter(Boolean).join(" ");
  const wonders = data.wonders.filter(w => w.cell === t.h);
  const sites = data.sites.filter(s => s.cell === t.h);
  const district = data.districts.find(d => d.cell === t.h);
  const rows: string[] = [];
  if (city) rows.push(`<div class="kv"><span>Comune</span><b style="color:${city.color}">${esc(city.name)}</b></div>`);
  if (!water) rows.push(`<div class="kv"><span>Quota</span><b>${Math.round(t.elev)} m <small>(${Math.round(t.zmin)}–${Math.round(t.zmax)})</small></b></div>`);
  if (t.resource) rows.push(`<div class="kv"><span>Risorsa</span><b>${RES_LABEL[t.resource] ?? t.resource}</b></div>`);
  if (district) rows.push(`<div class="kv"><span>Distretto</span><b>${DISTRICT[district.kind].icon} ${district.label}</b></div>`);
  if (t.road) rows.push(`<div class="kv"><span>Strada</span><b>${ROAD[t.road]}</b></div>`);
  if (t.rail) rows.push(`<div class="kv"><span>Ferrovia</span><b>${t.station ? "🚉 " + esc(t.station) : "sì"}</b></div>`);
  if (t.lama) rows.push(`<div class="kv"><span>Lama</span><b>${typeof t.lama === "string" ? esc(t.lama) : "corso d'acqua"}</b></div>`);
  if (t.port) rows.push(`<div class="kv"><span>Porto</span><b>⚓ approdo</b></div>`);

  const crops = Object.entries(t.crops ?? {}).sort((a, b) => b[1] - a[1]).filter(([, v]) => v >= 1);
  const cropHtml = crops.length ? `<h3>Colture (stima ISTAT 2020 + NDVI)</h3><table class="crops">${crops.map(([k, v]) =>
    `<tr><td><i style="background:${CROP_COLOR[k]}"></i>${esc(data.cropLabels[k] ?? k)}</td><td>${fmt(Math.round(v))} ha</td></tr>`).join("")}</table>` : "";
  const mass = t.masserie ?? [];
  const massHtml = mass.length ? `<h3>Masserie (${mass.length})</h3>${mass.map(m => {
    const name = m.qid ? `<a href="https://www.wikidata.org/wiki/${m.qid}" target="_blank" rel="noopener">${esc(m.name)}</a>`
      : m.osm ? `<a href="https://www.openstreetmap.org/${m.osm}" target="_blank" rel="noopener">${esc(m.name)}</a>` : esc(m.name);
    const tags = [m.source === "PPTR" && "PPTR", m.protected && "vincolata", m.tourism && "ospitalità"].filter(Boolean)
      .map(x => `<span class="tag">${x}</span>`).join("");
    return `<div class="mass">🏠 ${name}${tags}${m.period ? `<small>${esc(m.period)}</small>` : ""}</div>`;
  }).join("")}` : "";
  const wc = Object.entries(t.wc).sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([k, v]) => `<div class="bar"><span>${WC_LABEL[k] ?? k}</span><i style="width:${Math.round(v * 100)}%"></i><em>${Math.round(v * 100)}%</em></div>`).join("");

  return `
    <h2>${esc(title)}</h2>
    ${yieldRow(t.yields)}
    ${wonders.map(w => `<div class="wonder">${wonderIcon(w)} <div><b>${placeLink(w)}</b><small>Meraviglia ${w.kind === "natural" ? "naturale" : w.kind === "faith" ? "religiosa" : "culturale"}${w.links ? ` · ${w.links} voci Wikipedia` : ""}${w.note ? ` · ${esc(w.note)}` : ""}</small></div></div>`).join("")}
    ${rows.join("")}
    ${massHtml}
    ${cropHtml}
    ${vegHtml(t, data)}
    ${sites.length ? `<h3>Siti</h3><ul>${sites.map(s => `<li>${s.kind === "faith" ? "🕊️" : "🎭"} ${placeLink(s)}</li>`).join("")}</ul>` : ""}
    ${wc && !water ? `<h3>Copertura del suolo</h3>${wc}` : ""}
    ${t.city && city ? cityHtml(city, data) : ""}
    <p class="hex-id">H3 ${t.h}</p>`;
}

export function cityHtml(c: City, data: MapData): string {
  const ds = data.districts.filter(d => d.city === c.name);
  const ws = data.wonders.filter(w => data.tiles.find(t => t.h === w.cell)?.comune === c.istat);
  return `
    <div class="city-card" style="border-color:${c.color}">
      <h3>Città di ${esc(c.name)}</h3>
      <div class="kv"><span>Popolazione Civ</span><b>${c.civPop}</b></div>
      <div class="kv"><span>Residenti</span><b>${fmt(c.residents)} <small>(${c.residentsDate})</small></b></div>
      <div class="kv"><span>Territorio</span><b>${c.tiles} esagoni · ~${fmt(c.areaKm2)} km²</b></div>
      <div class="kv"><span>Masserie</span><b>${c.masserie}</b></div>
      <h3>Rese totali del territorio</h3>${yieldRow(c.totals)}
      <h3>Superficie agricola (ISTAT 2020)</h3>
      <table class="crops">${Object.entries(c.istatCrops).filter(([k]) => k !== "sau").sort((a, b) => b[1] - a[1]).map(([k, v]) =>
        `<tr><td><i style="background:${CROP_COLOR[k]}"></i>${esc(data.cropLabels[k] ?? k)}</td><td>${fmt(v)} ha · ${Math.round(100 * v / c.istatCrops.sau)}%</td></tr>`).join("")}
        <tr><td><b>SAU totale</b></td><td><b>${fmt(c.istatCrops.sau)} ha</b></td></tr></table>
      ${ds.length ? `<h3>Distretti</h3><ul>${ds.map(d => `<li>${DISTRICT[d.kind].icon} ${d.label}</li>`).join("")}</ul>` : ""}
      ${ws.length ? `<h3>Meraviglie</h3><ul>${ws.map(w => `<li>${wonderIcon(w)} ${placeLink(w)}</li>`).join("")}</ul>` : ""}
    </div>`;
}
