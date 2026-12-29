const table = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function crc(parts: Uint8Array[]) { let c = 0xffffffff; for (const p of parts) for (let i = 0; i < p.length; i++) c = table[(c ^ p[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** Uncompressed (store) ZIP. */
export function zip(files: { name: string; parts: (Uint8Array | string)[] }[]): Blob {
  const enc = new TextEncoder(), out: Uint8Array[] = [], central: Uint8Array[] = []; let offset = 0;
  for (const f of files) {
    const parts = f.parts.map(p => typeof p === 'string' ? enc.encode(p) : p), name = enc.encode(f.name);
    const size = parts.reduce((s, p) => s + p.length, 0), c = crc(parts);
    if (size > 0xfffffff0 || offset > 0xfffffff0) throw new Error('Package exceeds the 4 GB ZIP limit. Export the PLY on its own.');
    const rec = (len: number, fill: (v: DataView) => void) => { const b = new Uint8Array(len + name.length); fill(new DataView(b.buffer)); b.set(name, len); return b; };
    const local = rec(30, v => { v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(12, 33, true); v.setUint32(14, c, true); v.setUint32(18, size, true); v.setUint32(22, size, true); v.setUint16(26, name.length, true); });
    central.push(rec(46, v => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); v.setUint16(6, 20, true); v.setUint16(14, 33, true); v.setUint32(16, c, true); v.setUint32(20, size, true); v.setUint32(24, size, true); v.setUint16(28, name.length, true); v.setUint32(42, offset, true); }));
    out.push(local, ...parts); offset += local.length + size;
  }
  const csize = central.reduce((s, p) => s + p.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true); v.setUint32(12, csize, true); v.setUint32(16, offset, true);
  return new Blob([...out, ...central, end] as BlobPart[], { type: 'application/zip' });
}
