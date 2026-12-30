// Property boundaries from a public ArcGIS feature service (FeatureServer or a layer of one).
import type { Ring } from './MapView';
export const DEFAULT_BOUNDARIES = 'https://services-ap1.arcgis.com/P744lA0wf4LlBZ84/ArcGIS/rest/services/Vicmap_Property/FeatureServer';

const found = new Map<string, string>();
async function getJson(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'service error');
  return j;
}
/** Accepts .../FeatureServer, .../FeatureServer/3 or a MapServer equivalent. */
export async function layerUrl(url: string): Promise<string> {
  const u = url.trim().replace(/\?.*$/, '').replace(/\/+$/, '');
  if (/\/\d+$/.test(u)) return u;
  const hit = found.get(u); if (hit) return hit;
  const j = await getJson(u + '?f=json');
  const polys = (j.layers ?? []).filter((l: any) => !l.geometryType || l.geometryType === 'esriGeometryPolygon');
  const l = polys.find((x: any) => /parcel/i.test(x.name)) ?? polys.find((x: any) => /propert/i.test(x.name)) ?? polys[0];
  if (!l) throw new Error('the service has no polygon layer');
  found.set(u, `${u}/${l.id}`); return `${u}/${l.id}`;
}
export async function boundaries(url: string, south: number, west: number, north: number, east: number, where = '1=1'): Promise<Ring[]> {
  const q = new URLSearchParams({ f: 'json', where, geometry: `${west},${south},${east},${north}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: '', returnGeometry: 'true', resultRecordCount: '2000' });
  const j = await getJson(`${await layerUrl(url)}/query?${q}`);
  return (j.features ?? []).flatMap((f: any) => (f.geometry?.rings ?? []).map((r: number[][]) => r.map(([x, y]) => [y, x] as [number, number])));
}
