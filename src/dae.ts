// COLLADA (.dae) reader: scene graph, units, up axis, diffuse colours and textures.
import { Builder, Raw, texKey, triangulate } from './model';

type M4 = number[]; // row-major
const I4: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a: M4, b: M4): M4 => { const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c]; return o; };
const nums = (e: Element | null | undefined) => (e?.textContent ?? '').trim().split(/\s+/).filter(Boolean).map(Number);
const kids = (e: Element | null | undefined, name?: string) => e ? Array.from(e.children).filter(c => !name || c.localName === name) : [];
const kid = (e: Element | null | undefined, name: string) => kids(e, name)[0] as Element | undefined;
const deep = (e: Element | Document, name: string) => Array.from(e.getElementsByTagNameNS('*', name));

export function parseDae(text: string): Raw {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length || doc.documentElement.localName !== 'COLLADA') throw new Error('Not a valid COLLADA file.');
  const root = doc.documentElement, ids = new Map<string, Element>();
  for (const e of deep(doc, '*')) { const id = e.getAttribute('id'); if (id) ids.set(id, e); }
  const ref = (url: string | null | undefined) => url ? ids.get(url.replace(/^#/, '')) : undefined;

  const asset = kid(root, 'asset'), unitEl = kid(asset, 'unit');
  const unit = +(unitEl?.getAttribute('meter') ?? 1) || 1;
  const up = ((kid(asset, 'up_axis')?.textContent ?? 'Y_UP').trim()[0]) as 'X' | 'Y' | 'Z';
  const toZ = (p: number[]) => up === 'Z' ? p : up === 'Y' ? [p[0], -p[2], p[1]] : [-p[1], -p[2], p[0]];

  const b = new Builder(), matCache = new Map<string, number>(), notes: string[] = [];
  const imagePath = (name: string): string | null => {
    let img = ids.get(name);
    if (!img) return null;
    const init = kid(img, 'init_from'); if (!init) return null;
    const s = (kid(init, 'ref')?.textContent ?? init.textContent ?? '').trim();
    try { return decodeURIComponent(s.replace(/^file:\/*/, '')); } catch { return s; }
  };
  const material = (id: string): number => {
    const hit = matCache.get(id); if (hit !== undefined) return hit;
    const m = ids.get(id), effect = ref(kid(m, 'instance_effect')?.getAttribute('url'));
    let color: [number, number, number] = [0.75, 0.75, 0.75], texture: string | null = null;
    if (effect) {
      const diffuse = deep(effect, 'diffuse')[0];
      const c = nums(kid(diffuse, 'color')); if (c.length >= 3) color = [c[0], c[1], c[2]];
      const tex = kid(diffuse, 'texture')?.getAttribute('texture');
      if (tex) {
        const params = new Map(deep(effect, 'newparam').map(p => [p.getAttribute('sid'), p]));
        let name = tex;
        const sampler = params.get(name);
        if (sampler) {
          const s2 = kid(sampler, 'sampler2D'), src = kid(s2, 'source')?.textContent?.trim();
          const inst = kid(s2, 'instance_image')?.getAttribute('url');
          if (inst) name = inst.replace(/^#/, '');
          else if (src) { const surf = kid(params.get(src), 'surface'); name = kid(surf, 'init_from')?.textContent?.trim() ?? src; }
        }
        const path = imagePath(name); if (path) { texture = texKey(path); color = [1, 1, 1]; }
      }
    }
    const i = b.material({ name: m?.getAttribute('name') || id, color, texture });
    matCache.set(id, i); return i;
  };

  const source = (url: string | null) => {
    const s = ref(url); if (!s) return null;
    const data = nums(kid(s, 'float_array')), acc = kid(kid(s, 'technique_common'), 'accessor');
    return { data, stride: +(acc?.getAttribute('stride') ?? 3), offset: +(acc?.getAttribute('offset') ?? 0) };
  };
  const get = (s: NonNullable<ReturnType<typeof source>>, i: number, n: number) => s.data.slice(s.offset + i * s.stride, s.offset + i * s.stride + n);

  const geometry = (geo: Element, M: M4, binds: Map<string, string>) => {
    const mesh = kid(geo, 'mesh'); if (!mesh) { notes.push('Skipped a non-mesh geometry (spline or convex mesh).'); return; }
    const xf = (p: number[]) => toZ([0, 1, 2].map(r => M[r * 4] * p[0] + M[r * 4 + 1] * p[1] + M[r * 4 + 2] * p[2] + M[r * 4 + 3]));
    for (const prim of kids(mesh)) {
      const kind = prim.localName;
      if (!['triangles', 'polylist', 'polygons', 'trifans', 'tristrips'].includes(kind)) continue;
      let pos: ReturnType<typeof source> = null, uv: ReturnType<typeof source> = null, vo = 0, to = -1, stride = 0, uvSet = Infinity;
      for (const inp of kids(prim, 'input')) {
        const off = +(inp.getAttribute('offset') ?? 0), sem = inp.getAttribute('semantic');
        stride = Math.max(stride, off + 1);
        if (sem === 'VERTEX') { vo = off; const vs = ref(inp.getAttribute('source')); pos = source(kids(vs, 'input').find(i => i.getAttribute('semantic') === 'POSITION')?.getAttribute('source') ?? null); }
        else if (sem === 'TEXCOORD' && +(inp.getAttribute('set') ?? 0) < uvSet) { uvSet = +(inp.getAttribute('set') ?? 0); to = off; uv = source(inp.getAttribute('source')); }
      }
      if (!pos) continue;
      const sym = prim.getAttribute('material'), target = sym ? binds.get(sym) ?? sym : null;
      const mat = target && ids.has(target) ? material(target) : b.fallback();
      const emit = (corners: number[][], fan: boolean) => {
        const pts = corners.map(c => xf(get(pos!, c[vo], 3))), uvs = corners.map(c => uv && to >= 0 ? get(uv, c[to], 2) : null);
        const tris = fan ? corners.slice(2).map((_, i) => [0, i + 1, i + 2]) : triangulate(pts);
        for (const t of tris) b.tri(mat, t.map(k => pts[k]), t.map(k => uvs[k]));
      };
      const split = (p: number[]) => { const o: number[][] = []; for (let i = 0; i + stride <= p.length; i += stride) o.push(p.slice(i, i + stride)); return o; };
      if (kind === 'triangles') { const c = split(nums(kid(prim, 'p'))); for (let i = 0; i + 3 <= c.length; i += 3) emit(c.slice(i, i + 3), false); }
      else if (kind === 'polylist') { const c = split(nums(kid(prim, 'p'))); let at = 0; for (const n of nums(kid(prim, 'vcount'))) { emit(c.slice(at, at + n), false); at += n; } }
      else if (kind === 'polygons') {
        for (const p of kids(prim, 'p')) emit(split(nums(p)), false);
        for (const ph of kids(prim, 'ph')) { notes.push('A polygon with holes was imported without its holes cut out.'); emit(split(nums(kid(ph, 'p'))), false); }
      } else for (const p of kids(prim, 'p')) {
        const c = split(nums(p));
        if (kind === 'trifans') emit(c, true);
        else for (let i = 0; i + 3 <= c.length; i++) emit(i % 2 ? [c[i + 1], c[i], c[i + 2]] : c.slice(i, i + 3), false);
      }
    }
  };

  const local = (node: Element): M4 => {
    let M = I4;
    for (const t of kids(node)) {
      const a = nums(t); let T: M4 | null = null;
      if (t.localName === 'matrix') T = a;
      else if (t.localName === 'translate') T = [1, 0, 0, a[0], 0, 1, 0, a[1], 0, 0, 1, a[2], 0, 0, 0, 1];
      else if (t.localName === 'scale') T = [a[0], 0, 0, 0, 0, a[1], 0, 0, 0, 0, a[2], 0, 0, 0, 0, 1];
      else if (t.localName === 'rotate') {
        const l = Math.hypot(a[0], a[1], a[2]) || 1, x = a[0] / l, y = a[1] / l, z = a[2] / l, r = a[3] * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), k = 1 - c;
        T = [c + x * x * k, x * y * k - z * s, x * z * k + y * s, 0, y * x * k + z * s, c + y * y * k, y * z * k - x * s, 0, z * x * k - y * s, z * y * k + x * s, c + z * z * k, 0, 0, 0, 0, 1];
      }
      if (T) M = mul(M, T);
    }
    return M;
  };
  const visit = (node: Element, parent: M4, depth: number) => {
    if (depth > 64) return;
    const M = mul(parent, local(node));
    for (const c of kids(node)) {
      if (c.localName === 'node') visit(c, M, depth + 1);
      else if (c.localName === 'instance_node') { const n = ref(c.getAttribute('url')); if (n) visit(n, M, depth + 1); }
      else if (c.localName === 'instance_geometry' || c.localName === 'instance_controller') {
        let geo = ref(c.getAttribute('url'));
        if (c.localName === 'instance_controller') geo = ref(kid(geo, 'skin')?.getAttribute('source'));
        const binds = new Map(deep(c, 'instance_material').map(m => [m.getAttribute('symbol')!, m.getAttribute('target')!.replace(/^#/, '')]));
        if (geo) geometry(geo, M, binds);
      }
    }
  };
  const scene = ref(kid(kid(root, 'scene'), 'instance_visual_scene')?.getAttribute('url')) ?? deep(doc, 'visual_scene')[0];
  if (scene) for (const n of kids(scene, 'node')) visit(n, I4, 0);
  else for (const g of deep(doc, 'geometry')) geometry(g, I4, new Map());

  return {
    format: 'DAE', meshes: b.meshes(), materials: b.materials, wanted: [...b.wanted], embedded: new Map(), unit, up,
    unitSource: unitEl ? `from file (${unitEl.getAttribute('name') ?? 'unit'})` : 'assumed metres (file declares no unit)',
    notes: [...new Set(notes)], ...scaleToMetres(unit),
  };
  function scaleToMetres(u: number) {
    if (u === 1) return {};
    const meshes = b.meshes(); for (const m of meshes) for (let i = 0; i < m.positions.length; i++) m.positions[i] *= u;
    return { meshes };
  }
}
