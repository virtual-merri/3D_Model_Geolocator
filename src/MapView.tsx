import React, { useEffect, useRef, useState } from 'react';
import { mercX, mercY, mercLat, mercLon } from './geo';
import { greyMap, Grey } from './grey';

export interface Marker { id: string; lat: number; lon: number; color: string; check: boolean }
export interface Overlay { img: HTMLCanvasElement; corners: [number, number][] /* lat,lon of image TL, TR, BL */ }
export type Basemap = 'esri' | 'google' | 'osm' | 'custom' | 'grey' | 'none';
export type Ring = [number, number][]; // lat, lon

export function MapView(p: { view: { lat: number; lon: number; z: number }; setView: (v: { lat: number; lon: number; z: number }) => void; basemap: Basemap; googleKey: string; markers: Marker[]; pending: { lat: number; lon: number } | null; overlay: Overlay | null; opacity: number; onClick: (lat: number, lon: number, at: [number, number]) => void; picking: boolean; tileUrl: string; rings: Ring[]; footprint: Ring | null; handle: [number, number] | null; onDrag: (kind: 'move' | 'rotate', from: [number, number], to: [number, number], done: boolean) => void }) {
  const host = useRef<HTMLDivElement>(null), tiles = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 600, h: 400 });
  const [google, setGoogle] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const cache = useRef(new Map<string, HTMLImageElement>());
  const state = useRef(p.view); state.current = p.view;
  const under = useRef<HTMLDivElement>(null), grey = useRef<Grey | null>(null);
  const [greyReady, setGreyReady] = useState(0);
  useEffect(() => {
    if (p.basemap !== 'grey') return;
    let gone = false;
    greyMap(under.current!, () => !gone && setErr('The grey basemap could not be fully loaded. Check the internet connection.'))
      .then(g => { if (gone) g.remove(); else { grey.current = g; setGreyReady(n => n + 1); } })
      .catch(e => !gone && setErr(`The grey basemap did not load (${e.message}).`));
    return () => { gone = true; grey.current?.remove(); grey.current = null; };
  }, [p.basemap]);
  useEffect(() => { grey.current?.set(p.view.lat, p.view.lon, p.view.z); }, [p.view, size, greyReady]);

  useEffect(() => { const o = new ResizeObserver(() => host.current && setSize({ w: host.current.clientWidth, h: host.current.clientHeight })); o.observe(host.current!); return () => o.disconnect(); }, []);
  useEffect(() => {
    setGoogle(null); setErr('');
    if (p.basemap !== 'google') return;
    if (!p.googleKey) { setErr('No Google Maps API key set, so Esri imagery is shown. Add a key in Settings.'); return; }
    fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(p.googleKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mapType: 'satellite', language: 'en-AU', region: 'AU' }) })
      .then(r => r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))
      .then(j => setGoogle(j.session))
      .catch(e => setErr(`Google Maps session failed (${e.message}), so Esri imagery is shown. Check the key and that Map Tiles API is enabled.`));
  }, [p.basemap, p.googleKey]);

  const custom = p.tileUrl.trim().replace(/\/+$/, '');
  const source = p.basemap === 'none' || p.basemap === 'grey' ? p.basemap : p.basemap === 'google' && google ? 'google' : p.basemap === 'osm' ? 'osm' : p.basemap === 'custom' && /^https:\/\/.+\/MapServer$/i.test(custom) ? 'custom' : 'esri';
  const toPx = (lat: number, lon: number) => { const v = state.current; return [mercX(lon, v.z) - mercX(v.lon, v.z) + size.w / 2, mercY(lat, v.z) - mercY(v.lat, v.z) + size.h / 2]; };

  useEffect(() => {
    const v = p.view, maxNative = source === 'google' ? 21 : 19, tz = Math.max(2, Math.min(maxNative, Math.round(v.z))), k = 2 ** (v.z - tz);
    const cx = mercX(v.lon, tz), cy = mercY(v.lat, tz), n = 2 ** tz, keep = new Set<string>();
    if (source !== 'none' && source !== 'grey') for (let x = Math.floor((cx - size.w / 2 / k) / 256); x <= Math.floor((cx + size.w / 2 / k) / 256); x++)
      for (let y = Math.floor((cy - size.h / 2 / k) / 256); y <= Math.floor((cy + size.h / 2 / k) / 256); y++) {
        if (y < 0 || y >= n) continue;
        const xx = ((x % n) + n) % n, key = `${source}/${source === 'custom' ? custom : ''}/${tz}/${x}/${y}`; keep.add(key);
        let img = cache.current.get(key);
        if (!img) {
          img = new Image(); img.draggable = false; img.alt = '';
          img.onerror = () => { img!.style.visibility = 'hidden'; setErr('Some map tiles could not be loaded. Check the internet connection.'); };
          img.src = source === 'google' ? `https://tile.googleapis.com/v1/2dtiles/${tz}/${xx}/${y}?session=${google}&key=${encodeURIComponent(p.googleKey)}`
            : source === 'osm' ? `https://tile.openstreetmap.org/${tz}/${xx}/${y}.png`
              : source === 'custom' ? `${custom}/tile/${tz}/${y}/${xx}`
              : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${tz}/${y}/${xx}`;
          cache.current.set(key, img); tiles.current!.appendChild(img);
        }
        Object.assign(img.style, { position: 'absolute', display: 'block', left: `${(x * 256 - cx) * k + size.w / 2}px`, top: `${(y * 256 - cy) * k + size.h / 2}px`, width: `${256 * k + 0.5}px`, height: `${256 * k + 0.5}px` });
      }
    cache.current.forEach((img, key) => { if (!keep.has(key)) { img.remove(); cache.current.delete(key); } });
  }, [p.view, size, source, google, custom]);

  useEffect(() => {
    const c = canvas.current!, g = c.getContext('2d')!; c.width = size.w; c.height = size.h;
    if (p.overlay) {
      const [tl, tr, bl] = p.overlay.corners.map(([a, b]) => toPx(a, b)), { width: w, height: h } = p.overlay.img;
      g.save(); g.globalAlpha = p.opacity;
      g.setTransform((tr[0] - tl[0]) / w, (tr[1] - tl[1]) / w, (bl[0] - tl[0]) / h, (bl[1] - tl[1]) / h, tl[0], tl[1]);
      g.drawImage(p.overlay.img, 0, 0); g.restore();
    }
    const path = (r: Ring) => { g.beginPath(); r.forEach(([a, b], i) => { const [x, y] = toPx(a, b); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
    const light = p.basemap === 'grey';
    g.strokeStyle = light ? '#b4530a' : '#ffe45c'; g.lineWidth = 1.2; for (const r of p.rings) { path(r); g.stroke(); }
    if (p.footprint) {
      const accent = light ? '#0567c9' : '#35d6ff';
      g.strokeStyle = accent; g.lineWidth = 2; path(p.footprint); g.stroke();
      if (p.handle) {
        const c = p.footprint.map(([a, b]) => toPx(a, b)), cx = c.reduce((s, q) => s + q[0], 0) / c.length, cy = c.reduce((s, q) => s + q[1], 0) / c.length, [hx, hy] = toPx(...p.handle);
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(hx, hy); g.stroke();
        g.beginPath(); g.arc(hx, hy, 7, 0, Math.PI * 2); g.fillStyle = accent; g.fill();
      }
    }
  }, [p.view, size, p.overlay, p.opacity, p.rings, p.footprint, p.handle, p.basemap]);

  const zoomAt = (mx: number, my: number, dz: number) => {
    const v = state.current, z = Math.max(3, Math.min(22, v.z + dz));
    const lon = mercLon(mercX(v.lon, v.z) + mx - size.w / 2, v.z), lat = mercLat(mercY(v.lat, v.z) + my - size.h / 2, v.z);
    p.setView({ z, lon: mercLon(mercX(lon, z) - mx + size.w / 2, z), lat: mercLat(mercY(lat, z) - my + size.h / 2, z) });
  };
  useEffect(() => {
    const el = host.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, -Math.sign(e.deltaY) * Math.min(0.5, Math.abs(e.deltaY) / 200)); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  });
  const down = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('.mapbtn') || e.button !== 0) return;
    const el = host.current!, r = el.getBoundingClientRect(), start = { x: e.clientX, y: e.clientY, v: state.current }; let moved = false;
    const at = (cx: number, cy: number): [number, number] => { const v = state.current; return [mercLat(mercY(v.lat, v.z) + cy - r.top - size.h / 2, v.z), mercLon(mercX(v.lon, v.z) + cx - r.left - size.w / 2, v.z)]; };
    const mx = e.clientX - r.left, my = e.clientY - r.top, from = at(e.clientX, e.clientY);
    let drag: 'move' | 'rotate' | null = null;
    if (!p.picking && p.footprint) {
      const h = p.handle && toPx(...p.handle);
      if (h && Math.hypot(h[0] - mx, h[1] - my) < 12) drag = 'rotate';
      else {
        const q = p.footprint.map(([a, b]) => toPx(a, b));
        let inside = false;
        for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > my) !== (q[j][1] > my) && mx < (q[j][0] - q[i][0]) * (my - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) inside = !inside;
        if (inside) drag = 'move';
      }
    }
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y; if (Math.hypot(dx, dy) > 4) moved = true;
      if (!moved) return;
      if (drag) p.onDrag(drag, from, at(ev.clientX, ev.clientY), false);
      else p.setView({ z: start.v.z, lon: mercLon(mercX(start.v.lon, start.v.z) - dx, start.v.z), lat: mercLat(mercY(start.v.lat, start.v.z) - dy, start.v.z) });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (moved) { if (drag) p.onDrag(drag, from, at(ev.clientX, ev.clientY), true); return; }
      // snap clicks to a property boundary corner within 10 px
      let ll = at(ev.clientX, ev.clientY), best = 10;
      for (const ring of p.rings) for (const q of ring) { const [x, y] = toPx(...q), d = Math.hypot(x - (ev.clientX - r.left), y - (ev.clientY - r.top)); if (d < best) { best = d; ll = q; } }
      p.onClick(ll[0], ll[1], at(ev.clientX, ev.clientY));
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const mark = (lat: number, lon: number, color: string, label: string, check: boolean, key: string) => { const [x, y] = toPx(lat, lon); return <div key={key} className={'pin' + (check ? ' check' : '')} style={{ left: x, top: y, borderColor: color }}><span style={{ background: color }}>{label}</span></div>; };
  return (
    <div ref={host} className={'map' + (p.picking ? ' picking' : '')} onPointerDown={down}>
      {p.basemap === 'grey' && <div ref={under} className="under" />}
      <div ref={tiles} />
      <canvas ref={canvas} />
      {p.markers.map(m => mark(m.lat, m.lon, m.color, m.id, m.check, m.id))}
      {p.pending && mark(p.pending.lat, p.pending.lon, '#ffffff', 'new', false, '_')}
      <div className="zoom mapbtn"><button onClick={() => zoomAt(size.w / 2, size.h / 2, 1)}>+</button><button onClick={() => zoomAt(size.w / 2, size.h / 2, -1)}>−</button></div>
      {err && <div className="maperr">{err}</div>}
      <div className="attr">{source === 'grey' ? 'OpenFreeMap © OpenMapTiles, data from OpenStreetMap' : source === 'none' ? 'No basemap' : source === 'google' ? 'Imagery © Google' : source === 'osm' ? '© OpenStreetMap contributors' : source === 'custom' ? 'Imagery: your tile service' : 'Imagery: Esri, Maxar, Earthstar Geographics, and the GIS User Community'}{p.rings.length > 0 ? ' · Boundaries: Vicmap © State of Victoria, or your layer' : ''}</div>
    </div>
  );
}
