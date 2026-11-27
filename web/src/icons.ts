// Icone vettoriali disegnate su canvas (nessuna dipendenza da font emoji).
type C = CanvasRenderingContext2D;

const circle = (ctx: C, x: number, y: number, r: number, fill: string, stroke?: string, lw = 1) => {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
};
const leaf = (ctx: C, x: number, y: number, s: number, rot: number, color = "#5f9e3a") => {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
  ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.42, 0, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.restore();
};

const GLYPH: Record<string, (ctx: C, s: number) => void> = {
  olive: (ctx, s) => {
    leaf(ctx, -s * 0.25, -s * 0.35, s * 0.42, -0.6, "#8fb36a");
    leaf(ctx, s * 0.3, -s * 0.3, s * 0.38, 0.5, "#8fb36a");
    ctx.beginPath(); ctx.ellipse(-s * 0.2, s * 0.15, s * 0.28, s * 0.36, 0.3, 0, Math.PI * 2); ctx.fillStyle = "#3f5a1c"; ctx.fill();
    ctx.beginPath(); ctx.ellipse(s * 0.25, s * 0.2, s * 0.26, s * 0.34, -0.3, 0, Math.PI * 2); ctx.fillStyle = "#56751f"; ctx.fill();
    circle(ctx, -s * 0.28, s * 0.02, s * 0.07, "rgba(255,255,255,0.5)");
  },
  cherry: (ctx, s) => {
    ctx.strokeStyle = "#4a7a2a"; ctx.lineWidth = Math.max(1, s * 0.09);
    ctx.beginPath(); ctx.moveTo(-s * 0.3, s * 0.15); ctx.quadraticCurveTo(-s * 0.1, -s * 0.4, s * 0.15, -s * 0.55);
    ctx.moveTo(s * 0.3, s * 0.2); ctx.quadraticCurveTo(s * 0.25, -s * 0.2, s * 0.15, -s * 0.55); ctx.stroke();
    leaf(ctx, s * 0.38, -s * 0.5, s * 0.25, 0.4);
    circle(ctx, -s * 0.3, s * 0.3, s * 0.3, "#c0182c"); circle(ctx, s * 0.3, s * 0.35, s * 0.3, "#a3121f");
    circle(ctx, -s * 0.38, s * 0.2, s * 0.08, "rgba(255,255,255,0.6)");
  },
  grapes: (ctx, s) => {
    leaf(ctx, s * 0.15, -s * 0.55, s * 0.3, 0.3);
    const pts = [[-0.3, -0.25], [0, -0.25], [0.3, -0.25], [-0.15, 0.05], [0.15, 0.05], [0, 0.35]];
    for (const [x, y] of pts) circle(ctx, x * s, y * s, s * 0.17, "#6c2d91", "#3b1450", 1);
  },
  veg: (ctx, s) => {
    ctx.save(); ctx.rotate(0.5);
    ctx.beginPath(); ctx.moveTo(-s * 0.2, -s * 0.35); ctx.lineTo(s * 0.2, -s * 0.35); ctx.lineTo(0, s * 0.6); ctx.closePath();
    ctx.fillStyle = "#ec7a1c"; ctx.fill();
    for (const a of [-0.5, 0, 0.5]) leaf(ctx, a * s * 0.3, -s * 0.55, s * 0.22, Math.PI / 2 + a, "#4e9a2a");
    ctx.restore();
  },
  wheat: (ctx, s) => {
    ctx.strokeStyle = "#d9b44a"; ctx.lineWidth = Math.max(1, s * 0.08);
    ctx.beginPath(); ctx.moveTo(0, s * 0.65); ctx.lineTo(0, -s * 0.55); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const y = -s * 0.45 + i * s * 0.25;
      leaf(ctx, -s * 0.15, y, s * 0.17, -0.7, "#f0cf5a"); leaf(ctx, s * 0.15, y, s * 0.17, 0.7, "#f0cf5a");
    }
  },
  cattle: (ctx, s) => {
    ctx.strokeStyle = "#e8e0c8"; ctx.lineWidth = Math.max(1, s * 0.12);
    ctx.beginPath(); ctx.moveTo(-s * 0.35, -s * 0.3); ctx.quadraticCurveTo(-s * 0.55, -s * 0.6, -s * 0.3, -s * 0.65);
    ctx.moveTo(s * 0.35, -s * 0.3); ctx.quadraticCurveTo(s * 0.55, -s * 0.6, s * 0.3, -s * 0.65); ctx.stroke();
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.38, s * 0.48, 0, 0, Math.PI * 2); ctx.fillStyle = "#f4efe3"; ctx.fill();
    circle(ctx, -s * 0.12, -s * 0.15, s * 0.12, "#2b2b2b");
    ctx.beginPath(); ctx.ellipse(0, s * 0.3, s * 0.27, s * 0.17, 0, 0, Math.PI * 2); ctx.fillStyle = "#e9a9a0"; ctx.fill();
  },
  stone: (ctx, s) => {
    ctx.fillStyle = "#9a958a"; ctx.strokeStyle = "#55524b"; ctx.lineWidth = 1;
    for (const [x, y, k] of [[-0.25, 0.15, 0.4], [0.25, 0.2, 0.35], [0, -0.2, 0.38]]) {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + k; ctx.lineTo(x * s + Math.cos(a) * s * k * 0.8, y * s + Math.sin(a) * s * k * 0.65); }
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
  },
  fish: (ctx, s) => {
    ctx.beginPath(); ctx.ellipse(-s * 0.1, 0, s * 0.45, s * 0.25, 0, 0, Math.PI * 2); ctx.fillStyle = "#9fc7dc"; ctx.fill();
    ctx.beginPath(); ctx.moveTo(s * 0.3, 0); ctx.lineTo(s * 0.65, -s * 0.25); ctx.lineTo(s * 0.65, s * 0.25); ctx.closePath(); ctx.fill();
    circle(ctx, -s * 0.35, -s * 0.05, s * 0.06, "#123");
  },
};

export function resourceIcon(ctx: C, kind: string, x: number, y: number, r: number) {
  circle(ctx, x, y, r, "rgba(18,26,30,0.85)", "#d9c38a", Math.max(1.2, r / 8));
  ctx.save(); ctx.translate(x, y); (GLYPH[kind] ?? (() => {}))(ctx, r * 0.75); ctx.restore();
}

/** Masseria pugliese: corpo basso a tetto piano con torretta; bordo oro se storica (PPTR/Wikidata). */
export function masseriaIcon(ctx: C, x: number, y: number, s: number, historic: boolean, count = 1, fortified?: string) {
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(-s * 0.95, s * 0.45, s * 1.9, s * 0.18);
  ctx.fillStyle = "#f3ede0"; ctx.strokeStyle = historic ? "#e9c46a" : "#5b5246"; ctx.lineWidth = Math.max(1, s / 6);
  ctx.beginPath(); ctx.rect(-s * 0.9, -s * 0.1, s * 1.8, s * 0.6); ctx.rect(-s * 0.35, -s * 0.65, s * 0.7, s * 0.6);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#3a332b";
  ctx.fillRect(-s * 0.1, s * 0.15, s * 0.22, s * 0.35); // portone
  ctx.fillRect(-s * 0.12, -s * 0.45, s * 0.12, s * 0.15); ctx.fillRect(s * 0.08, -s * 0.45, s * 0.12, s * 0.15);
  if (fortified) { // masseria fortificata: merli sulla torretta e stendardo del comune
    ctx.fillStyle = "#f3ede0"; ctx.strokeStyle = "#e9c46a"; ctx.lineWidth = Math.max(1, s / 6);
    for (const dx of [-0.35, -0.08, 0.19]) { ctx.fillRect(dx * s, -s * 0.85, s * 0.16, s * 0.2); ctx.strokeRect(dx * s, -s * 0.85, s * 0.16, s * 0.2); }
    ctx.strokeStyle = "#3a332b"; ctx.beginPath(); ctx.moveTo(s * 0.45, -s * 0.6); ctx.lineTo(s * 0.45, -s * 1.5); ctx.stroke();
    ctx.fillStyle = fortified; ctx.beginPath(); ctx.moveTo(s * 0.45, -s * 1.5); ctx.lineTo(s * 1.15, -s * 1.3); ctx.lineTo(s * 0.45, -s * 1.1); ctx.closePath(); ctx.fill();
  }
  if (count > 1) {
    circle(ctx, s * 0.95, -s * 0.55, s * 0.42, "#8b2d1a", "#e9c46a", 1);
    ctx.fillStyle = "#fff"; ctx.font = `700 ${s * 0.6}px sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(count), s * 0.95, -s * 0.52);
  }
  ctx.restore();
}
