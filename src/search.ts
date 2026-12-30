// Address search on Vicmap Address, the State of Victoria's public address points.
export const ADDRESSES = 'https://services-ap1.arcgis.com/P744lA0wf4LlBZ84/arcgis/rest/services/Vicmap_Address/FeatureServer/0';

export interface Found { label: string; lat: number; lon: number }
const SHORT: Record<string, string> = { ST: 'STREET', RD: 'ROAD', AVE: 'AVENUE', AV: 'AVENUE', CT: 'COURT', CRT: 'COURT', PDE: 'PARADE', CRES: 'CRESCENT', CR: 'CRESCENT', DR: 'DRIVE', PL: 'PLACE', GR: 'GROVE', LN: 'LANE', TCE: 'TERRACE', HWY: 'HIGHWAY', BVD: 'BOULEVARD', BLVD: 'BOULEVARD', CL: 'CLOSE', SQ: 'SQUARE' };

/**
 * SQL filter for what was typed. The layer stores addresses in capitals, so the column is compared as it is
 * (wrapping it in UPPER() stops the service using its index). `anywhere` adds matches inside the address,
 * which is only quick when the search is also limited to an area.
 */
export function filter(field: string, text: string, anywhere: boolean): string | null {
  const words = text.toUpperCase().replace(/\b(VIC|VICTORIA|AUSTRALIA)\s*(?=\d{4}\s*$|$)/, ' ').replace(/[^A-Z0-9/\- ]+/g, ' ').split(/\s+/).filter(Boolean);
  if (words.join('').length < 3) return null;
  // abbreviations only after the first name word, so "St Kilda" and "St Georges Road" are left alone
  const first = words.findIndex(w => /^[A-Z]/.test(w));
  const like = words.map((w, i) => i > first && SHORT[w] ? SHORT[w] : w).join('%');
  // a leading street number must not match inside a longer number
  const patterns = !anywhere ? [`${like}%`] : /^\d/.test(words[0]) ? [`${like}%`, `% ${like}%`, `%/${like}%`] : [`%${like}%`];
  return patterns.map(p => `${field} LIKE '${p}'`).join(' OR ');
}

let field: string | null = null;
async function getJson(url: string, signal?: AbortSignal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'service error');
  return j;
}
/** How far each try reaches, in degrees either side of the view; 0 is the whole state. */
const REACH = [0.06, 0.35, 0];

/** Matches, nearest to the current view first. Widens the area until something is found. */
export async function findAddress(text: string, near: { lat: number; lon: number }, signal?: AbortSignal, onWiden?: (statewide: boolean) => void): Promise<Found[]> {
  if (!field) {
    const meta = await getJson(`${ADDRESSES}?f=json`, signal);
    const f = (meta.fields ?? []).find((x: any) => /^ezi_?add(ress)?$/i.test(x.name));
    if (!f) throw new Error('the address layer has no address field');
    field = f.name as string;
  }
  for (const [i, reach] of REACH.entries()) {
    const where = filter(field, text, reach > 0);
    if (!where) return [];
    if (i) onWiden?.(!reach);
    const q = new URLSearchParams({ f: 'json', where, outFields: field, returnGeometry: 'true', outSR: '4326', resultRecordCount: '50' });
    if (reach) {
      q.set('geometry', [near.lon - reach, near.lat - reach, near.lon + reach, near.lat + reach].map(v => v.toFixed(5)).join(','));
      q.set('geometryType', 'esriGeometryEnvelope'); q.set('inSR', '4326'); q.set('spatialRel', 'esriSpatialRelIntersects');
    }
    const found = list(await getJson(`${ADDRESSES}/query?${q}`, signal), near);
    if (found.length) return found;
  }
  return [];
}
function list(j: any, near: { lat: number; lon: number }): Found[] {
  const key = Object.keys(j.features?.[0]?.attributes ?? {})[0];
  const seen = new Set<string>();
  const d = (a: Found) => Math.hypot(a.lat - near.lat, (a.lon - near.lon) * Math.cos(near.lat * Math.PI / 180));
  return (j.features ?? []).filter((f: any) => f.geometry)
    .map((f: any) => ({ label: String(f.attributes[key]), lat: f.geometry.y, lon: f.geometry.x }))
    .filter((a: Found) => !seen.has(a.label) && !!seen.add(a.label))
    .sort((a: Found, b: Found) => d(a) - d(b)).slice(0, 8);
}
