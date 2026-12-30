// Square to property: the geometry on its own, then the button and map click in the app.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { build } = require('/opt/npm-tools/node_modules/esbuild');
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
let failed = 0; const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, extra); if (!ok) failed++; };
const bundle = await build({ entryPoints: ['src/align.ts'], bundle: true, write: false, format: 'esm' });
const A = await import('data:text/javascript,' + encodeURIComponent(bundle.outputFiles[0].text));

const rad = d => d * Math.PI / 180, spin = ([x, y], d, o = [0, 0]) => [o[0] + x * Math.cos(rad(d)) - y * Math.sin(rad(d)), o[1] + x * Math.sin(rad(d)) + y * Math.cos(rad(d))];
const rect = (w, h) => [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
// walls of a 20 x 8 building, drawn 30° askew and 3 m off its own origin
const walls = c => { const p = []; c.forEach((a, i) => { const b = c[(i + 1) % 4]; p.push(...a, 0, ...b, 0, ...b, 6, ...a, 0, ...b, 6, ...a, 6); }); return [{ material: 0, positions: Float64Array.from(p), uvs: null }]; };
const m = A.modelBox(walls(rect(20, 8).map(q => spin(q, 30, [3, 1]))));
check('building measured along its walls', Math.abs(Math.max(m.a, m.b) - 20) < 0.01 && Math.abs(Math.min(m.a, m.b) - 8) < 0.01, `${m.a.toFixed(2)} ${m.b.toFixed(2)}`);
// a 12 x 40 lot turned 17°
const centre = [320000, 5815000], lot = A.lotBox(rect(12, 40).map(q => spin(q, 17, centre)));
for (const current of [0, 100, 190, 280]) {
  const pose = A.square(m, lot, current);
  const placed = rect(20, 8).map(q => spin(spin(q, 30, [3, 1]), pose.rot, [pose.e, pose.n]));
  const inLot = placed.map(([x, y]) => spin([x - centre[0], y - centre[1]], -17));
  const ok = inLot.every(([x, y]) => Math.abs(Math.abs(x) - 4) < 0.01 && Math.abs(Math.abs(y) - 10) < 0.01);
  check(`square and centred on the lot, long sides together (from ${current}°)`, ok, pose.rot.toFixed(1));
  const t = A.quarterTurn(m, pose), c0 = spin(m.centre, pose.rot, [pose.e, pose.n]), c1 = spin(m.centre, t.rot, [t.e, t.n]);
  if (current === 0) check('quarter turn keeps the middle still', Math.hypot(c0[0] - c1[0], c0[1] - c1[1]) < 1e-6 && Math.abs(((t.rot - pose.rot + 360) % 360) - 90) < 1e-9);
}
const ring = (s, o) => rect(s, s).map(q => [o[0] + q[1], o[1] + q[0]]);
check('smallest property under the click wins', A.lotAt([ring(10, [0, 0]), ring(2, [0, 0])], 0.1, 0.1)[0][0] === -1 && A.lotAt([ring(2, [0, 0])], 5, 5) === null);

// in the app: one 30 x 60 m lot around the default view, turned 25°
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } }), errors = [];
page.on('pageerror', e => errors.push(e.message));
const lat = -37.768, lon = 144.9615, k = 111320;
const ringLonLat = rect(30, 60).map(q => spin(q, 25)).map(([x, y]) => [lon + x / k / Math.cos(rad(lat)), lat + y / k]);
await page.route(/^https:/, r => r.request().url().includes('/FeatureServer/0/query') ? r.fulfill({ json: { features: [{ geometry: { rings: [[...ringLonLat, ringLonLat[0]]] } }] }, headers: { 'access-control-allow-origin': '*' } }) : r.abort());
await page.goto('file://' + process.cwd() + '/model-geolocator.html'); await page.getByText('Start', { exact: true }).click();
await page.locator('header input[type=file]').first().setInputFiles(['tests/out/block.3ds', 'tests/out/brick.png']); await page.locator('.info').waitFor();
await page.getByLabel('Basemap').selectOption('none'); await page.waitForTimeout(900);
const val = async l => +(await page.getByLabel(l, { exact: true }).inputValue());
const e0 = await val('Easting');
await page.getByRole('button', { name: 'Square to property' }).click();
const box = await page.locator('.map').boundingBox();
await page.mouse.click(box.x + box.width / 2 + 25, box.y + box.height / 2 + 40); await page.waitForTimeout(300);
const rot = await val('Rotation (° anticlockwise)'), off = ((rot - 25) % 90 + 90) % 90;
check('click squares the model to the lot', Math.min(off, 90 - off) < 2.5 && await page.getByText(/Squared and centred/).count() === 1, rot);
await page.getByRole('button', { name: 'Turn 90°' }).click(); await page.waitForTimeout(200);
check('turn button adds 90°', Math.abs(((await val('Rotation (° anticlockwise)') - rot + 360) % 360) - 90) < 0.01);
await page.getByRole('button', { name: 'Square to property' }).click(); await page.keyboard.press('Escape');
check('escape cancels', await page.getByText('Click inside the property').count() === 0);
check('no page errors', !errors.length, errors.join('; '));
await browser.close(); process.exit(failed ? 1 : 0);
