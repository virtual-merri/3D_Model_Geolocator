// Common in-memory form of an imported building model: triangle soup, Z up, metres.
export interface Material { name: string; color: [number, number, number]; texture: string | null } // texture = key in Model.textures
export interface Mesh { material: number; positions: Float64Array; uvs: Float32Array | null }     // 9 / 6 numbers per triangle
export interface Raw {
  format: 'FBX' | '3DS' | 'DAE';
  meshes: Mesh[];
  materials: Material[];
  wanted: string[];                       // texture file names referenced by the model
  embedded: Map<string, Uint8Array>;      // textures stored inside the file
  unit: number;                           // metres per file unit, as declared by the file
  unitSource: string;
  up: 'Y' | 'Z' | 'X';                    // already applied to the positions
  notes: string[];
}
export const baseName = (p: string) => p.replace(/\\/g, '/').split('/').pop()!.trim();
export const texKey = (p: string) => baseName(p).toLowerCase();

/** Collects triangles per material. Points are in file space; `map` takes them to Z-up. */
export class Builder {
  private parts = new Map<number, { p: number[]; t: number[]; uv: boolean }>();
  materials: Material[] = [];
  wanted = new Set<string>();
  material(m: Material): number { this.materials.push(m); if (m.texture) this.wanted.add(m.texture); return this.materials.length - 1; }
  fallback(): number {
    const i = this.materials.findIndex(m => m.name === 'default');
    return i >= 0 ? i : this.material({ name: 'default', color: [0.75, 0.75, 0.75], texture: null });
  }
  tri(mat: number, pts: number[][], uvs: (number[] | null)[]) {
    let b = this.parts.get(mat); if (!b) this.parts.set(mat, b = { p: [], t: [], uv: false });
    for (let i = 0; i < 3; i++) {
      b.p.push(pts[i][0], pts[i][1], pts[i][2]);
      const u = uvs[i]; if (u) b.uv = true; b.t.push(u ? u[0] : 0, u ? u[1] : 0);
    }
  }
  meshes(): Mesh[] { return [...this.parts].map(([material, b]) => ({ material, positions: Float64Array.from(b.p), uvs: b.uv ? Float32Array.from(b.t) : null })); }
}

/** Ear clipping for a planar polygon; returns index triples into `pts`. */
export function triangulate(pts: number[][]): [number, number, number][] {
  const n = pts.length; if (n < 3) return []; if (n === 3) return [[0, 1, 2]];
  let nx = 0, ny = 0, nz = 0; // Newell normal
  for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  const [u, v, s] = az >= ax && az >= ay ? [0, 1, Math.sign(nz)] : ax >= ay ? [1, 2, Math.sign(nx)] : [2, 0, Math.sign(ny)];
  const idx = pts.map((_, i) => i), out: [number, number, number][] = [];
  const cross = (a: number, b: number, c: number) => ((pts[b][u] - pts[a][u]) * (pts[c][v] - pts[a][v]) - (pts[b][v] - pts[a][v]) * (pts[c][u] - pts[a][u])) * (s || 1);
  while (idx.length > 3) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross(a, b, c) <= 0) continue;
      if (idx.some(p => p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0)) continue;
      out.push([a, b, c]); idx.splice(i, 1); clipped = true; break;
    }
    if (!clipped) break; // degenerate: fan the remainder
  }
  for (let i = 1; i + 1 < idx.length; i++) out.push([idx[0], idx[i], idx[i + 1]]);
  return out;
}

export interface Model {
  name: string; format: Raw['format'];
  meshes: Mesh[];                 // positions relative to the anchor (footprint centre, lowest point)
  materials: Material[];
  textures: Map<string, Uint8Array>;
  missing: string[];
  origin: [number, number, number]; // anchor in the file's own coordinates (metres, Z up)
  size: [number, number, number];
  triangles: number;
  unit: number; unitSource: string;
  georeferenced: boolean;         // file coordinates already look like MGA/UTM
  notes: string[];
}
export interface Adjust { unit: number | null; up: 'asis' | 'y2z' | 'z2y' | 'flip'; mirror: boolean }
const TURN: Record<Adjust['up'], (x: number, y: number, z: number) => [number, number, number]> = {
  asis: (x, y, z) => [x, y, z], y2z: (x, y, z) => [x, -z, y], z2y: (x, y, z) => [x, z, -y], flip: (x, y, z) => [x, -y, -z],
};

export function finish(name: string, raw: Raw, files: Map<string, Uint8Array>, adj: Adjust): Model {
  const unit = adj.unit ?? raw.unit, f = unit / raw.unit, turn = TURN[adj.up];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const meshes = raw.meshes.map(m => {
    const p = new Float64Array(m.positions.length);
    for (let i = 0; i < p.length; i += 3) {
      const q = turn(m.positions[i] * f * (adj.mirror ? -1 : 1), m.positions[i + 1] * f, m.positions[i + 2] * f);
      for (let k = 0; k < 3; k++) { p[i + k] = q[k]; if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; }
    }
    return { material: m.material, positions: p, uvs: m.uvs };
  });
  if (!meshes.length || !isFinite(lo[0])) throw new Error('No triangles were found in the model.');
  const origin: [number, number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]];
  let triangles = 0;
  for (const m of meshes) { triangles += m.positions.length / 9; for (let i = 0; i < m.positions.length; i++) m.positions[i] -= origin[i % 3]; }
  const textures = new Map<string, Uint8Array>(), missing: string[] = [];
  for (const w of raw.wanted) { const k = texKey(w), d = raw.embedded.get(k) ?? files.get(k); if (d) textures.set(k, d); else missing.push(baseName(w)); }
  const materials = raw.materials.map(m => ({ ...m, texture: m.texture && textures.has(texKey(m.texture)) ? texKey(m.texture) : null }));
  return {
    name, format: raw.format, meshes, materials, textures, missing, origin,
    size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], triangles, unit, unitSource: adj.unit === null ? raw.unitSource : 'set by you',
    georeferenced: origin[0] > 100000 && origin[0] < 900000 && origin[1] > 1000000 && origin[1] < 10000000,
    notes: raw.notes,
  };
}

/** Where the model sits: anchor position in grid coordinates, rotation CCW from grid east. */
export interface Placement { e: number; n: number; z: number; rot: number; scale: number }
export function toWorld(p: Placement) {
  const t = p.rot * Math.PI / 180, c = Math.cos(t) * p.scale, s = Math.sin(t) * p.scale;
  return (x: number, y: number, z: number): [number, number, number] => [p.e + c * x - s * y, p.n + s * x + c * y, p.z + p.scale * z];
}
