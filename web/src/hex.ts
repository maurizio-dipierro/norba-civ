// Proiezione locale (equirettangolare con correzione cos(lat)) e camera pan/zoom.
const LAT0 = 40.95, K = Math.cos((LAT0 * Math.PI) / 180);
export const project = (lat: number, lon: number): [number, number] => [lon * K * 1000, -lat * 1000];

export class Camera {
  x = 0; y = 0; scale = 1; // world -> screen: (w - x) * scale
  toScreen(wx: number, wy: number): [number, number] { return [(wx - this.x) * this.scale, (wy - this.y) * this.scale]; }
  toWorld(sx: number, sy: number): [number, number] { return [sx / this.scale + this.x, sy / this.scale + this.y]; }
  fit(b: [number, number, number, number], w: number, h: number, pad = 40) {
    const [x0, y0, x1, y1] = b;
    this.scale = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0));
    this.x = (x0 + x1) / 2 - w / 2 / this.scale; this.y = (y0 + y1) / 2 - h / 2 / this.scale;
  }
  zoomAt(sx: number, sy: number, f: number, min = 0.5, max = 60) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = Math.max(min, Math.min(max, this.scale * f));
    this.x = wx - sx / this.scale; this.y = wy - sy / this.scale;
  }
}

export function pointInPoly(px: number, py: number, pts: [number, number][]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// PRNG deterministico per esagono (texture procedurali stabili)
export function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 100000) / 100000; };
}
