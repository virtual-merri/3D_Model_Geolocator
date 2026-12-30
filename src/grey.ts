// Grey vector basemap: OpenFreeMap's Positron style drawn by MapLibre, loaded from a CDN only when first chosen.
const LIB = 'https://unpkg.com/maplibre-gl@5.0.0/dist/maplibre-gl';
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
let lib: Promise<any> | null = null;

function load(): Promise<any> {
  return lib ?? (lib = new Promise((ok, fail) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = `${LIB}.css`; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = `${LIB}.js`;
    s.onload = () => ok((window as any).maplibregl);
    s.onerror = () => { s.remove(); css.remove(); lib = null; fail(new Error('the map library did not load')); };
    document.head.appendChild(s);
  }));
}

export interface Grey { set: (lat: number, lon: number, z: number) => void; remove: () => void }
/** A background map that only follows the view it is given; the app handles all panning and zooming. */
export async function greyMap(host: HTMLElement, onError: () => void): Promise<Grey> {
  const gl = await load();
  const map = new gl.Map({ container: host, style: STYLE, interactive: false, attributionControl: false, center: [0, 0], zoom: 1 });
  map.on('error', onError);
  // MapLibre zoom levels count 512 px tiles, one less than the app's 256 px levels
  return { set: (lat, lon, z) => { map.resize(); map.jumpTo({ center: [lon, lat], zoom: z - 1 }); }, remove: () => map.remove() };
}
