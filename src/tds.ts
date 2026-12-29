// Autodesk 3D Studio (.3ds) reader. 3DS is Z-up and stores vertices in scene coordinates.
import { Builder, Raw, texKey, triangulate } from './model';

export function parse3ds(buf: ArrayBuffer): Raw {
  const v = new DataView(buf), u8 = new Uint8Array(buf), b = new Builder();
  if (v.byteLength < 6 || v.getUint16(0, true) !== 0x4d4d) throw new Error('Not a 3DS file.');
  const chunks = (from: number, to: number, fn: (id: number, start: number, end: number) => void) => {
    for (let o = from; o + 6 <= to;) {
      const id = v.getUint16(o, true), len = v.getUint32(o + 2, true);
      if (len < 6) break;
      fn(id, o + 6, Math.min(o + len, to)); o += len;
    }
  };
  const cstr = (o: number, end: number): [string, number] => { let e = o; while (e < end && u8[e]) e++; return [new TextDecoder('latin1').decode(u8.subarray(o, e)), e + 1]; };
  interface Obj { verts: number[][]; uvs: number[][]; faces: number[][]; groups: { mat: string; faces: number[] }[] }
  const mats = new Map<string, number>(), objects: Obj[] = [];
  const material = (s: number, e: number) => {
    let name = '', color: [number, number, number] = [0.75, 0.75, 0.75], texture: string | null = null;
    chunks(s, e, (id, a, z) => {
      if (id === 0xa000) name = cstr(a, z)[0];
      else if (id === 0xa020) {
        let linear = false;
        chunks(a, z, (c, p) => {
          if ((c === 0x0011 || c === 0x0012) && !(linear && c === 0x0012)) { color = [u8[p] / 255, u8[p + 1] / 255, u8[p + 2] / 255]; linear = c === 0x0011; }
          else if (c === 0x0010 && !linear) color = [v.getFloat32(p, true), v.getFloat32(p + 4, true), v.getFloat32(p + 8, true)];
        });
      } else if (id === 0xa200) chunks(a, z, (c, p, q) => { if (c === 0xa300) texture = cstr(p, q)[0]; });
    });
    mats.set(name, b.material({ name: name || 'material', color, texture: texture ? texKey(texture) : null }));
  };
  const mesh = (s: number, e: number) => {
    const o: Obj = { verts: [], uvs: [], faces: [], groups: [] };
    chunks(s, e, (id, a, z) => {
      if (id === 0x4110) { const n = v.getUint16(a, true); for (let i = 0; i < n; i++) { const p = a + 2 + i * 12; o.verts.push([v.getFloat32(p, true), v.getFloat32(p + 4, true), v.getFloat32(p + 8, true)]); } }
      else if (id === 0x4140) { const n = v.getUint16(a, true); for (let i = 0; i < n; i++) { const p = a + 2 + i * 8; o.uvs.push([v.getFloat32(p, true), v.getFloat32(p + 4, true)]); } }
      else if (id === 0x4120) {
        const n = v.getUint16(a, true);
        for (let i = 0; i < n; i++) { const p = a + 2 + i * 8; o.faces.push([v.getUint16(p, true), v.getUint16(p + 2, true), v.getUint16(p + 4, true)]); }
        chunks(a + 2 + n * 8, z, (c, p, q) => {
          if (c !== 0x4130) return;
          const [mat, at] = cstr(p, q), k = v.getUint16(at, true), faces: number[] = [];
          for (let i = 0; i < k; i++) faces.push(v.getUint16(at + 2 + i * 2, true));
          o.groups.push({ mat, faces });
        });
      }
    });
    objects.push(o);
  };
  let master = 1;
  chunks(0, v.byteLength, (id, s, e) => {
    if (id !== 0x4d4d) return;
    chunks(s, e, (id2, s2, e2) => {
      if (id2 !== 0x3d3d) return;
      chunks(s2, e2, (id3, s3, e3) => {
        if (id3 === 0x0100) master = v.getFloat32(s3, true);
        else if (id3 === 0xafff) material(s3, e3);
        else if (id3 === 0x4000) chunks(cstr(s3, e3)[1], e3, (id4, s4, e4) => { if (id4 === 0x4100) mesh(s4, e4); });
      });
    });
  });
  for (const o of objects) {
    const matOf = new Map<number, number>();
    for (const g of o.groups) { const m = mats.get(g.mat); if (m !== undefined) for (const f of g.faces) matOf.set(f, m); }
    o.faces.forEach((f, i) => {
      if (f.some(k => !o.verts[k])) return;
      const pts = f.map(k => o.verts[k]);
      for (const t of triangulate(pts)) b.tri(matOf.get(i) ?? b.fallback(), t.map(k => pts[k]), t.map(k => o.uvs[f[k]] ?? null));
    });
  }
  return {
    format: '3DS', meshes: b.meshes(), materials: b.materials, wanted: [...b.wanted], embedded: new Map(), unit: 1, up: 'Z',
    unitSource: 'assumed metres (3DS has no reliable unit)',
    notes: master !== 1 && master > 0 ? [`The file has a master scale of ${+master.toPrecision(4)}, which is not applied. Check the size.`] : [],
  };
}
