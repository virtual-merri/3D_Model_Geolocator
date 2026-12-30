import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { makeCrs, project, unproject, gridConvergence } from './geo';
import { solve, Settings, SolvePoint } from './transform';
import type { V3 } from './math';
import { Adjust, Model, Placement, Raw, finish, texKey, toWorld } from './model';
import { parseFbx } from './fbx';
import { parse3ds } from './tds';
import { parseDae } from './dae';
import { Camera, Renderer, basis, matrix, screen, pick, planImage } from './renderer';
import { MapView, Basemap, Overlay, Ring } from './MapView';
import { AddressBox } from './AddressBox';
import { lotAt, lotBox, modelBox, quarterTurn, square } from './align';
import { boundaries, DEFAULT_BOUNDARIES } from './boundaries';
import { BaseData, FALLBACK, loadScene } from './scene';
import { Ground, groundAt } from './terrain';
import { Info, packageZip, offsets } from './export';

declare const APP_VERSION: string, APP_BUILD: number, BUILD_DATE: string;
const BUILD = `Version ${APP_VERSION} · Build ${APP_BUILD} · ${BUILD_DATE}`;
const COLORS = ['#ff5d5d', '#4dd2ff', '#7bed6a', '#ffb830', '#d38bff', '#ff8ad0', '#f4f45a', '#5affc8'];
interface Point { id: number; local: V3 | null; lat: number | null; lon: number | null }

const stored = <T,>(key: string, d: T): T => { try { const v = localStorage.getItem('mg.' + key); return v ? JSON.parse(v) : d; } catch { return d; } };
const store = (key: string, v: unknown) => { try { localStorage.setItem('mg.' + key, JSON.stringify(v)); } catch { /* private window */ } };
function download(blob: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000); }

function Num(p: { label: string; value: number | null; onChange: (v: number | null) => void; step?: number; digits?: number }) {
  const [text, setText] = useState<string | null>(null);
  return <label>{p.label}<input type="number" step={p.step ?? 0.1} aria-label={p.label} value={text ?? (p.value === null ? '' : +p.value.toFixed(p.digits ?? 3))}
    onChange={e => { setText(e.target.value); const v = e.target.value === '' ? null : Number(e.target.value); if (v === null || isFinite(v)) p.onChange(v); }} onBlur={() => setText(null)} /></label>;
}

function App() {
  const [splash, setSplash] = useState(true);
  const [raw, setRaw] = useState<{ name: string; raw: Raw } | null>(null);
  const [files, setFiles] = useState<Map<string, Uint8Array>>(() => new Map());
  const [adj, setAdj] = useState<Adjust>({ unit: null, up: 'asis', mirror: false });
  const [epsg, setEpsg] = useState(() => stored('epsg', 7855));
  const [datum, setDatum] = useState('AHD');
  const [place, setPlace] = useState<Placement | null>(null);
  const [ground, setGround] = useState<number | null>(null);
  const [sink, setSink] = useState(0);
  const [autoGround, setAutoGround] = useState(true);
  const [terrain, setTerrain] = useState<{ key: string; hit: Ground | null; error: string } | null>(null);
  const [retry, setRetry] = useState(0);
  const [squaring, setSquaring] = useState(false);
  const [squareMsg, setSquareMsg] = useState<{ text: string; warn: boolean } | null>(null);
  const [found, setFound] = useState<{ lat: number; lon: number } | null>(null);
  const [base, setBase] = useState<BaseData | null>(null);
  const [points, setPoints] = useState<Point[]>([]);
  const [picking, setPicking] = useState<{ id: number; step: 'model' | 'map' } | null>(null);
  const [info, setInfo] = useState<Info>({ name: '', address: '', appNo: '', status: 'Proposed' });
  const [perMaterial, setPerMaterial] = useState(false);
  const [view, setView] = useState(() => stored('view', { lat: -37.7680, lon: 144.9615, z: 18 }));
  const [basemap, setBasemap] = useState<Basemap>(() => stored<Basemap>('basemap', 'esri'));
  const [tileUrl, setTileUrl] = useState(() => stored('tileUrl', ''));
  const [boundUrl, setBoundUrl] = useState(() => { const v = stored<string>('boundUrl', ''); return v === DEFAULT_BOUNDARIES ? '' : v; });
  const [showBounds, setShowBounds] = useState(true);
  const [rings, setRings] = useState<Ring[]>([]);
  const [boundMsg, setBoundMsg] = useState('');
  const [opacity, setOpacity] = useState(0.75);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [exported, setExported] = useState<{ xy: string; elevation: string } | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null), markers = useRef<HTMLDivElement>(null);
  const renderer = useRef<Renderer | null>(null), cam = useRef<Camera>({ target: [0, 0, 0], yaw: -Math.PI / 2, pitch: 0.6, dist: 50 }), dirty = useRef(true);
  const dragStart = useRef<Placement | null>(null);

  const crs = makeCrs(epsg)!;
  useEffect(() => { loadScene().then(setBase); }, []);
  useEffect(() => { store('epsg', epsg); store('view', view); store('basemap', basemap); store('tileUrl', tileUrl); store('boundUrl', boundUrl); }, [epsg, view, basemap, tileUrl, boundUrl]);

  const model: Model | null = useMemo(() => {
    if (!raw) return null;
    try { return finish(raw.name, raw.raw, files, adj); } catch (e: any) { setTimeout(() => setError(e.message)); return null; }
  }, [raw, files, adj]);
  const plan = useMemo(() => model ? planImage(model) : null, [model]);
  const fit = () => {
    if (!model) return;
    const c = canvas.current!, half = 25 * Math.PI / 180, narrow = Math.min(half, Math.atan(Math.tan(half) * (c.clientWidth || 1) / (c.clientHeight || 1)));
    cam.current = { target: [0, 0, model.size[2] / 2], yaw: -2.2, pitch: 0.6, dist: Math.max(Math.hypot(...model.size) / 2 / Math.sin(narrow) * 1.05, 2) }; dirty.current = true;
  };

  // ---- loading
  async function load(list: File[]) {
    setError('');
    const main = list.find(f => /\.(fbx|3ds|dae)$/i.test(f.name));
    const extra: Map<string, Uint8Array> = new Map(files);
    try {
      for (const f of list) if (f !== main && /\.(png|jpe?g|bmp|gif|tga|tiff?|webp)$/i.test(f.name)) extra.set(texKey(f.name), new Uint8Array(await f.arrayBuffer()));
      if (!main) {
        if (extra.size === files.size) throw new Error('Choose an .fbx, .3ds or .dae file (add its texture images at the same time).');
        setFiles(extra); return;
      }
      setBusy(`Reading ${main.name}…`);
      await new Promise(r => setTimeout(r, 30));
      const ext = main.name.split('.').pop()!.toLowerCase(), buf = await main.arrayBuffer();
      const parsed = ext === 'fbx' ? await parseFbx(buf) : ext === '3ds' ? parse3ds(buf) : parseDae(new TextDecoder().decode(buf));
      const reset: Adjust = { unit: null, up: 'asis', mirror: false };
      const m = finish(main.name, parsed, extra, reset);
      setTerrain(null); setFiles(extra); setAdj(reset); setRaw({ name: main.name, raw: parsed }); setPoints([]); setPicking(null);
      setInfo(i => ({ ...i, name: main.name.replace(/\.[^.]+$/, '') }));
      if (m.georeferenced) {
        setPlace({ e: m.origin[0], n: m.origin[1], z: m.origin[2], rot: 0, scale: 1 }); setGround(m.origin[2]); setAutoGround(false); setSink(0);
        const [lat, lon] = unproject(m.origin[0], m.origin[1], crs); setView({ lat, lon, z: 19 });
      } else { const [e, n] = project(view.lat, view.lon, crs); setPlace({ e, n, z: 0, rot: 0, scale: 1 }); setGround(null); setAutoGround(true); setSink(0); }
    } catch (e: any) { setError(e.message || String(e)); }
    setBusy('');
  }
  useEffect(() => {
    if (!model) return;
    try {
      if (!renderer.current) { renderer.current = new Renderer(canvas.current!); renderer.current.onChange = () => { dirty.current = true; }; }
      renderer.current.setModel(model); fit();
    } catch (e: any) { setError(e.message); }
  }, [model]);

  // ---- 3D view
  const live = useRef({ points, model }); live.current = { points, model };
  useEffect(() => {
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const c = canvas.current, r = renderer.current; if (!c || !r) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2), w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; dirty.current = true; }
      if (!dirty.current) return; dirty.current = false;
      r.render(cam.current);
      const M = matrix(cam.current, c.clientWidth, c.clientHeight), host = markers.current!; host.textContent = '';
      for (const p of live.current.points) {
        const s = p.local && screen(M, p.local, c.clientWidth, c.clientHeight); if (!s) continue;
        const el = document.createElement('div'); el.className = 'pin'; el.style.left = `${s[0]}px`; el.style.top = `${s[1]}px`; el.style.borderColor = COLORS[(p.id - 1) % COLORS.length];
        const t = document.createElement('span'); t.style.background = el.style.borderColor; t.textContent = String(p.id); el.appendChild(t); host.appendChild(el);
      }
    };
    raf = requestAnimationFrame(frame); return () => cancelAnimationFrame(raf);
  }, []);
  useEffect(() => { dirty.current = true; }, [points]);
  useEffect(() => {
    const c = canvas.current!;
    const wheel = (e: WheelEvent) => { e.preventDefault(); cam.current.dist *= Math.exp(Math.sign(e.deltaY) * 0.12); dirty.current = true; };
    c.addEventListener('wheel', wheel, { passive: false }); return () => c.removeEventListener('wheel', wheel);
  }, []);
  const down3d = (e: React.PointerEvent) => {
    const c = canvas.current!, r = c.getBoundingClientRect(), panning = e.button !== 0 || e.shiftKey; let last = [e.clientX, e.clientY], moved = 0;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - last[0], dy = ev.clientY - last[1]; last = [ev.clientX, ev.clientY]; moved += Math.abs(dx) + Math.abs(dy);
      const k = cam.current;
      if (panning) { const b = basis(k), s = k.dist / r.height; k.target = k.target.map((v, i) => v - b.right[i] * dx * s + b.up[i] * dy * s) as V3; }
      else { k.yaw -= dx * 0.008; k.pitch = Math.max(-1.5, Math.min(1.55, k.pitch + dy * 0.008)); }
      dirty.current = true;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up);
      if (moved > 4 || panning || !model || picking?.step !== 'model') return;
      const hit = pick(model, cam.current, ev.clientX - r.left, ev.clientY - r.top, r.width, r.height);
      if (!hit) return;
      setPoints(ps => ps.map(p => p.id === picking.id ? { ...p, local: hit } : p)); setPicking({ id: picking.id, step: 'map' });
    };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  // ---- placement
  const z = ground === null ? null : ground - sink;
  const placed: Placement | null = place && { ...place, z: z ?? 0 };
  const corners = useMemo(() => {
    if (!model || !place) return null;
    const w = toWorld(place), [x, y] = [Math.max(model.size[0] / 2, 0.5), Math.max(model.size[1] / 2, 0.5)];
    const ll = (px: number, py: number) => { const q = w(px, py, 0); return unproject(q[0], q[1], crs); };
    return { footprint: [ll(-x, -y), ll(x, -y), ll(x, y), ll(-x, y)] as Ring, handle: ll(0, y + Math.max(3, y * 0.35)), overlay: [ll(-x, y), ll(x, y), ll(-x, -y)] as [number, number][] };
  }, [model, place, epsg]);
  // ---- ground level from the terrain, following the model until a level is typed in
  const groundPoints = useMemo(() => {
    if (!model || !place) return null;
    const w = toWorld(place), x = model.size[0] / 2, y = model.size[1] / 2;
    return [[0, 0], [-x, -y], [x, -y], [x, y], [-x, y]].map(([px, py]) => { const q = w(px, py, 0); const [lat, lon] = unproject(q[0], q[1], crs); return [+lon.toFixed(7), +lat.toFixed(7)] as [number, number]; });
  }, [model, place, epsg]);
  const groundKey = groundPoints ? JSON.stringify(groundPoints) : '';
  useEffect(() => {
    if (!autoGround || !groundPoints || !base) return;
    let cancelled = false;
    const t = setTimeout(() => {
      groundAt(base, groundPoints)
        .then(hit => { if (!cancelled) { setGround(hit.z); setTerrain({ key: groundKey, hit, error: '' }); } })
        .catch(e => { if (!cancelled) { setGround(null); setTerrain({ key: groundKey, hit: null, error: e?.message || String(e) }); } });
    }, 500);
    return () => { cancelled = true; clearTimeout(t); };
  }, [autoGround, groundKey, base, retry, raw]);
  const reading = autoGround && !!groundKey && terrain?.key !== groundKey;
  const overlay: Overlay | null = useMemo(() => plan && corners ? { img: plan.img, corners: corners.overlay } : null, [plan, corners]);

  const onDrag = (kind: 'move' | 'rotate', from: [number, number], to: [number, number], done: boolean) => {
    if (!place) return;
    const s = dragStart.current ?? (dragStart.current = place);
    const a = project(from[0], from[1], crs), b = project(to[0], to[1], crs);
    if (kind === 'move') setPlace({ ...s, e: s.e + b[0] - a[0], n: s.n + b[1] - a[1] });
    else setPlace({ ...s, rot: ((s.rot + (Math.atan2(b[1] - s.n, b[0] - s.e) - Math.atan2(a[1] - s.n, a[0] - s.e)) * 180 / Math.PI) % 360 + 360) % 360 });
    if (done) dragStart.current = null;
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input,select,textarea')) return;
      const d = e.shiftKey ? 1 : 0.1, r = e.shiftKey ? 5 : 0.5;
      const k: Record<string, [number, number, number]> = { ArrowLeft: [-d, 0, 0], ArrowRight: [d, 0, 0], ArrowUp: [0, d, 0], ArrowDown: [0, -d, 0], '[': [0, 0, r], ']': [0, 0, -r], '{': [0, 0, r], '}': [0, 0, -r] };
      const m = k[e.key]; if (!m) return;
      e.preventDefault(); setPlace(p => p && { ...p, e: p.e + m[0], n: p.n + m[1], rot: (p.rot + m[2] + 360) % 360 });
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => { setExported(null); }, [model, place, ground, sink, epsg, info]);

  // ---- square to property
  const walls = useMemo(() => model && modelBox(model.meshes), [model]);
  useEffect(() => { setSquaring(false); setSquareMsg(null); }, [model]);
  useEffect(() => {
    if (!squaring) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setSquaring(false); };
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc);
  }, [squaring]);
  const startSquare = () => {
    setPicking(null); setSquareMsg(null); setShowBounds(true); setSquaring(s => !s);
    if (view.z < 17) setView({ ...view, z: 18 });
  };
  const squareAt = (lat: number, lon: number) => {
    if (!walls || !place) return;
    const ring = lotAt(rings, lat, lon);
    if (!ring) { setSquareMsg({ text: rings.length ? 'No property there. Click inside a boundary.' : 'Boundaries are not showing yet. Wait for them to load, then click again.', warn: true }); return; }
    const lot = lotBox(ring.map(([a, b]) => project(a, b, crs)));
    const pose = square(walls, lot, place.rot, place.scale);
    setPlace({ ...place, ...pose }); setSquaring(false);
    const size = (x: number, y: number) => `${Math.max(x, y).toFixed(1)} × ${Math.min(x, y).toFixed(1)} m`;
    const big = walls.a * walls.b > 0 && (Math.max(walls.a, walls.b) > Math.max(lot.a, lot.b) + 0.5 || Math.min(walls.a, walls.b) > Math.min(lot.a, lot.b) + 0.5);
    setSquareMsg({ text: `Squared and centred. Building ${size(walls.a, walls.b)}, property ${size(lot.a, lot.b)}.${big ? ' The building is larger than this property: check the units or the lot.' : ''} Use Turn 90° to change which way it faces, then drag it for setbacks.`, warn: big });
  };

  // ---- control points
  const matched = points.filter(p => p.local && p.lat !== null);
  const fitResult = useMemo(() => {
    if (matched.length < 2) return null;
    const cfg: Settings = { mode: '2d', level: [1, 0, 0, 0, 1, 0, 0, 0, 1], lockScale: true, vertical: 'none', groundElevation: null, groundLocalZ: 0, verticalOffset: 0, nudgeE: 0, nudgeN: 0, nudgeRot: 0, tolerance: 0.5 };
    const pts: SolvePoint[] = matched.map(p => { const [e, n] = project(p.lat!, p.lon!, crs); return { id: String(p.id), local: p.local!, e, n, h: null, role: 'control' }; });
    return solve(pts, cfg, model ? Math.hypot(model.size[0], model.size[1]) : 0);
  }, [points, epsg, model]);
  const solution = fitResult && !('error' in fitResult) ? fitResult : null;
  const applyFit = () => solution && setPlace({ e: solution.t[0], n: solution.t[1], z: 0, rot: (Math.atan2(solution.R[3], solution.R[0]) * 180 / Math.PI + 360) % 360, scale: 1 });
  const addPoint = () => { setSquaring(false); const id = points.reduce((m, p) => Math.max(m, p.id), 0) + 1; setPoints([...points, { id, local: null, lat: null, lon: null }]); setPicking({ id, step: 'model' }); };
  const onMapClick = (lat: number, lon: number, at: [number, number]) => {
    if (squaring) { squareAt(...at); return; }
    if (picking?.step !== 'map') return;
    setPoints(ps => ps.map(p => p.id === picking.id ? { ...p, lat, lon } : p)); setPicking(null);
  };

  // ---- property boundaries for the current view
  useEffect(() => {
    if (!showBounds || view.z < 16.5 || !base) { setRings([]); setBoundMsg(showBounds && view.z < 16.5 ? 'Zoom in to see property boundaries.' : ''); return; }
    let cancelled = false;
    const t = setTimeout(() => {
      const d = 360 / (256 * 2 ** view.z) * 700, dLat = d * Math.cos(view.lat * Math.PI / 180);
      boundaries(boundUrl.trim() || base.parcels, view.lat - dLat, view.lon - d, view.lat + dLat, view.lon + d, boundUrl.trim() ? '1=1' : base.where)
        .then(r => { if (!cancelled) { setRings(r); setBoundMsg(''); } })
        .catch(e => { if (!cancelled) { setRings([]); setBoundMsg(`Property boundaries did not load (${e.message}).`); } });
    }, 400);
    return () => { cancelled = true; clearTimeout(t); };
  }, [view, showBounds, boundUrl, base]);

  // ---- export and project files
  const doExport = () => {
    if (!model || !placed) return;
    setError(''); setBusy('Building the ArcGIS package…');
    setTimeout(() => {
      try { const out = packageZip(model, placed, crs, { info, datum, perMaterial, build: `3D Model Geolocator ${BUILD}` }); download(out.blob, out.name); setExported(offsets(placed)); }
      catch (e: any) { setError(e.message); }
      setBusy('');
    }, 30);
  };
  const saveProject = () => download(new Blob([JSON.stringify({ app: '3d-model-geolocator', model: raw?.name, adj, epsg, datum, place, ground, autoGround, sink, points, info }, null, 2)], { type: 'application/json' }), `${info.name || 'model'}.placement.json`);
  const openProject = async (f: File) => {
    try {
      const j = JSON.parse(await f.text());
      if (j.app !== '3d-model-geolocator') throw new Error('Not a placement file from this app.');
      if (raw && j.model !== raw.name) setError(`This placement was saved for ${j.model}; you have ${raw.name} loaded.`);
      setAdj(j.adj); setEpsg(j.epsg); setDatum(j.datum); setPlace(j.place); setGround(j.ground); setAutoGround(j.autoGround ?? j.ground === null); setTerrain(null); setRetry(r => r + 1); setSink(j.sink); setPoints(j.points); setInfo(j.info);
      if (j.place) { const [lat, lon] = unproject(j.place.e, j.place.n, makeCrs(j.epsg)!); setView({ lat, lon, z: 19 }); }
    } catch (e: any) { setError(e.message); }
  };
  const zoomToModel = () => { if (!place) return; const [lat, lon] = unproject(place.e, place.n, crs); setView({ lat, lon, z: 19.5 }); };
  const bringHere = () => { const [e, n] = project(view.lat, view.lon, crs); setPlace(p => p && { ...p, e, n }); };

  const hint = picking ? (picking.step === 'model' ? `Point ${picking.id}: click a corner on the 3D model.` : `Point ${picking.id}: click the same corner on the map (it snaps to boundary corners).`) : '';
  return (
    <div className="app" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); load([...e.dataTransfer.files]); }}>
      {splash && <div className="splash"><div>
        <h1>3D Model Geolocator</h1>
        <p>Place FBX, 3DS and COLLADA building models on the map, then export them for ArcGIS Pro and ArcGIS Online. Your files stay on this computer.</p>
        <p className="build dim">{BUILD}</p>
        <button className="primary" onClick={() => setSplash(false)}>Start</button>
      </div></div>}
      <header>
        <b>3D Model Geolocator</b>
        <label className="btn primary">Load model + textures<input type="file" multiple hidden accept=".fbx,.3ds,.dae,.png,.jpg,.jpeg,.bmp,.gif,.tga,.tif,.tiff" onChange={e => { load([...e.target.files!]); e.target.value = ''; }} /></label>
        <span className="hint">{busy || hint}</span>
        <label className="btn">Open placement<input type="file" hidden accept=".json" onChange={e => { e.target.files![0] && openProject(e.target.files![0]); e.target.value = ''; }} /></label>
        <button disabled={!place} onClick={saveProject}>Save placement</button>
        <button className="primary" disabled={!model || !placed || ground === null || reading || !!busy} title={reading ? 'Reading the ground level' : ground === null ? 'Enter the ground level first' : ''} onClick={doExport}>Export ArcGIS package</button>
      </header>
      {error && <div className="error"><span>{error}</span><button onClick={() => setError('')}>Dismiss</button></div>}
      {exported && <div className="done"><span>Exported. In ArcGIS Pro:<br />
        1. <b>Import 3D Objects</b> the .dae into an empty 3D Object class in this MGA zone, with XY Offset <b>{exported.xy}</b> and Elevation Offset <b>{exported.elevation}</b>.<br />
        2. <b>Create 3D Object Scene Layer Content</b> with output WGS 1984, then upload the .slpk to ArcGIS Online.<br />
        Full steps and the building details script are in the ZIP (import_guide.txt, add_details.py).</span><button onClick={() => setExported(null)}>Dismiss</button></div>}
      <main>
        <div className="viewer">
          <canvas ref={canvas} onPointerDown={down3d} onContextMenu={e => e.preventDefault()} />
          <div className="markers" ref={markers} />
          {!model && <div className="empty"><b>Drop a .fbx, .3ds or .dae file here</b><span className="dim">Select or drop its texture images at the same time.</span></div>}
          {model && <><div className="toolbar"><button onClick={fit}>Fit view</button></div>
            <div className="info">{model.name} · {model.triangles.toLocaleString('en-AU')} triangles · {model.size.map(v => v.toFixed(1)).join(' × ')} m</div></>}
        </div>
        <div className="right">
          <MapView view={view} setView={setView} basemap={basemap} googleKey="" tileUrl={tileUrl} markers={points.filter(p => p.lat !== null).map(p => ({ id: String(p.id), lat: p.lat!, lon: p.lon!, color: COLORS[(p.id - 1) % COLORS.length], check: false })).concat(found ? [{ id: '★', lat: found.lat, lon: found.lon, color: '#e5484d', check: false }] : [])}
            pending={null} overlay={overlay} opacity={opacity} rings={rings} footprint={corners?.footprint ?? null} handle={corners?.handle ?? null} onDrag={onDrag} onClick={onMapClick} picking={squaring || picking?.step === 'map'} />
          <div className="mapbar">
            <AddressBox near={view} onPick={f => { setFound(f && { lat: f.lat, lon: f.lon }); if (f) setView({ lat: f.lat, lon: f.lon, z: 19 }); }} />
            <select aria-label="Basemap" value={basemap} onChange={e => setBasemap(e.target.value as Basemap)}><option value="esri">Esri imagery</option><option value="custom">My imagery layer</option><option value="grey">Grey vector</option><option value="osm">OpenStreetMap</option><option value="none">No basemap</option></select>
            <label><input type="checkbox" checked={showBounds} onChange={e => setShowBounds(e.target.checked)} /> Boundaries</label>
            <label>Model <input type="range" min="0" max="1" step="0.05" value={opacity} onChange={e => setOpacity(+e.target.value)} /></label>
            <button disabled={!place} onClick={zoomToModel}>Find model</button>
            <button disabled={!place} onClick={bringHere}>Bring model here</button>
          </div>
          {boundMsg && <div className="sel">{boundMsg}</div>}
        </div>
        <aside>
          <h3>Position</h3>
          {!model && <p className="dim">Load a model to begin.</p>}
          {model && place && <>
            <p className="dim">Drag the model on the map, drag the round handle to rotate. Arrow keys move 0.1 m (Shift 1 m); [ and ] rotate.</p>
            <div className="pair"><Num label="Easting" value={place.e} onChange={v => v !== null && setPlace({ ...place, e: v })} /><Num label="Northing" value={place.n} onChange={v => v !== null && setPlace({ ...place, n: v })} /></div>
            <Num label="Rotation (° anticlockwise)" value={place.rot} step={0.5} onChange={v => v !== null && setPlace({ ...place, rot: v })} />
            <div className="pair"><Num label={`Ground level (m ${datum})`} value={ground} onChange={v => { setGround(v); setAutoGround(false); }} /><Num label="Sink below ground (m)" value={sink} onChange={v => setSink(v ?? 0)} /></div>
            {autoGround && reading && <p className="dim">Reading the ground level from the terrain…</p>}
            {autoGround && !reading && terrain?.hit && <p className={terrain.hit.source === 'dtm' ? 'dim' : 'warn'}>Ground from {terrain.hit.name}. Under the building it ranges {terrain.hit.low.toFixed(2)} to {terrain.hit.high.toFixed(2)} m.</p>}
            {autoGround && !reading && terrain?.error && <p className="warn">The terrain could not be read ({terrain.error}). Type the ground level from your survey, or <button onClick={() => { setTerrain(null); setRetry(r => r + 1); }}>try again</button></p>}
            {!autoGround && <p className="dim"><button onClick={() => { setTerrain(null); setAutoGround(true); setRetry(r => r + 1); }}>Use terrain level</button></p>}
            {!autoGround && ground === null && <p className="warn">Enter the ground level to enable export.</p>}
            <div className="pair"><button className={squaring ? 'primary' : ''} onClick={startSquare}>{squaring ? 'Cancel' : 'Square to property'}</button>
              <button onClick={() => walls && setPlace({ ...place, ...quarterTurn(walls, place, place.scale) })}>Turn 90°</button></div>
            {squaring && <p className="warn">Click inside the property on the map.</p>}
            {squareMsg && <p className={squareMsg.warn ? 'warn' : 'dim'}>{squareMsg.text}</p>}
            <p className="dim">Grid convergence here: {gridConvergence(place.e, place.n, crs).toFixed(2)}°.</p>

            <h3>Match corners</h3>
            <button onClick={addPoint}>Add a corner pair</button>
            {points.length > 0 && <table className="pts"><tbody>{points.map(p => <tr key={p.id}>
              <td><button className="chip" style={{ background: COLORS[(p.id - 1) % COLORS.length] }} onClick={() => { setSquaring(false); setPicking({ id: p.id, step: 'model' }); }} title="Re-pick">{p.id}</button></td>
              <td>{p.local ? 'model ✓' : 'model …'}</td><td>{p.lat !== null ? 'map ✓' : 'map …'}</td>
              <td>{solution?.residuals.find(r => r.id === String(p.id))?.h.toFixed(2) ?? ''}{solution && p.local && p.lat !== null ? ' m' : ''}</td>
              <td><button aria-label={`Remove point ${p.id}`} onClick={() => { setPoints(points.filter(q => q.id !== p.id)); if (picking?.id === p.id) setPicking(null); }}>×</button></td></tr>)}</tbody></table>}
            {fitResult && 'error' in fitResult && <p className="warn">{fitResult.error}</p>}
            {solution && <>
              {solution.messages.map(m => <p className="warn" key={m}>{m}</p>)}
              <button className="primary" onClick={applyFit}>Snap model to these {matched.length} points</button></>}

            <h3>Building details</h3>
            {(['name', 'address', 'appNo', 'status'] as const).map(k => <label key={k}>{{ name: 'Name', address: 'Address', appNo: 'Planning application no.', status: 'Status' }[k]}<input value={info[k]} onChange={e => setInfo({ ...info, [k]: e.target.value })} /></label>)}
            <label className="row"><input type="checkbox" checked={perMaterial} onChange={e => setPerMaterial(e.target.checked)} /> Position-check shapefile: one feature per material</label>

            <details open={model.missing.length > 0 || model.notes.length > 0}><summary>Model fixes</summary>
              <p className="dim">Units: {model.unitSource}.</p>
              <label>Units<select value={adj.unit ?? ''} onChange={e => { setAdj({ ...adj, unit: e.target.value === '' ? null : +e.target.value }); setPoints([]); }}>
                <option value="">As declared</option><option value="1">Metres</option><option value="0.01">Centimetres</option><option value="0.001">Millimetres</option><option value="0.3048">Feet</option><option value="0.0254">Inches</option></select></label>
              <label>Up axis<select value={adj.up} onChange={e => { setAdj({ ...adj, up: e.target.value as Adjust['up'] }); setPoints([]); }}>
                <option value="asis">As declared</option><option value="y2z">Tip up (it is lying on its back)</option><option value="z2y">Tip back (it is face down)</option><option value="flip">Turn upside down</option></select></label>
              <label className="row"><input type="checkbox" checked={adj.mirror} onChange={e => { setAdj({ ...adj, mirror: e.target.checked }); setPoints([]); }} /> Mirror left/right</label>
              {model.missing.length > 0 && <p className="warn">Missing textures: {model.missing.join(', ')}. Load them with the button above.</p>}
              {model.notes.map(n => <p className="warn" key={n}>{n}</p>)}
            </details>
          </>}
          <details><summary>Map and coordinate settings</summary>
            <label>Coordinate system<select value={epsg} onChange={e => {
              const next = +e.target.value;
              if (place) { const [lat, lon] = unproject(place.e, place.n, crs), [x, y] = project(lat, lon, makeCrs(next)!); setPlace({ ...place, e: x, n: y }); }
              setEpsg(next);
            }}><option value={7855}>GDA2020 MGA zone 55</option><option value={7854}>GDA2020 MGA zone 54</option><option value={28355}>GDA94 MGA zone 55</option><option value={28354}>GDA94 MGA zone 54</option></select></label>
            <label>Height datum label<select value={datum} onChange={e => setDatum(e.target.value)}><option>AHD</option><option>Unspecified</option></select></label>
            <label>My imagery layer (tiled MapServer URL)<input value={tileUrl} placeholder="https://…/MapServer" onChange={e => setTileUrl(e.target.value)} /></label>
            <label>Property boundary layer (blank: from the web scene)<input value={boundUrl} placeholder="https://…/FeatureServer" onChange={e => setBoundUrl(e.target.value)} /></label>
          </details>
        </aside>
      </main>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
