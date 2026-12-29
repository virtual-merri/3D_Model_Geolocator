// Geodesy: transverse Mercator (Krueger series), GDA94<->GDA2020, Web Mercator.
export interface Crs { code: number; name: string; datum: 'GDA2020' | 'GDA94' | 'WGS84'; zone?: number; south?: boolean; geographic?: boolean }

export function makeCrs(code: number): Crs | null {
  if (code === 4326) return { code, name: 'WGS 84 (geographic)', datum: 'WGS84', geographic: true };
  if (code >= 7846 && code <= 7859) return { code, name: `GDA2020 / MGA zone ${code - 7800}`, datum: 'GDA2020', zone: code - 7800, south: true };
  if (code >= 28346 && code <= 28358) return { code, name: `GDA94 / MGA zone ${code - 28300}`, datum: 'GDA94', zone: code - 28300, south: true };
  if (code >= 32601 && code <= 32660) return { code, name: `WGS 84 / UTM zone ${code - 32600}N`, datum: 'WGS84', zone: code - 32600, south: false };
  if (code >= 32701 && code <= 32760) return { code, name: `WGS 84 / UTM zone ${code - 32700}S`, datum: 'WGS84', zone: code - 32700, south: true };
  return null;
}

const ELL = {
  GRS80: { a: 6378137, f: 1 / 298.257222101 },
  WGS84: { a: 6378137, f: 1 / 298.257223563 },
};
const D = Math.PI / 180;

function series(f: number) {
  const n = f / (2 - f), n2 = n * n, n3 = n2 * n, n4 = n3 * n, n5 = n4 * n, n6 = n5 * n;
  return {
    A: (1 + n2 / 4 + n4 / 64 + n6 / 256) / (1 + n),
    al: [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180 - 127 * n5 / 288 + 7891 * n6 / 37800,
      13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440 + 281 * n5 / 630 - 1983433 * n6 / 1935360,
      61 * n3 / 240 - 103 * n4 / 140 + 15061 * n5 / 26880 + 167603 * n6 / 181440,
      49561 * n4 / 161280 - 179 * n5 / 168 + 6601661 * n6 / 7257600],
    be: [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360 - 81 * n5 / 512 + 96199 * n6 / 604800,
      n2 / 48 + n3 / 15 - 437 * n4 / 1440 + 46 * n5 / 105 - 1118711 * n6 / 3870720,
      17 * n3 / 480 - 37 * n4 / 840 - 209 * n5 / 4480 + 5569 * n6 / 90720,
      4397 * n4 / 161280 - 11 * n5 / 504 - 830251 * n6 / 7257600],
  };
}

export function tmForward(lat: number, lon: number, crs: Crs): [number, number] {
  const el = crs.datum === 'WGS84' ? ELL.WGS84 : ELL.GRS80;
  const s = series(el.f), e = Math.sqrt(el.f * (2 - el.f)), k0 = 0.9996;
  const lam = (lon - (crs.zone! * 6 - 183)) * D, t = Math.tan(lat * D);
  const sig = Math.sinh(e * Math.atanh(e * t / Math.sqrt(1 + t * t)));
  const tp = t * Math.sqrt(1 + sig * sig) - sig * Math.sqrt(1 + t * t);
  const xi = Math.atan2(tp, Math.cos(lam)), eta = Math.asinh(Math.sin(lam) / Math.hypot(tp, Math.cos(lam)));
  let X = xi, Y = eta;
  for (let j = 1; j <= 4; j++) {
    X += s.al[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    Y += s.al[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  return [500000 + k0 * el.a * s.A * Y, (crs.south ? 10000000 : 0) + k0 * el.a * s.A * X];
}

export function tmInverse(E: number, N: number, crs: Crs): [number, number] {
  const el = crs.datum === 'WGS84' ? ELL.WGS84 : ELL.GRS80;
  const s = series(el.f), e = Math.sqrt(el.f * (2 - el.f)), k0 = 0.9996;
  const xi = (N - (crs.south ? 10000000 : 0)) / (k0 * el.a * s.A), eta = (E - 500000) / (k0 * el.a * s.A);
  let X = xi, Y = eta;
  for (let j = 1; j <= 4; j++) {
    X -= s.be[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    Y -= s.be[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }
  const tp = Math.sin(X) / Math.hypot(Math.sinh(Y), Math.cos(X));
  const lam = Math.atan2(Math.sinh(Y), Math.cos(X));
  let t = tp;
  for (let i = 0; i < 6; i++) {
    const sig = Math.sinh(e * Math.atanh(e * t / Math.sqrt(1 + t * t)));
    const ti = t * Math.sqrt(1 + sig * sig) - sig * Math.sqrt(1 + t * t);
    t += (tp - ti) / Math.sqrt(1 + ti * ti) * (1 + (1 - e * e) * t * t) / ((1 - e * e) * Math.sqrt(1 + t * t));
  }
  return [Math.atan(t) / D, lam / D + crs.zone! * 6 - 183];
}

// ICSM GDA2020 Technical Manual 7-parameter values, coordinate-frame rotation convention.
const P = { t: [0.06155, -0.01087, -0.04019], s: -0.009994e-6, r: [-0.0394924, -0.0327221, -0.0328979].map(v => v / 3600 * D) };
export function helmert94to2020(x: number[], sign = 1): number[] {
  const [rx, ry, rz] = P.r.map(v => v * sign), k = 1 + P.s * sign;
  return [
    P.t[0] * sign + k * (x[0] + rz * x[1] - ry * x[2]),
    P.t[1] * sign + k * (-rz * x[0] + x[1] + rx * x[2]),
    P.t[2] * sign + k * (ry * x[0] - rx * x[1] + x[2]),
  ];
}
function toXYZ(lat: number, lon: number): number[] {
  const { a, f } = ELL.GRS80, e2 = f * (2 - f), sl = Math.sin(lat * D), v = a / Math.sqrt(1 - e2 * sl * sl);
  return [v * Math.cos(lat * D) * Math.cos(lon * D), v * Math.cos(lat * D) * Math.sin(lon * D), v * (1 - e2) * sl];
}
function fromXYZ([x, y, z]: number[]): [number, number] {
  const { a, f } = ELL.GRS80, e2 = f * (2 - f), p = Math.hypot(x, y);
  let lat = Math.atan2(z, p * (1 - e2));
  for (let i = 0; i < 6; i++) { const sl = Math.sin(lat), v = a / Math.sqrt(1 - e2 * sl * sl); lat = Math.atan2(z + e2 * v * sl, p); }
  return [lat / D, Math.atan2(y, x) / D];
}

/** Map lat/lon (WGS84, treated as GDA2020) -> target easting/northing. */
export function project(lat: number, lon: number, crs: Crs): [number, number] {
  if (crs.geographic) return [lon, lat];
  if (crs.datum === 'GDA94') [lat, lon] = fromXYZ(helmert94to2020(toXYZ(lat, lon), -1));
  return tmForward(lat, lon, crs);
}
export function unproject(E: number, N: number, crs: Crs): [number, number] {
  if (crs.geographic) return [N, E];
  let ll = tmInverse(E, N, crs);
  if (crs.datum === 'GDA94') ll = fromXYZ(helmert94to2020(toXYZ(ll[0], ll[1]), 1));
  return ll;
}
/** Angle of grid north from true north, degrees (positive = east of true north). */
export function gridConvergence(E: number, N: number, crs: Crs): number {
  const a = unproject(E, N, crs), b = unproject(E, N + 100, crs);
  return Math.atan2((b[1] - a[1]) * Math.cos(a[0] * D), b[0] - a[0]) / D;
}
export const mercX = (lon: number, z: number) => (lon + 180) / 360 * 256 * 2 ** z;
export const mercY = (lat: number, z: number) => (1 - Math.asinh(Math.tan(lat * D)) / Math.PI) / 2 * 256 * 2 ** z;
export const mercLon = (x: number, z: number) => x / (256 * 2 ** z) * 360 - 180;
export const mercLat = (y: number, z: number) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / (256 * 2 ** z)))) / D;

export function wkt(c: Crs): string {
  if (c.geographic) return 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
  const d = c.datum === 'WGS84' ? ['GCS_WGS_1984', 'D_WGS_1984', '"WGS_1984",6378137.0,298.257223563', `WGS_1984_UTM_Zone_${c.zone}${c.south ? 'S' : 'N'}`]
    : [c.datum === 'GDA2020' ? 'GDA2020' : 'GCS_GDA_1994', c.datum === 'GDA2020' ? 'GDA2020' : 'D_GDA_1994', '"GRS_1980",6378137.0,298.257222101', `${c.datum === 'GDA2020' ? 'GDA2020' : 'GDA_1994'}_MGA_Zone_${c.zone}`];
  return `PROJCS["${d[3]}",GEOGCS["${d[0]}",DATUM["${d[1]}",SPHEROID[${d[2]}]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${c.south ? '10000000.0' : '0.0'}],PARAMETER["Central_Meridian",${c.zone! * 6 - 183}.0],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;
}
