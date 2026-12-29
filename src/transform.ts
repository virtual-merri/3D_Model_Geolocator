import { M3, V3, Quat, mv, mm, rotZ, quatToMat, jacobi } from './math';
export type Up = '+Y' | '-Y' | '+Z' | '-Z' | 'custom';
/** Proper rotations taking the model's up axis to +Z. */
export const UP_MATRIX: Record<string, M3> = {
  '+Z': [1, 0, 0, 0, 1, 0, 0, 0, 1],
  '-Z': [1, 0, 0, 0, -1, 0, 0, 0, -1],
  '+Y': [1, 0, 0, 0, 0, -1, 0, 1, 0],
  '-Y': [1, 0, 0, 0, 0, 1, 0, -1, 0],
};
/** Level matrix from three ground points (their normal, oriented towards `hint`, becomes +Z). */
export function levelFromPoints(a: number[], b: number[], c: number[], hint: number[]): M3 | null {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const len = Math.hypot(...n); if (len < 1e-3 * Math.hypot(...u) * Math.hypot(...v) || !len) return null;
  n = n.map(x => x / len);
  if (n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0) n = n.map(x => -x);
  const ref = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], d = ref[0] * n[0] + ref[1] * n[1] + ref[2] * n[2];
  let ex = ref.map((x, i) => x - d * n[i]); const l = Math.hypot(...ex); ex = ex.map(x => x / l);
  const ey = [n[1] * ex[2] - n[2] * ex[1], n[2] * ex[0] - n[0] * ex[2], n[0] * ex[1] - n[1] * ex[0]];
  return [...ex, ...ey, ...n];
}

export interface SolvePoint { id: string; local: V3; e: number; n: number; h: number | null; role: 'control' | 'check' }
export interface Settings {
  mode: '2d' | '3d';
  level: M3;                     // model -> Z-up
  lockScale: boolean;
  vertical: 'points' | 'ground' | 'none';
  groundElevation: number | null;
  groundLocalZ: number;          // ground level in the levelled model frame
  verticalOffset: number;
  nudgeE: number; nudgeN: number; nudgeRot: number;
  tolerance: number;             // metres
}
export interface Residual { id: string; role: string; dE: number; dN: number; dZ: number | null; h: number }
export interface Solution {
  scale: number; freeScale: number; R: M3; t: V3;
  heading: number;               // degrees, CCW rotation of the levelled model
  residuals: Residual[];
  rmsControl: number; rmsCheck: number | null; rmsZ: number | null;
  status: 'good' | 'weak' | 'bad';
  messages: string[];
  heightSource: string;
}
const rms = (a: number[]) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
const mean = (a: number[][]) => a[0].map((_, i) => a.reduce((s, p) => s + p[i], 0) / a.length);

function fit2d(P: number[][], Q: number[][], lock: boolean) {
  const pm = mean(P), qm = mean(Q); let a = 0, b = 0, pp = 0;
  for (let i = 0; i < P.length; i++) {
    const px = P[i][0] - pm[0], py = P[i][1] - pm[1], qx = Q[i][0] - qm[0], qy = Q[i][1] - qm[1];
    a += px * qx + py * qy; b += px * qy - py * qx; pp += px * px + py * py;
  }
  const theta = Math.atan2(b, a), free = Math.hypot(a, b) / pp, s = lock ? 1 : free, c = Math.cos(theta), sn = Math.sin(theta);
  const t = [qm[0] - s * (c * pm[0] - sn * pm[1]), qm[1] - s * (sn * pm[0] + c * pm[1])];
  const res = P.map((p, i) => Math.hypot(s * (c * p[0] - sn * p[1]) + t[0] - Q[i][0], s * (sn * p[0] + c * p[1]) + t[1] - Q[i][1]));
  return { theta, s, free, t, rms: rms(res) };
}
function fit3d(P: number[][], Q: number[][], lock: boolean) {
  const pm = mean(P), qm = mean(Q), S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; let pp = 0;
  P.forEach((p, k) => { for (let i = 0; i < 3; i++) { pp += (p[i] - pm[i]) ** 2; for (let j = 0; j < 3; j++) S[i][j] += (p[i] - pm[i]) * (Q[k][j] - qm[j]); } });
  const [[xx, xy, xz], [yx, yy, yz], [zx, zy, zz]] = S;
  const { values, vectors } = jacobi([
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, -xx + yy - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, -xx - yy + zz]]);
  const k = values.indexOf(Math.max(...values));
  const R = quatToMat(vectors.map(r => r[k]) as Quat), free = values[k] / pp, s = lock ? 1 : free;
  const rp = mv(R, pm);
  return { R, s, free, t: [qm[0] - s * rp[0], qm[1] - s * rp[1], qm[2] - s * rp[2]] as V3 };
}
/** ratio of minor to major spread of horizontal points: 0 = collinear */
function spread(P: number[][]) {
  const m = mean(P); let a = 0, b = 0, c = 0;
  for (const p of P) { const x = p[0] - m[0], y = p[1] - m[1]; a += x * x; b += x * y; c += y * y; }
  const d = Math.hypot((a - c) / 2, b), l1 = (a + c) / 2 + d, l2 = (a + c) / 2 - d;
  return l1 > 0 ? Math.sqrt(Math.max(0, l2) / l1) : 0;
}

export function solve(points: SolvePoint[], cfg: Settings, extent = 0): Solution | { error: string } {
  const ctl = points.filter(p => p.role === 'control');
  if (ctl.length < 2) return { error: 'At least two matched control points are needed.' };
  const L = ctl.map(p => mv(cfg.level, p.local));
  const Q = ctl.map(p => [p.e, p.n]);
  let base = 0; for (const p of L) for (const q of L) base = Math.max(base, Math.hypot(p[0] - q[0], p[1] - q[1]));
  if (base < 0.5) return { error: 'Control points are less than 0.5 m apart horizontally. Pick points further apart.' };
  if (Math.max(...Q.map(q => Math.hypot(q[0] - Q[0][0], q[1] - Q[0][1]))) < 0.5) return { error: 'The map locations are effectively identical.' };

  const messages: string[] = []; let status: Solution['status'] = 'good';
  const warn = (m: string, s: 'weak' | 'bad' = 'weak') => { messages.push(m); if (status !== 'bad') status = s; };
  let scale: number, freeScale: number, R: M3, t: V3, heightSource = '';
  if (cfg.mode === '3d') {
    if (ctl.length < 3 || ctl.some(p => p.h === null)) return { error: 'Full 3D mode needs three or more control points, each with a height.' };
    const P = ctl.map(p => p.local as number[]), f = fit3d(P, ctl.map(p => [p.e, p.n, p.h!]), cfg.lockScale);
    ({ R, t } = f); scale = f.s; freeScale = f.free; heightSource = '3D least-squares fit to control heights';
  } else {
    const f = fit2d(L, Q, cfg.lockScale);
    scale = f.s; freeScale = f.free; R = mm(rotZ(f.theta), cfg.level);
    let dz = 0;
    const withH = ctl.map((p, i) => [p, L[i]] as const).filter(([p]) => p.h !== null);
    if (cfg.vertical === 'points') {
      if (withH.length) { dz = withH.reduce((s, [p, l]) => s + p.h! - f.s * l[2], 0) / withH.length; heightSource = `mean of ${withH.length} control point height(s)`; }
      else { heightSource = 'NOT SET (no control point has a height)'; warn('No elevation: no control point has a height, so heights are model heights plus the vertical offset.'); }
    } else if (cfg.vertical === 'ground') {
      if (cfg.groundElevation !== null) { dz = cfg.groundElevation - f.s * cfg.groundLocalZ; heightSource = `known ground elevation ${cfg.groundElevation} m`; }
      else { heightSource = 'NOT SET (ground elevation empty)'; warn('Ground elevation has not been entered.'); }
    } else heightSource = 'manual vertical offset only';
    t = [f.t[0], f.t[1], dz];
    if (ctl.length >= 3) {
      const mirrored = fit2d(L.map(p => [p[0], -p[1]]), Q, cfg.lockScale);
      if (mirrored.rms < 0.5 * f.rms && f.rms > cfg.tolerance) warn('The points fit far better as a mirror image. The up axis is probably wrong, or two points are swapped.', 'bad');
    }
  }
  // Manual adjustments, rotating about the control-point centroid.
  const c = mean(ctl.map(p => mv(R, p.local).map((v, i) => v * scale + t[i])));
  const Rn = rotZ(cfg.nudgeRot * Math.PI / 180), rel = mv(Rn, [t[0] - c[0], t[1] - c[1], t[2] - c[2]]);
  R = mm(Rn, R);
  t = [c[0] + rel[0] + cfg.nudgeE, c[1] + rel[1] + cfg.nudgeN, c[2] + rel[2] + cfg.verticalOffset];

  const residuals: Residual[] = points.map(p => {
    const w = mv(R, p.local).map((v, i) => v * scale + t[i]);
    const dE = w[0] - p.e, dN = w[1] - p.n;
    return { id: p.id, role: p.role, dE, dN, dZ: p.h === null ? null : w[2] - p.h, h: Math.hypot(dE, dN) };
  });
  const rc = residuals.filter(r => r.role === 'control'), rk = residuals.filter(r => r.role === 'check');
  const zs = residuals.filter(r => r.dZ !== null).map(r => r.dZ!);

  if (ctl.length === 2) warn('Only two control points: the minimum. Residuals cannot reveal a mistake. Add a third, off the line between them.');
  else if (spread(L) < 0.15) warn('Control points are nearly in a straight line. Add a point well away from that line.');
  if (extent > 0 && base < extent * 0.3) warn(`Control points span ${base.toFixed(1)} m of a scene about ${extent.toFixed(0)} m across. Spread them out.`);
  const bad = residuals.filter(r => r.h > cfg.tolerance);
  if (bad.length) warn(`Residual above ${cfg.tolerance} m at ${bad.map(r => r.id).join(', ')}. Points contradict each other; re-pick them.`, 'bad');
  if (Math.abs(freeScale - 1) > 0.03) warn(`Best-fit scale is ${freeScale.toFixed(4)}. LiDAR-scaled captures should be near 1; check the picks.`);
  if (zs.some(z => Math.abs(z) > cfg.tolerance)) warn('Vertical residuals exceed the tolerance. Check the heights or the up axis.', 'bad');

  return {
    scale, freeScale, R, t, residuals, status, messages, heightSource,
    heading: Math.atan2(mm(R, [cfg.level[0], cfg.level[3], cfg.level[6], cfg.level[1], cfg.level[4], cfg.level[7], cfg.level[2], cfg.level[5], cfg.level[8]])[3], mm(R, [cfg.level[0], cfg.level[3], cfg.level[6], cfg.level[1], cfg.level[4], cfg.level[7], cfg.level[2], cfg.level[5], cfg.level[8]])[0]) * 180 / Math.PI,
    rmsControl: rms(rc.map(r => r.h)), rmsCheck: rk.length ? rms(rk.map(r => r.h)) : null, rmsZ: zs.length ? rms(zs) : null,
  };
}
