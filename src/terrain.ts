// Ground heights from ArcGIS tiled elevation services. The tiles are LERC compressed, so Esri's
// JavaScript SDK is loaded from its CDN (only when first needed) to read them.
import type { BaseData } from './scene';

const SDK = 'https://js.arcgis.com/4.33/';
const NONE = -99999;
let sdk: Promise<any[]> | null = null;

function load(): Promise<any[]> {
  return sdk ?? (sdk = new Promise<void>((ok, fail) => {
    const s = document.createElement('script'); s.src = SDK;
    s.onload = () => ok(); s.onerror = () => { s.remove(); fail(new Error('the ArcGIS library did not load')); };
    document.head.appendChild(s);
  }).then(() => (window as any).$arcgis.import(['@arcgis/core/layers/ElevationLayer.js', '@arcgis/core/geometry/Multipoint.js']))
    .catch(e => { sdk = null; throw e; }));
}

const layers = new Map<string, any>();
/** Heights at [lon, lat] points; null where the service has no data. */
async function query(url: string, points: [number, number][]): Promise<(number | null)[]> {
  const [ElevationLayer, Multipoint] = await load();
  let layer = layers.get(url);
  if (!layer) layers.set(url, layer = new ElevationLayer({ url }));
  try {
    const r = await layer.queryElevation(new Multipoint({ points, spatialReference: { wkid: 4326 } }), { demResolution: 'finest-contiguous', noDataValue: NONE });
    return r.geometry.points.map((p: number[]) => Number.isFinite(p[2]) && p[2] !== NONE ? p[2] : null);
  } catch (e) { layers.delete(url); throw e; }
}

export interface Ground { z: number; low: number; high: number; source: 'dtm' | 'world'; name: string }
/** The first point is the model's anchor; the rest are its footprint corners, used for the slope. */
export async function groundAt(base: BaseData, points: [number, number][]): Promise<Ground> {
  const tries = [['dtm', base.dtm, base.dtmName], ['world', base.world, 'Esri World Terrain (coarse)']] as const;
  let failure: any;
  for (const [source, url, name] of tries) {
    try {
      const h = await query(url, points);
      if (h[0] === null) continue;
      const all = h.filter((v): v is number => v !== null);
      return { z: Math.round(h[0] * 100) / 100, low: Math.min(...all), high: Math.max(...all), source, name };
    } catch (e) { failure = e; }
  }
  throw failure ?? new Error('no terrain data at this location');
}
