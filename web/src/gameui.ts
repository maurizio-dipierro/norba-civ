// Interfaccia della partita: HTML della barra, delle azioni sull'esagono, della cronaca e dei riepiloghi.
import type { MapData } from "./types";
import {
  type Game, type CityState, type Action, type Advice, MAX_TURNS, WONDER_PRESTIGE, turnLabel, growthNeed, claimOptions,
  canAfford, previewYield, prestige, ranking, hold,
} from "./game";

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
export const humanOf = (g: Game) => g.cities.find(c => c.human)!;

export interface ResumeInfo { auto?: string; bundled?: boolean }

export function chooseHtml(data: MapData, label: (istat: string) => string, resume: ResumeInfo = {}) {
  const cs = [...data.cities].sort((a, b) => (a.name === "Conversano" ? -1 : b.name === "Conversano" ? 1 : b.residents - a.residents));
  return `<div class="modal-card">
    <h2>Contesa tra comuni</h2>
    <p>Scegli il tuo comune. Si parte dal centro: il resto del territorio è libero.
       Ogni turno è una stagione, la partita dura ${MAX_TURNS} turni (10 anni).</p>
    <ul class="rules">
      <li><b>✨ Influenza</b> (da Cultura e popolazione): prendi esagoni liberi accanto ai tuoi, o strappa quelli di confine ai vicini.</li>
      <li><b>💰 Oro</b>: compra subito un esagono (costa di più).</li>
      <li><b>⚙️ Produzione</b>: restaura le masserie, che diventano fortificate e quasi impossibili da strappare.</li>
      <li><b>🌾 Cibo</b>: fa crescere la città; segue le stagioni dell'NDVI reale.</li>
      <li>Vince chi ha più <b>prestigio</b>: esagoni + 2×popolazione + 2×masserie + 3×fortificate + ${WONDER_PRESTIGE}×meraviglie.</li>
    </ul>
    <div class="resume">
      <h3>Riprendi una partita</h3>
      ${resume.auto ? `<button data-resume="auto">▶ Continua: ${esc(resume.auto)}</button>` : ""}
      ${resume.bundled ? `<button data-resume="bundled" class="ghost">Partita salvata: Conversano, Inverno 2028 (turno 8)</button>` : ""}
      <label class="ghost file">Carica da file… <input type="file" accept="application/json,.json" data-file hidden></label>
      <details><summary>Incolla lo stato copiato dalla console</summary>
        <textarea data-paste rows="3" placeholder='{"t":8,"o":[...],"r":[...],"c":[...]}'></textarea>
        <button data-resume="paste" class="ghost">Carica lo stato incollato</button>
      </details>
    </div>
    <h3>Oppure inizia una nuova partita</h3>
    <div class="choose">${cs.map(c => `<button data-istat="${c.istat}" style="--c:${c.color}">
      <b>${c.civPop}</b><span>${esc(c.name)}<small>${esc(label(c.istat))}</small></span></button>`).join("")}</div>
    <button class="ghost" data-close>Solo esplorazione</button>
  </div>`;
}

export function hudHtml(g: Game, data: MapData) {
  const c = humanOf(g), y = previewYield(g, data, c);
  const net = y.food - 2 * c.pop;
  return `<div class="hud-turn"><b>${g.over ? "Partita finita" : turnLabel(g.turn)}</b><small>${g.over ? `${MAX_TURNS} turni giocati` : `turno ${Math.min(g.turn + 1, MAX_TURNS)}/${MAX_TURNS}`}</small></div>
    <div class="hud-res" style="--c:${c.color}">
      <span title="Cibo accumulato / necessario per crescere (variazione a fine stagione)">🌾 ${c.food}/${growthNeed(c.pop)} <em>${net >= 0 ? "+" : ""}${net}</em></span>
      <span title="Produzione">⚙️ ${c.prod} <em>+${y.prod}</em></span>
      <span title="Oro">💰 ${c.gold} <em>+${y.gold}</em></span>
      <span title="Influenza">✨ ${c.infl} <em>+${1 + y.culture + Math.round(y.faith / 2) + Math.floor(c.pop / 2)}</em></span>
    </div>
    <div class="hud-tools">
      <button data-rank title="Classifica e andamento">🏆</button>
      <button data-advice title="Consigliere: mosse migliori e minacce">💡</button>
      <button data-save title="Scarica il salvataggio">💾</button>
    </div>
    ${g.over ? `<button data-results>🏁 Risultati</button>` : `<button data-end>Fine turno ▸</button>`}`;
}

export function scoreHtml(g: Game, data: MapData) {
  return ranking(g).map(r => `<button data-cell="${r.c.cell}" style="--c:${r.c.color}" class="${r.c.human ? "me" : ""}" title="Popolazione ${r.c.pop} · prestigio ${prestige(g, data, r.c).score}">
    <b>${r.c.pop}</b>${esc(r.c.name)}<i>${prestige(g, data, r.c).score}</i></button>`).join("");
}

export function logHtml(g: Game) {
  const items = g.log.slice(-7).reverse();
  return `<h3>Cronaca</h3><ul>${items.map(l => `<li class="${l.istat === g.human ? "me" : ""}"><small>${turnLabel(Math.max(0, l.turn))}</small> ${esc(l.text)}</li>`).join("")}</ul>`;
}

function actLabel(a: Action) {
  if (a.kind === "restore") return `Restaura e fortifica la masseria <b>⚙️ ${a.cost}</b>`;
  const verb = a.flip ? "Strappa l'esagono" : "Prendi l'esagono";
  return a.with === "infl" ? `${verb} <b>✨ ${a.cost}</b>` : `${a.flip ? "Compra l'esagono conteso" : "Compra l'esagono"} <b>💰 ${a.cost}</b>`;
}

/** Sezione "Partita" in cima alla scheda dell'esagono. */
export function tileGameHtml(g: Game, data: MapData, h: string) {
  const c = humanOf(g);
  const o = g.owner.get(h), oc = o ? g.cities.find(x => x.istat === o)! : null;
  const acts = claimOptions(g, data, c, h);
  const t = data.tiles.find(x => x.h === h)!;
  const water = t.terrain === "coast" || t.terrain === "ocean";
  let status = water ? "Mare: non si può possedere" : oc ? `Di <b style="color:${oc.color}">${esc(oc.name)}</b>` : "Terra libera";
  if (oc && !oc.human) status += ` · tenuta ${hold(g, data, h)}`;
  if (g.restored.has(h)) status += " · masseria fortificata";
  if (data.wonders.some(w => w.cell === h)) status += ` · meraviglia (+${WONDER_PRESTIGE} prestigio)`;
  if (o && g.turn - (g.taken.get(h) ?? -99) < 4) status += " · appena conquistato";
  const hint = !acts.length && !water && o !== c.istat
    ? `<small class="hint">Per prenderlo deve confinare con il tuo territorio${oc ? " e non essere attaccato a una città" : ""}.</small>` : "";
  return `<div class="game-box" style="--c:${c.color}">
    <div class="kv"><span>Partita</span><b>${status}</b></div>
    ${acts.map((a, i) => `<button data-act="${i}" ${canAfford(c, a) ? "" : "disabled"}>${actLabel(a)}</button>`).join("")}
    ${t.comune === c.istat && o !== c.istat && !water ? `<small class="hint">Pretesa storica: è terra del tuo comune reale, costa meno.</small>` : ""}
    ${hint}
  </div>`;
}

/** Grafico del prestigio nel tempo (SVG). */
function historyChart(g: Game) {
  const W = 600, H = 220, pl = 34, pb = 22, pt = 10, pr = 8;
  const series = g.cities.map(c => ({ c, v: g.history[c.istat] ?? [] }));
  const n = Math.max(2, ...series.map(s => s.v.length));
  const max = Math.max(10, ...series.flatMap(s => s.v.filter(x => x != null)));
  const x = (i: number) => pl + (i * (W - pl - pr)) / Math.max(1, Math.max(n - 1, MAX_TURNS / 2));
  const y = (v: number) => pt + (1 - v / max) * (H - pt - pb);
  const grid = [0.25, 0.5, 0.75, 1].map(f => `<line x1="${pl}" x2="${W - pr}" y1="${y(max * f)}" y2="${y(max * f)}" class="g"/><text x="${pl - 4}" y="${y(max * f) + 3}" text-anchor="end">${Math.round(max * f)}</text>`).join("");
  const years = Array.from({ length: Math.ceil(n / 4) + 1 }, (_, k) => k * 4).filter(i => i < Math.max(n, MAX_TURNS / 2) + 1)
    .map(i => `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${2026 + i / 4}</text>`).join("");
  const lines = series.map(({ c, v }) => {
    const pts = v.map((val, i) => val == null ? null : `${x(i)},${y(val)}`).filter(Boolean).join(" ");
    const last = v.length - 1;
    return `<polyline points="${pts}" style="stroke:${c.color}" class="${c.human ? "me" : ""}"/>` +
      (last >= 0 && v[last] != null ? `<circle cx="${x(last)}" cy="${y(v[last])}" r="${c.human ? 4.5 : 3}" fill="${c.color}"><title>${esc(c.name)}: ${v[last]}</title></circle>` : "");
  }).join("");
  return `<svg class="hist" viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento del prestigio">${grid}${years}${lines}</svg>`;
}

export function rankingHtml(g: Game, data: MapData) {
  const r = ranking(g);
  const me = r.findIndex(x => x.c.human);
  const gap = me > 0 ? r[me - 1].score - r[me].score : r.length > 1 ? r[0].score - r[1].score : 0;
  return `<div class="modal-card wide">
    <h2>Classifica · ${turnLabel(g.turn)}</h2>
    <p>${me === 0 ? `Sei in testa con <b>${gap}</b> ${gap === 1 ? "punto" : "punti"} di vantaggio su ${esc(r[1].c.name)}.`
        : `Sei ${me + 1}°: ${gap === 1 ? "ti manca <b>1</b> punto" : `ti mancano <b>${gap}</b> punti`} per superare ${esc(r[me - 1].c.name)}.`}</p>
    ${historyChart(g)}
    <table class="rank"><tr><th></th><th>Comune</th><th title="1 punto ciascuno">Esagoni</th><th title="2 punti ciascuno">Pop.</th>
      <th title="2 punti ciascuna">Masserie</th><th title="3 punti ciascuna">Fortif.</th><th title="${WONDER_PRESTIGE} punti ciascuna">Meraviglie</th><th>Prestigio</th><th>Tendenza</th></tr>
    ${r.map((x, i) => { const h = g.history[x.c.istat] ?? []; const prev = h[Math.max(0, h.length - 5)] ?? x.score; const d = x.score - prev;
      return `<tr class="${x.c.human ? "me" : ""}"><td>${i + 1}</td><td><i style="background:${x.c.color}"></i>${esc(x.c.name)}</td>
      <td>${x.hexes}</td><td>${x.c.pop}</td><td>${x.masserie}</td><td>${x.fort}</td><td>${x.wonders}</td><td><b>${x.score}</b></td>
      <td class="${d > 0 ? "up" : d < 0 ? "down" : ""}">${d > 0 ? "▲" : d < 0 ? "▼" : "="} ${d >= 0 ? "+" : ""}${d} <small>/anno</small></td></tr>`; }).join("")}</table>
    <button class="ghost" data-close>Chiudi</button>
  </div>`;
}

export function adviceHtml(list: Advice[]) {
  const icon = { claim: "🧭", flip: "⚔️", restore: "🏰", threat: "⚠️", growth: "🌾" } as const;
  return `<div class="modal-card">
    <h2>💡 Il consigliere</h2>
    <p>Le mosse che renderebbero di più adesso, e cosa rischi ai confini. Clicca una voce per andare sulla mappa.</p>
    <ul class="advice">${list.map(a => `<li class="${a.kind}"${a.h ? ` data-goto="${a.h}"` : ""}>
      <span>${icon[a.kind]}</span><div>${esc(a.text)}${a.cost ? `<small>${esc(a.cost)}</small>` : ""}</div></li>`).join("")}</ul>
    <button class="ghost" data-close>Chiudi</button>
  </div>`;
}

export interface TurnReport { from: string; to: string; lines: { good: boolean; text: string; h?: string }[]; rankFrom: number; rankTo: number }
export function reportHtml(r: TurnReport) {
  const move = r.rankTo < r.rankFrom ? `▲ sali al ${r.rankTo}° posto` : r.rankTo > r.rankFrom ? `▼ scendi al ${r.rankTo}° posto` : `resti ${r.rankTo}°`;
  return `<div class="report"><b>${esc(r.to)}</b> <span class="${r.rankTo < r.rankFrom ? "up" : r.rankTo > r.rankFrom ? "down" : ""}">${move}</span>
    <ul>${r.lines.slice(0, 6).map(l => `<li class="${l.good ? "good" : "bad"}"${l.h ? ` data-goto="${l.h}"` : ""}>${l.good ? "✔" : "✖"} ${esc(l.text)}</li>`).join("")}</ul></div>`;
}

export function endHtml(g: Game, data: MapData) {
  const r = ranking(g);
  const me = r.findIndex(x => x.c.human) + 1;
  return `<div class="modal-card">
    <h2>${r[0].c.human ? "Vittoria!" : `Vince ${esc(r[0].c.name)}`}</h2>
    <p>Sei arrivato ${me}° su 8.</p>
    ${historyChart(g)}
    <table class="rank"><tr><th></th><th>Comune</th><th>Esagoni</th><th>Pop.</th><th>Masserie</th><th>Fortif.</th><th>Meraviglie</th><th>Prestigio</th></tr>
    ${r.map((x, i) => `<tr class="${x.c.human ? "me" : ""}"><td>${i + 1}</td><td><i style="background:${x.c.color}"></i>${esc(x.c.name)}</td>
      <td>${x.hexes}</td><td>${x.c.pop}</td><td>${x.masserie}</td><td>${x.fort}</td><td>${x.wonders}</td><td><b>${x.score}</b></td></tr>`).join("")}</table>
    <button data-restart>Nuova partita</button> <button class="ghost" data-close>Guarda la mappa</button>
  </div>`;
}

export type { CityState };
