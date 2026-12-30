// Address search on Vicmap Address, the State of Victoria's public address points.
export const ADDRESSES = 'https://services-ap1.arcgis.com/P744lA0wf4LlBZ84/arcgis/rest/services/Vicmap_Address/FeatureServer/0';

export interface Found { label: string; lat: number; lon: number }
const SHORT: Record<string, string> = { ST: 'STREET', RD: 'ROAD', AVE: 'AVENUE', AV: 'AVENUE', CT: 'COURT', CRT: 'COURT', PDE: 'PARADE', CRES: 'CRESCENT', CR: 'CRESCENT', DR: 'DRIVE', PL: 'PLACE', GR: 'GROVE', LN: 'LANE', TCE: 'TERRACE', HWY: 'HIGHWAY', BVD: 'BOULEVARD', BLVD: 'BOULEVARD', CL: 'CLOSE', SQ: 'SQUARE' };

/** SQL filter for what was typed. A leading street number must not match inside a longer number. */
export function filter(field: string, text: string): string | null {
  const words = text.toUpperCase().replace(/\b(VIC|VICTORIA|AUSTRALIA)\s*(?=\d{4}\s*$|$)/, ' ').replace(/[^A-Z0-9/\- ]+/g, ' ').split(/\s+/).filter(Boolean);
  if (words.join('').length < 3) return null;
  // abbreviations only after the first name word, so "St Kilda" and "St Georges Road" are left alone
  const first = words.findIndex(w => /^[A-Z]/.test(w));
  const like = words.map((w, i) => i > first && SHORT[w] ? SHORT[w] : w).join('%');
  const starts = /^\d/.test(words[0]) ? [`${like}%`, `% ${like}%`, `%/${like}%`] : [`%${like}%`];
  return starts.map(s => `UPPER(${field}) LIKE '${s}'`).join(' OR ');
}

let field: string | null = null;
async function getJson(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'service error');
  return j;
}
/** Matches, nearest to the current view first. */
export async function findAddress(text: string, near: { lat: number; lon: number }): Promise<Found[]> {
  if (!field) {
    const meta = await getJson(`${ADDRESSES}?f=json`);
    const f = (meta.fields ?? []).find((x: any) => /^ezi_?add(ress)?$/i.test(x.name));
    if (!f) throw new Error('the address layer has no address field');
    field = f.name as string;
  }
  const where = filter(field, text);
  if (!where) return [];
  const q = new URLSearchParams({ f: 'json', where, outFields: field, returnGeometry: 'true', outSR: '4326', resultRecordCount: '200' });
  const j = await getJson(`${ADDRESSES}/query?${q}`);
  const key = Object.keys(j.features?.[0]?.attributes ?? {})[0] ?? field;
  const seen = new Set<string>();
  const d = (a: Found) => Math.hypot(a.lat - near.lat, (a.lon - near.lon) * Math.cos(near.lat * Math.PI / 180));
  return (j.features ?? []).filter((f: any) => f.geometry)
    .map((f: any) => ({ label: String(f.attributes[key]), lat: f.geometry.y, lon: f.geometry.x }))
    .filter((a: Found) => !seen.has(a.label) && !!seen.add(a.label))
    .sort((a: Found, b: Found) => d(a) - d(b)).slice(0, 8);
}
