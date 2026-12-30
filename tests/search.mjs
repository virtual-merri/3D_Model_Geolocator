// Address search and grey basemap wiring, against stand-ins. The live services are not contacted.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('/opt/npm-tools/node_modules/playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
let failed = 0; const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, extra); if (!ok) failed++; };
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } }), errors = [], queries = [];
page.on('pageerror', e => errors.push(e.message));
const cors = { 'access-control-allow-origin': '*' };
const fakeMap = `window.maplibregl = { Map: class { constructor(o) { window.glMaps = (window.glMaps || 0) + 1; window.glStyle = o.style; o.container.appendChild(document.createElement('canvas')); }
  on() {} resize() {} jumpTo(c) { window.glView = c; } remove() { window.glMaps--; } } };`;
let many = true, empty = false;
await page.route(/^https:/, r => {
  const u = r.request().url();
  if (u.includes('/Vicmap_Address/FeatureServer/0?')) return r.fulfill({ json: { fields: [{ name: 'objectid' }, { name: 'ezi_address' }] }, headers: cors });
  if (u.includes('/Vicmap_Address/FeatureServer/0/query')) { queries.push(new URL(u));
    const a = (s, x, y) => ({ attributes: { ezi_address: s }, geometry: { x, y } });
    return r.fulfill({ json: { features: empty ? [] : many ? [a('90 BELL STREET HEIDELBERG HEIGHTS 3081', 145.06, -37.74), a('90 BELL STREET COBURG 3058', 144.965, -37.743)] : [a("1 O'HEA STREET COBURG 3058", 144.97, -37.75)] }, headers: cors }); }
  if (u.startsWith('https://unpkg.com/maplibre-gl')) return r.fulfill({ body: u.endsWith('.js') ? fakeMap : '', contentType: u.endsWith('.js') ? 'text/javascript' : 'text/css' });
  return r.abort();
});
await page.goto('file://' + process.cwd() + '/model-geolocator.html'); await page.getByText('Start', { exact: true }).click();
const box = page.getByLabel('Address search');
const view = () => page.evaluate(() => JSON.parse(localStorage.getItem('mg.view')));
await box.fill('90 Bell St'); await box.press('Enter'); await page.waitForTimeout(500);
const where = queries.at(-1).searchParams.get('where');
check('abbreviation expanded, number anchored', where.startsWith("ezi_address LIKE '90%BELL%STREET%'") && !where.includes("'%90%") && !where.includes('UPPER'), where);
check('first try is limited to the area around the view', queries.length === 1 && queries[0].searchParams.get('geometryType') === 'esriGeometryEnvelope');
const items = await page.locator('.search li button').allTextContents();
check('nearest match listed first', items.length === 2 && items[0].includes('COBURG'), JSON.stringify(items));
await page.locator('.search li button').first().click(); await page.waitForTimeout(300);
let v = await view();
check('map goes to the address and marks it', Math.abs(v.lat + 37.743) < 1e-6 && v.z === 19 && await page.locator('.pin').count() === 1);
many = false; await box.fill("1 O'Hea St"); await box.press('Enter'); await page.waitForTimeout(500);
check('quote does not break the query; single hit goes straight there', queries.at(-1).searchParams.get('where').includes("O%HEA") && Math.abs((await view()).lat + 37.75) < 1e-6);
empty = true; queries.length = 0; await box.fill('5 Nowhere Rd'); await box.press('Enter'); await page.waitForTimeout(500);
const widths = queries.map(q => q.searchParams.get('geometry')?.split(',').map(Number)).map(g => g ? +(g[2] - g[0]).toFixed(2) : 0);
check('widens near, further, then statewide with a prefix match only', JSON.stringify(widths) === '[0.12,0.7,0]' && queries[2].searchParams.get('where') === "ezi_address LIKE '5%NOWHERE%ROAD%'", JSON.stringify(widths));
check('says nothing was found', await page.getByText(/No address found/).count() === 1);
await page.getByLabel('Basemap').selectOption('grey'); await page.waitForTimeout(500);
let gl = await page.evaluate(() => ({ n: window.glMaps, style: window.glStyle, view: window.glView, tiles: document.querySelectorAll('.map img').length }));
check('grey vector map shown, no image tiles', gl.n === 1 && gl.style.endsWith('/positron') && gl.tiles === 0 && gl.view.zoom === 18 && Math.abs(gl.view.center[1] + 37.75) < 1e-6, JSON.stringify(gl));
await page.getByRole('button', { name: '+' }).click(); await page.waitForTimeout(200);
check('grey map follows zoom', await page.evaluate(() => window.glView.zoom) === 19);
await page.getByLabel('Basemap').selectOption('esri'); await page.waitForTimeout(300);
check('grey map removed when switching back', await page.evaluate(() => window.glMaps) === 0 && await page.locator('.under').count() === 0);
check('no page errors', !errors.length, errors.join('; '));
await browser.close(); process.exit(failed ? 1 : 0);
