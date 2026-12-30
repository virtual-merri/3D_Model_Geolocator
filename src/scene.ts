// Base data from the public web scene: the property boundary layer and the terrain. Nothing else in the scene is used.
export const WEB_SCENE = 'c71ad5b695274ab2b74b06e705f3ea57';

export interface BaseData { parcels: string; where: string; dtm: string; dtmName: string; world: string }
// Copy of the scene's settings, used if the scene cannot be read.
export const FALLBACK: BaseData = {
  parcels: 'https://services-ap1.arcgis.com/P744lA0wf4LlBZ84/arcgis/rest/services/Vicmap_Property/FeatureServer/0',
  where: "prop_lga_code IN ('351','') OR prop_lga_code IS NULL",
  dtm: 'https://tiles-ap1.arcgis.com/GjgB2AceLD14EccZ/arcgis/rest/services/merribek_Elevation_2023jul25_dem50cm_v10cm_epsg28355_tif/ImageServer',
  dtmName: 'VM3D - Public - DTM July 2023',
  world: 'https://elevation3d.arcgis.com/arcgis/rest/services/WorldElevation3D/Terrain3D/ImageServer'
};

export function readScene(j: any): BaseData {
  const flat = (ls: any[] = []): any[] => ls.flatMap(l => [l, ...flat(l.layers)]);
  const parcels = flat(j.operationalLayers).find(l => l.layerType === 'ArcGISFeatureLayer' && l.url && /propert|parcel/i.test(l.title));
  const local = (j.ground?.layers ?? []).find((l: any) => l.url && !/WorldElevation3D/i.test(l.url));
  return { ...FALLBACK, ...(parcels && { parcels: parcels.url, where: parcels.layerDefinition?.definitionExpression || '1=1' }), ...(local && { dtm: local.url, dtmName: local.title }) };
}
export async function loadScene(): Promise<BaseData> {
  try {
    const r = await fetch(`https://www.arcgis.com/sharing/rest/content/items/${WEB_SCENE}/data?f=json`);
    const j = await r.json();
    return r.ok && !j.error ? readScene(j) : FALLBACK;
  } catch { return FALLBACK; }
}
