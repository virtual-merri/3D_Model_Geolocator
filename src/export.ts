// ArcGIS export package: textured COLLADA (local coordinates), import guide and a MultiPatch shapefile for checking position.
import { Model, Placement, toWorld, texKey } from './model';
import { Crs, wkt, unproject, gridConvergence } from './geo';
import { zip } from './zip';

export interface Info { name: string; address: string; appNo: string; status: string }
export const safeName = (s: string) => (s.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'model').replace(/^(\d)/, 'm_$1').slice(0, 50);

const vertical = (label: string) => label === 'AHD' ? ',VERTCS["AHD",VDATUM["Australian_Height_Datum"],PARAMETER["Vertical_Shift",0.0],PARAMETER["Direction",1.0],UNIT["Meter",1.0]]' : '';
export const prj = (crs: Crs, label: string) => wkt(crs) + vertical(label);

export function bounds(model: Model, p: Placement) {
  const w = toWorld(p), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const m of model.meshes) for (let i = 0; i < m.positions.length; i += 3) {
    const q = w(m.positions[i], m.positions[i + 1], m.positions[i + 2]);
    for (let k = 0; k < 3; k++) { if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; }
  }
  return { lo, hi };
}

/** ESRI MultiPatch (type 31) shapefile. Each triangle is a three-point triangle strip part. */
export function shapefile(model: Model, p: Placement, info: Info, perMaterial: boolean) {
  const w = toWorld(p);
  const groups = perMaterial
    ? model.materials.map((mat, i) => ({ mat, meshes: model.meshes.filter(m => m.material === i) })).filter(g => g.meshes.length)
    : [{ mat: null, meshes: model.meshes }];
  const records = groups.map(g => {
    const tris = g.meshes.reduce((s, m) => s + m.positions.length / 9, 0), pts = tris * 3;
    const size = 4 + 32 + 8 + 8 * tris + 16 * pts + 16 + 8 * pts;
    const b = new Uint8Array(size), v = new DataView(b.buffer);
    v.setInt32(0, 31, true); v.setInt32(36, tris, true); v.setInt32(40, pts, true);
    for (let t = 0; t < tris; t++) v.setInt32(44 + 4 * t, t * 3, true); // part types are 0 = triangle strip
    const xy = 44 + 8 * tris, zr = xy + 16 * pts;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let n = 0;
    for (const m of g.meshes) for (let i = 0; i < m.positions.length; i += 3, n++) {
      const q = w(m.positions[i], m.positions[i + 1], m.positions[i + 2]);
      v.setFloat64(xy + 16 * n, q[0], true); v.setFloat64(xy + 16 * n + 8, q[1], true); v.setFloat64(zr + 16 + 8 * n, q[2], true);
      for (let k = 0; k < 3; k++) { if (q[k] < lo[k]) lo[k] = q[k]; if (q[k] > hi[k]) hi[k] = q[k]; }
    }
    [lo[0], lo[1], hi[0], hi[1]].forEach((x, i) => v.setFloat64(4 + 8 * i, x, true));
    v.setFloat64(zr, lo[2], true); v.setFloat64(zr + 8, hi[2], true);
    return { bytes: b, lo, hi, mat: g.mat };
  });
  const lo = [0, 1, 2].map(k => Math.min(...records.map(r => r.lo[k]))), hi = [0, 1, 2].map(k => Math.max(...records.map(r => r.hi[k])));
  const header = (bytes: number) => {
    const b = new Uint8Array(100), v = new DataView(b.buffer);
    v.setInt32(0, 9994); v.setInt32(24, bytes / 2); v.setInt32(28, 1000, true); v.setInt32(32, 31, true);
    [lo[0], lo[1], hi[0], hi[1], lo[2], hi[2]].forEach((x, i) => v.setFloat64(36 + 8 * i, x, true));
    return b;
  };
  const shpLen = 100 + records.reduce((s, r) => s + 8 + r.bytes.length, 0);
  if (shpLen > 2 ** 31 - 2) throw new Error('The model is too large for a shapefile (2 GB). Simplify it first.');
  const shp: Uint8Array[] = [header(shpLen)], shx: Uint8Array[] = [header(100 + 8 * records.length)];
  let offset = 100;
  records.forEach((r, i) => {
    const h = new Uint8Array(8), hv = new DataView(h.buffer); hv.setInt32(0, i + 1); hv.setInt32(4, r.bytes.length / 2);
    const x = new Uint8Array(8), xv = new DataView(x.buffer); xv.setInt32(0, offset / 2); xv.setInt32(4, r.bytes.length / 2);
    shp.push(h, r.bytes); shx.push(x); offset += 8 + r.bytes.length;
  });
  const fields: [string, 'C' | 'N', number][] = [['NAME', 'C', 80], ['ADDRESS', 'C', 120], ['APP_NO', 'C', 40], ['STATUS', 'C', 40], ['MATERIAL', 'C', 60], ['RED', 'N', 3], ['GREEN', 'N', 3], ['BLUE', 'N', 3]];
  const enc = new TextEncoder();
  const recLen = 1 + fields.reduce((s, f) => s + f[2], 0), headLen = 33 + 32 * fields.length;
  const dbf = new Uint8Array(headLen + recLen * records.length + 1).fill(0), dv = new DataView(dbf.buffer);
  dbf[0] = 3; dbf[1] = 126; dbf[2] = 1; dbf[3] = 1;
  dv.setUint32(4, records.length, true); dv.setUint16(8, headLen, true); dv.setUint16(10, recLen, true);
  fields.forEach(([n, t, l], i) => { const o = 32 + 32 * i; dbf.set(enc.encode(n), o); dbf[o + 11] = t.charCodeAt(0); dbf[o + 16] = l; });
  dbf[headLen - 1] = 0x0d; dbf[dbf.length - 1] = 0x1a;
  records.forEach((r, i) => {
    let o = headLen + i * recLen; dbf[o++] = 32;
    const colour = r.mat?.color ?? null;
    const values = [info.name, info.address, info.appNo, info.status, r.mat?.name ?? 'all',
      ...[0, 1, 2].map(k => colour ? String(Math.round(Math.max(0, Math.min(1, colour[k])) * 255)) : '')];
    fields.forEach(([, t, l], f) => {
      const cell = new Uint8Array(l).fill(32);
      let bytes = enc.encode(values[f]);
      if (bytes.length > l) { let cut = l; while (cut > 0 && (bytes[cut] & 0xc0) === 0x80) cut--; bytes = bytes.subarray(0, cut); }
      cell.set(bytes, t === 'N' ? l - bytes.length : 0); dbf.set(cell, o); o += l;
    });
  });
  return { shp, shx, dbf, count: records.length };
}

const xml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));
const mime = (k: string) => (k.match(/\.([a-z0-9]+)$/)?.[1] ?? 'png');
/** Texture file names that are safe inside a URI. */
export function textureNames(model: Model) {
  const out = new Map<string, string>(), used = new Set<string>();
  for (const key of model.textures.keys()) {
    const stem = key.replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9_-]+/g, '_') || 'texture';
    let n = `${stem}.${mime(key)}`, i = 2; while (used.has(n)) n = `${stem}_${i++}.${mime(key)}`;
    used.add(n); out.set(key, n);
  }
  return out;
}

/**
 * COLLADA 1.4.1, Z up, metres. Coordinates are relative to the anchor (rotation and scale applied), never grid values:
 * ArcGIS Pro rounds them to single precision, which moves corners by up to 0.5 m at MGA northings.
 * The anchor is given to Pro as the XY and elevation offsets on import.
 */
export function collada(model: Model, p: Placement, modelName: string): string[] {
  const w = toWorld({ ...p, e: 0, n: 0, z: 0 }), tex = textureNames(model), out: string[] = [];
  const used = model.meshes.map(m => m.material);
  out.push(`<?xml version="1.0" encoding="utf-8"?>\n<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">\n<asset><created>2000-01-01T00:00:00</created><modified>2000-01-01T00:00:00</modified><unit name="meter" meter="1"/><up_axis>Z_UP</up_axis></asset>\n`);
  out.push('<library_images>' + [...tex].map(([, n], i) => `<image id="img${i}" name="img${i}"><init_from>textures/${n}</init_from></image>`).join('') + '</library_images>\n');
  const images = [...tex.keys()];
  out.push('<library_effects>');
  for (const i of used) {
    const m = model.materials[i], img = m.texture ? images.indexOf(m.texture) : -1;
    out.push(`<effect id="fx${i}"><profile_COMMON>` +
      (img >= 0 ? `<newparam sid="surf${i}"><surface type="2D"><init_from>img${img}</init_from></surface></newparam><newparam sid="samp${i}"><sampler2D><source>surf${i}</source></sampler2D></newparam>` : '') +
      `<technique sid="common"><lambert><diffuse>${img >= 0 ? `<texture texture="samp${i}" texcoord="UV"/>` : `<color>${m.color.map(c => +c.toFixed(4)).join(' ')} 1</color>`}</diffuse></lambert></technique></profile_COMMON></effect>`);
  }
  out.push('</library_effects>\n<library_materials>' + used.map(i => `<material id="mat${i}" name="${xml(model.materials[i].name)}"><instance_effect url="#fx${i}"/></material>`).join('') + '</library_materials>\n<library_geometries>');
  model.meshes.forEach((mesh, g) => {
    const n = mesh.positions.length / 3;
    out.push(`<geometry id="geo${g}"><mesh><source id="geo${g}p"><float_array id="geo${g}pa" count="${n * 3}">`);
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const q = w(mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]);
      out.push(`${q[0].toFixed(4)} ${q[1].toFixed(4)} ${q[2].toFixed(4)} `);
    }
    out.push(`</float_array><technique_common><accessor source="#geo${g}pa" count="${n}" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source>`);
    if (mesh.uvs) {
      out.push(`<source id="geo${g}t"><float_array id="geo${g}ta" count="${n * 2}">`);
      for (let i = 0; i < mesh.uvs.length; i += 2) out.push(`${+mesh.uvs[i].toFixed(6)} ${+mesh.uvs[i + 1].toFixed(6)} `);
      out.push(`</float_array><technique_common><accessor source="#geo${g}ta" count="${n}" stride="2"><param name="S" type="float"/><param name="T" type="float"/></accessor></technique_common></source>`);
    }
    out.push(`<vertices id="geo${g}v"><input semantic="POSITION" source="#geo${g}p"/></vertices><triangles count="${n / 3}" material="m"><input semantic="VERTEX" source="#geo${g}v" offset="0"/>${mesh.uvs ? `<input semantic="TEXCOORD" source="#geo${g}t" offset="0" set="0"/>` : ''}<p>`);
    for (let i = 0; i < n; i++) out.push(i + ' ');
    out.push('</p></triangles></mesh></geometry>');
  });
  out.push(`</library_geometries>\n<library_visual_scenes><visual_scene id="scene"><node id="building" name="${xml(modelName)}">`);
  model.meshes.forEach((mesh, g) => out.push(`<instance_geometry url="#geo${g}"><bind_material><technique_common><instance_material symbol="m" target="#mat${mesh.material}"><bind_vertex_input semantic="UV" input_semantic="TEXCOORD" input_set="0"/></instance_material></technique_common></bind_material></instance_geometry>`));
  out.push('</node></visual_scene></library_visual_scenes>\n<scene><instance_visual_scene url="#scene"/></scene>\n</COLLADA>\n');
  return out;
}

/** The three values ArcGIS Pro needs to put the .dae in place. */
export const offsets = (p: Placement) => ({ xy: `${p.e.toFixed(3)} ${p.n.toFixed(3)}`, elevation: p.z.toFixed(3) });

export function guide(name: string, model: Model, p: Placement, crs: Crs, datum: string, build: string) {
  const [lat, lon] = unproject(p.e, p.n, crs), b = bounds(model, p);
  return `3D MODEL GEOLOCATOR - ArcGIS import guide
${build}
NOT YET TESTED IN ARCGIS PRO. Check the position of your first import against the property boundary.

Model                ${model.name} (${model.format}, ${model.triangles.toLocaleString('en-AU')} triangles)
Coordinate system    EPSG:${crs.code} ${crs.name}
Heights              ${datum} metres, typed in by the user (no geoid conversion is applied)
Anchor (footprint centre, lowest point)
                     E ${p.e.toFixed(3)}  N ${p.n.toFixed(3)}  Z ${p.z.toFixed(3)}
                     lat ${lat.toFixed(7)}  lon ${lon.toFixed(7)}
Rotation             ${p.rot.toFixed(3)} degrees anticlockwise from grid east
Grid convergence     ${gridConvergence(p.e, p.n, crs).toFixed(3)} degrees
Extent min           ${b.lo.map(v => v.toFixed(3)).join('  ')}
Extent max           ${b.hi.map(v => v.toFixed(3)).join('  ')}

IMPORT THE BUILDING (colours and textures)
   1. Unzip the whole package. Keep the textures folder, if there is one, beside the .dae file.
   2. In ArcGIS Pro make a 3D object feature layer in a file geodatabase, coordinate system ${crs.name}.
      Use a new, empty layer, so the offsets are read in that coordinate system.
   3. Run Import 3D Objects (Data Management):
        Input 3D Files       ${name}.dae
        XY Offset            X ${offsets(p).xy.split(' ')[0]}   Y ${offsets(p).xy.split(' ')[1]}
        Elevation Offset     ${offsets(p).elevation}
        Scale Factor         leave blank
        Rotation Angle       leave blank (rotation is already in the file)
   4. Check the building sits on the property where you placed it.

   Do not expect the .dae to be georeferenced by itself: its coordinates are metres from the anchor.

PUBLISH TO ARCGIS ONLINE
   5. Run Create 3D Object Scene Layer Content on the layer to make an .slpk.
   6. ArcGIS Online: Content > New item > Your device > the .slpk > create a hosted 3D layer.

GREY POSITION CHECK (optional)
   ${name}_position_check.shp is already georeferenced. A shapefile cannot hold materials, so it draws grey.
${model.missing.length ? '\nMISSING TEXTURES (those surfaces are untextured): ' + model.missing.join(', ') + '\n' : ''}`;
}

export interface Options { info: Info; datum: string; perMaterial: boolean; build: string }
export function packageZip(model: Model, p: Placement, crs: Crs, o: Options): { blob: Blob; name: string } {
  const name = safeName(o.info.name || model.name), sf = shapefile(model, p, o.info, o.perMaterial), tex = textureNames(model);
  const files: { name: string; parts: (Uint8Array | string)[] }[] = [
    { name: `${name}_position_check.shp`, parts: sf.shp }, { name: `${name}_position_check.shx`, parts: sf.shx }, { name: `${name}_position_check.dbf`, parts: [sf.dbf] },
    { name: `${name}_position_check.prj`, parts: [prj(crs, o.datum)] }, { name: `${name}_position_check.cpg`, parts: ['UTF-8'] },
    { name: `${name}.dae`, parts: chunk(collada(model, p, o.info.name || name)) },
    { name: 'import_guide.txt', parts: [guide(name, model, p, crs, o.datum, o.build)] },
    ...[...tex].map(([key, n]) => ({ name: `textures/${n}`, parts: [model.textures.get(texKey(key))!] })),
  ];
  return { blob: zip(files), name: `${name}_arcgis.zip` };
}
/** Encode many small strings into a few large byte arrays. */
function chunk(parts: string[]): Uint8Array[] {
  const enc = new TextEncoder(), out: Uint8Array[] = [];
  for (let i = 0; i < parts.length; i += 20000) out.push(enc.encode(parts.slice(i, i + 20000).join('')));
  return out;
}
