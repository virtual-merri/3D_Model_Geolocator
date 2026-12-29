// Autodesk FBX reader (binary 7.x and ASCII): meshes, node transforms, units, axes, diffuse materials and textures.
import { Builder, Raw, texKey, triangulate } from './model';

interface Node { name: string; props: any[]; kids: Node[] }
const child = (n: Node | undefined, name: string) => n?.kids.find(k => k.name === name);
const all = (n: Node | undefined, name: string) => n?.kids.filter(k => k.name === name) ?? [];
const arr = (n: Node | undefined): ArrayLike<number> => {
  if (!n) return [];
  const a = child(n, 'a'); // ASCII arrays are "*count { a: ... }"
  if (a) return a.props as number[];
  return n.props.length === 1 && typeof n.props[0] === 'object' ? n.props[0] : n.props;
};
const str = (n: Node | undefined): string => String(n?.props[0] ?? '');

async function inflate(data: Uint8Array): Promise<ArrayBuffer> {
  const s = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Response(s).arrayBuffer();
}

async function parseBinary(buf: ArrayBuffer): Promise<Node[]> {
  const v = new DataView(buf), u8 = new Uint8Array(buf), dec = new TextDecoder();
  const version = v.getUint32(23, true), wide = version >= 7500, head = wide ? 25 : 13;
  const num = (o: number) => wide ? Number(v.getBigUint64(o, true)) : v.getUint32(o, true);
  async function read(o: number): Promise<[Node | null, number]> {
    const end = num(o), count = num(o + (wide ? 8 : 4)), nameLen = u8[o + head - 1];
    if (end === 0) return [null, o + head];
    if (end > buf.byteLength || end <= o) throw new Error('The FBX file is truncated or damaged.');
    let p = o + head; const node: Node = { name: dec.decode(u8.subarray(p, p + nameLen)), props: [], kids: [] }; p += nameLen;
    for (let i = 0; i < count; i++) {
      const t = String.fromCharCode(u8[p++]);
      if (t === 'Y') { node.props.push(v.getInt16(p, true)); p += 2; }
      else if (t === 'C') { node.props.push(u8[p] !== 0); p += 1; }
      else if (t === 'I') { node.props.push(v.getInt32(p, true)); p += 4; }
      else if (t === 'F') { node.props.push(v.getFloat32(p, true)); p += 4; }
      else if (t === 'D') { node.props.push(v.getFloat64(p, true)); p += 8; }
      else if (t === 'L') { node.props.push(Number(v.getBigInt64(p, true))); p += 8; }
      else if (t === 'S' || t === 'R') {
        const n = v.getUint32(p, true); p += 4;
        const bytes = u8.subarray(p, p + n); p += n;
        node.props.push(t === 'S' ? dec.decode(bytes) : bytes);
      } else if ('fdlib'.includes(t)) {
        const n = v.getUint32(p, true), enc = v.getUint32(p + 4, true), len = v.getUint32(p + 8, true); p += 12;
        const raw = u8.subarray(p, p + len); p += len;
        const data = enc ? await inflate(raw) : raw.slice().buffer;
        const view = new DataView(data), size = t === 'd' || t === 'l' ? 8 : t === 'b' ? 1 : 4, out = new Float64Array(n);
        for (let k = 0; k < n; k++) out[k] = t === 'd' ? view.getFloat64(k * size, true) : t === 'f' ? view.getFloat32(k * size, true)
          : t === 'i' ? view.getInt32(k * size, true) : t === 'l' ? Number(view.getBigInt64(k * size, true)) : view.getUint8(k);
        node.props.push(out);
      } else throw new Error(`Unknown FBX property type "${t}".`);
    }
    while (p < end) { const [k, next] = await read(p); p = next; if (!k) break; node.kids.push(k); }
    return [node, end];
  }
  const top: Node[] = [];
  for (let o = 27; o + head <= buf.byteLength;) { const [n, next] = await read(o); if (!n) break; top.push(n); o = next; }
  return top;
}

function parseAscii(text: string): Node[] {
  const root: Node = { name: '', props: [], kids: [] }, stack = [root];
  const re = /;[^\n]*|"([^"]*)"|([A-Za-z_][\w|\- ]*?):|([{}])|([^\s,{}";:]+)/g;
  let last: Node | null = null, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m[0][0] === ';') continue;
    if (m[2] !== undefined) { last = { name: m[2], props: [], kids: [] }; stack[stack.length - 1].kids.push(last); }
    else if (m[3] === '{') { if (last) stack.push(last); last = null; }
    else if (m[3] === '}') { if (stack.length > 1) stack.pop(); last = null; }
    else if (last) {
      if (m[1] !== undefined) last.props.push(m[1]);
      else if (m[4][0] !== '*') { const n = Number(m[4]); last.props.push(Number.isNaN(n) ? m[4] : n); }
    }
  }
  return root.kids;
}

function base64(s: string): Uint8Array { const b = atob(s), o = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i); return o; }

/** Properties70 entries by name. */
function props(n: Node | undefined) {
  const map = new Map<string, any[]>();
  for (const p of all(child(n, 'Properties70'), 'P')) map.set(String(p.props[0]), p.props.slice(4));
  return map;
}

type M4 = number[]; // row-major
const I4: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a: M4, b: M4): M4 => { const o = new Array(16); for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + a[r * 4 + 3] * b[12 + c]; return o; };
const chain = (...m: M4[]) => m.reduce(mul, I4);
const T = (v: number[]): M4 => [1, 0, 0, v[0], 0, 1, 0, v[1], 0, 0, 1, v[2], 0, 0, 0, 1];
const S = (v: number[]): M4 => [v[0], 0, 0, 0, 0, v[1], 0, 0, 0, 0, v[2], 0, 0, 0, 0, 1];
const ORDERS = ['XYZ', 'XZY', 'YZX', 'YXZ', 'ZXY', 'ZYX'];
function euler(deg: number[], order = 'XYZ'): M4 {
  const axis = (i: number) => {
    const t = deg[i] * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    return i === 0 ? [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, 0, 1] : i === 1 ? [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1] : [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  };
  let M = I4; for (const a of order) M = mul(axis('XYZ'.indexOf(a)), M); // first letter is applied first
  return M;
}
const inverseRotation = (m: M4): M4 => [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1];
const apply = (m: M4, p: number[]) => [0, 1, 2].map(r => m[r * 4] * p[0] + m[r * 4 + 1] * p[1] + m[r * 4 + 2] * p[2] + m[r * 4 + 3]);

export async function parseFbx(buf: ArrayBuffer): Promise<Raw> {
  const magic = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(20, buf.byteLength)));
  let top: Node[];
  if (magic.startsWith('Kaydara FBX Binary')) top = await parseBinary(buf);
  else {
    const text = new TextDecoder().decode(buf);
    if (!/FBXHeaderExtension|Objects:\s*\{/.test(text)) throw new Error('Not an FBX file.');
    top = parseAscii(text);
  }
  const root: Node = { name: '', props: [], kids: top };
  const objects = child(root, 'Objects');
  if (!objects) throw new Error('The FBX file has no objects. FBX 6 and older are not supported: re-save as FBX 2014 or newer.');

  const byId = new Map<any, Node>(); for (const o of objects.kids) byId.set(o.props[0], o);
  const up = new Map<any, { to: any; prop: string }[]>(), down = new Map<any, { from: any; prop: string }[]>();
  for (const c of all(child(root, 'Connections'), 'C')) {
    const [, from, to, prop = ''] = c.props;
    (up.get(from) ?? up.set(from, []).get(from)!).push({ to, prop });
    (down.get(to) ?? down.set(to, []).get(to)!).push({ from, prop });
  }
  const linked = (id: any, type: string) => (down.get(id) ?? []).map(c => ({ node: byId.get(c.from), prop: c.prop })).filter(x => x.node?.name === type) as { node: Node; prop: string }[];
  const cleanName = (s: string) => String(s).replace(/\u0000\u0001.*$/, '').replace(/^[A-Za-z]+::/, '');

  // axes and units
  const gs = props(child(root, 'GlobalSettings'));
  const setting = (k: string, d: number) => Number(gs.get(k)?.[0] ?? d);
  const upA = setting('UpAxis', 1), frontA = setting('FrontAxis', 2), rightA = setting('CoordAxis', 0);
  const upS = setting('UpAxisSign', 1), frontS = setting('FrontAxisSign', 1), rightS = setting('CoordAxisSign', 1);
  const unit = setting('UnitScaleFactor', 1) / 100;
  const toZ = (p: number[]) => [p[rightA] * rightS * unit, -p[frontA] * frontS * unit, p[upA] * upS * unit];

  const b = new Builder(), embedded = new Map<string, Uint8Array>(), matCache = new Map<any, number>(), notes: string[] = [];
  for (const video of all(objects, 'Video')) {
    const content = child(video, 'Content')?.props ?? [], file = str(child(video, 'RelativeFilename')) || str(child(video, 'Filename')) || str(child(video, 'FileName'));
    let data: Uint8Array | null = null;
    if (content[0] instanceof Uint8Array) data = content[0];
    else if (typeof content[0] === 'string' && content[0].length > 8) data = base64(content.join(''));
    if (file && data && data.length) embedded.set(texKey(file), data.slice());
  }
  const material = (node: Node): number => {
    const id = node.props[0]; const hit = matCache.get(id); if (hit !== undefined) return hit;
    const p = props(node), c = p.get('DiffuseColor') ?? p.get('Diffuse');
    const textures = linked(id, 'Texture'), tex = textures.find(t => /diffuse|basecolor|base_color/i.test(t.prop)) ?? textures.find(t => !/bump|normal|spec|rough|metal|transp|opacity|emiss|reflect|shin|displace|ambient/i.test(t.prop));
    let texture: string | null = null;
    if (tex) { const file = str(child(tex.node, 'RelativeFilename')) || str(child(tex.node, 'FileName')); if (file) texture = texKey(file); }
    const i = b.material({ name: cleanName(node.props[1]) || 'material', color: texture ? [1, 1, 1] : c ? [Number(c[0]), Number(c[1]), Number(c[2])] : [0.75, 0.75, 0.75], texture });
    matCache.set(id, i); return i;
  };

  const local = (model: Node): M4 => {
    const p = props(model);
    const vec = (k: string, d = 0) => (p.get(k) ? p.get(k)!.slice(0, 3).map(Number) : [d, d, d]);
    const active = Number(p.get('RotationActive')?.[0] ?? 0) !== 0;
    const order = active ? ORDERS[Number(p.get('RotationOrder')?.[0] ?? 0)] ?? 'XYZ' : 'XYZ';
    const rp = vec('RotationPivot'), sp = vec('ScalingPivot'), neg = (v: number[]) => v.map(x => -x);
    return chain(T(vec('Lcl Translation')), T(vec('RotationOffset')), T(rp), euler(vec('PreRotation')), euler(vec('Lcl Rotation'), order),
      inverseRotation(euler(vec('PostRotation'))), T(neg(rp)), T(vec('ScalingOffset')), T(sp), S(vec('Lcl Scaling', 1)), T(neg(sp)));
  };
  const globals = new Map<any, M4>();
  const global = (model: Node, depth = 0): M4 => {
    const id = model.props[0]; const hit = globals.get(id); if (hit) return hit;
    const parent = (up.get(id) ?? []).map(c => byId.get(c.to)).find(n => n?.name === 'Model');
    const M = parent && depth < 64 ? mul(global(parent, depth + 1), local(model)) : local(model);
    globals.set(id, M); return M;
  };

  let meshCount = 0;
  for (const model of all(objects, 'Model')) {
    const id = model.props[0], p = props(model);
    const geos = linked(id, 'Geometry').map(g => g.node);
    if (!geos.length) continue;
    const mats = linked(id, 'Material').map(m => material(m.node));
    const vec = (k: string, d = 0) => (p.get(k) ? p.get(k)!.slice(0, 3).map(Number) : [d, d, d]);
    const M = chain(global(model), T(vec('GeometricTranslation')), euler(vec('GeometricRotation')), S(vec('GeometricScaling', 1)));
    for (const g of geos) {
      const verts = arr(child(g, 'Vertices')), index = arr(child(g, 'PolygonVertexIndex'));
      if (!verts.length || !index.length) { notes.push('Skipped geometry without polygons (curves or NURBS).'); continue; }
      meshCount++;
      const uvLayer = child(g, 'LayerElementUV'), uvs = arr(child(uvLayer, 'UV')), uvIndex = arr(child(uvLayer, 'UVIndex'));
      const uvByVertex = /ByVert/.test(str(child(uvLayer, 'MappingInformationType'))), uvIndexed = str(child(uvLayer, 'ReferenceInformationType')) !== 'Direct' && uvIndex.length > 0;
      const matLayer = child(g, 'LayerElementMaterial'), matIndex = arr(child(matLayer, 'Materials')), allSame = str(child(matLayer, 'MappingInformationType')) === 'AllSame';
      let poly: { v: number; corner: number }[] = [], polyNo = 0;
      for (let c = 0; c < index.length; c++) {
        const raw = index[c], vi = raw < 0 ? -raw - 1 : raw;
        poly.push({ v: vi, corner: c });
        if (raw >= 0) continue;
        const pts = poly.map(k => toZ(apply(M, [verts[k.v * 3], verts[k.v * 3 + 1], verts[k.v * 3 + 2]])));
        const tex = poly.map(k => {
          if (!uvs.length) return null;
          const at = uvByVertex ? k.v : k.corner, i = uvIndexed ? uvIndex[at] : at;
          return i >= 0 && i * 2 + 1 < uvs.length ? [uvs[i * 2], uvs[i * 2 + 1]] : null;
        });
        const slot = matIndex.length ? matIndex[allSame ? 0 : polyNo] : 0, mat = mats[slot] ?? mats[0] ?? b.fallback();
        for (const t of triangulate(pts)) b.tri(mat, t.map(k => pts[k]), t.map(k => tex[k]));
        poly = []; polyNo++;
      }
    }
  }
  if (!meshCount) throw new Error('No polygon meshes found in the FBX file.');
  return {
    format: 'FBX', meshes: b.meshes(), materials: b.materials, wanted: [...b.wanted], embedded, unit, up: upA === 1 ? 'Y' : upA === 2 ? 'Z' : 'X',
    unitSource: 'from file', notes: [...new Set(notes)],
  };
}
