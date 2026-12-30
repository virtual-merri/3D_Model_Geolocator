// "Square to property": turn the building's walls parallel to the lot boundaries and centre it on the lot.
import type { Mesh } from './model';

export type XY = [number, number];
/** A shape described along its own main direction: angle (radians), size along and across it, and centre. */
export interface Box { angle: number; a: number; b: number; centre: XY }

/** Weighted mean direction where directions 90° apart count as the same. */
function mainAngle(dirs: [number, number][] /* angle, weight */): number {
  let c = 0, s = 0, total = 0;
  for (const [t, w] of dirs) { c += w * Math.cos(4 * t); s += w * Math.sin(4 * t); total += w; }
  return Math.hypot(c, s) > total * 1e-6 ? Math.atan2(s, c) / 4 : 0;
}
function box(angle: number, each: (add: (x: number, y: number) => void) => void): Box {
  const c = Math.cos(angle), s = Math.sin(angle), lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  each((x, y) => { const u = x * c + y * s, v = -x * s + y * c; lo[0] = Math.min(lo[0], u); hi[0] = Math.max(hi[0], u); lo[1] = Math.min(lo[1], v); hi[1] = Math.max(hi[1], v); });
  const u = (lo[0] + hi[0]) / 2, v = (lo[1] + hi[1]) / 2;
  return { angle, a: hi[0] - lo[0], b: hi[1] - lo[1], centre: [u * c - v * s, u * s + v * c] };
}
/** Main wall direction and extent of a model, from its near-vertical faces. */
export function modelBox(meshes: Mesh[]): Box {
  const dirs: [number, number][] = [];
  for (const { positions: p } of meshes) for (let i = 0; i + 8 < p.length; i += 9) {
    const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
    if (len > 0 && Math.abs(nz) < 0.3 * len) dirs.push([Math.atan2(ny, nx), len / 2]);
  }
  return box(mainAngle(dirs), add => { for (const { positions: p } of meshes) for (let i = 0; i < p.length; i += 3) add(p[i], p[i + 1]); });
}
/** Main boundary direction and extent of a lot, ring in map metres. */
export function lotBox(ring: XY[]): Box {
  const dirs = ring.map((p, i): [number, number] => { const q = ring[(i + 1) % ring.length]; return [Math.atan2(q[1] - p[1], q[0] - p[0]), Math.hypot(q[0] - p[0], q[1] - p[1])]; });
  // measured from the first corner so large map coordinates keep their precision
  const [x0, y0] = ring[0], b = box(mainAngle(dirs), add => ring.forEach(([x, y]) => add(x - x0, y - y0)));
  return { ...b, centre: [b.centre[0] + x0, b.centre[1] + y0] };
}

export interface Pose { e: number; n: number; rot: number }
const DEG = 180 / Math.PI, turn = (d: number) => ((d % 360) + 360) % 360;
const offset = (m: Box, rot: number, scale: number): XY => { const t = rot / DEG; return [scale * (m.centre[0] * Math.cos(t) - m.centre[1] * Math.sin(t)), scale * (m.centre[0] * Math.sin(t) + m.centre[1] * Math.cos(t))]; };

/** Of the four square positions: the best fit on the lot, then the one nearest the current rotation. */
export function square(m: Box, lot: Box, currentRot: number, scale = 1): Pose {
  const options = [0, 1, 2, 3].map(k => {
    const rot = turn((lot.angle - m.angle) * DEG + k * 90);
    const [a, b] = k % 2 ? [lot.b, lot.a] : [lot.a, lot.b];
    const over = Math.max(0, m.a * scale - a) + Math.max(0, m.b * scale - b);
    const crosswise = (m.a - m.b) * (a - b) < 0 ? 1 : 0;   // long side of the building across the lot's long side
    const away = Math.abs(turn(rot - currentRot + 180) - 180);
    return { rot, over, crosswise, away };
  }).sort((p, q) => (Math.abs(p.over - q.over) > 0.5 ? p.over - q.over : 0) || p.crosswise - q.crosswise || p.away - q.away);
  const rot = options[0].rot, o = offset(m, rot, scale);
  return { rot, e: lot.centre[0] - o[0], n: lot.centre[1] - o[1] };
}
/** A quarter turn about the middle of the building, so it stays where it is. */
export function quarterTurn(m: Box, p: Pose, scale = 1): Pose {
  const a = offset(m, p.rot, scale), rot = turn(p.rot + 90), b = offset(m, rot, scale);
  return { rot, e: p.e + a[0] - b[0], n: p.n + a[1] - b[1] };
}

/** The smallest ring containing the point; rings and point are [lat, lon]. */
export function lotAt(rings: XY[][], lat: number, lon: number): XY[] | null {
  let best: XY[] | null = null, size = Infinity;
  for (const r of rings) {
    let inside = false, area = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      if ((r[i][0] > lat) !== (r[j][0] > lat) && lon < (r[j][1] - r[i][1]) * (lat - r[i][0]) / (r[j][0] - r[i][0]) + r[i][1]) inside = !inside;
      area += (r[j][1] - r[0][1]) * (r[i][0] - r[0][0]) - (r[i][1] - r[0][1]) * (r[j][0] - r[0][0]);
    }
    if (inside && Math.abs(area) < size) { best = r; size = Math.abs(area); }
  }
  return best;
}
