// Web scene and terrain wiring, against stand-ins for the scene item, the feature service and the ArcGIS SDK.
// The live services are not contacted.
import { createRequire } from 'module';
import { readFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('/opt/npm-tools/node_modules/playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0; const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, extra); if (!ok) failed++; };

const scene = { operationalLayers: [{ title: 'Group', layerType: 'GroupLayer', layers: [{ title: 'Vicmap Property', layerType: 'ArcGISFeatureLayer', url: 'https://example.test/Prop/FeatureServer/0', layerDefinition: { definitionExpression: "lga = 'X'" } }] }],
  ground: { layers: [{ url: 'https://example.test/WorldElevation3D/Terrain3D/ImageServer', title: 'World' }, { url: 'https://example.test/dtm/ImageServer', title: 'Test DTM' }] } };
// ground = 50 m plus a slope to the east; mode "outside" has no DTM data; "down" fails every query
const fakeSdk = `window.$arcgis = { import: async () => [
  class { constructor(o) { this.url = o.url } async queryElevation(g, o) { window.queries = (window.queries || 0) + 1;
    if (window.mode === 'down') throw new Error('service unavailable');
    const world = /WorldElevation3D/.test(this.url);
    return { geometry: { points: g.points.map(([x, y]) => [x, y, window.mode === 'outside' && !world ? o.noDataValue : (world ? 40 : 50) + (x - 144.96) * 1000]) } }; } },
  class { constructor(o) { Object.assign(this, o) } } ] };`;

async function run(stored) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 } }), errors = [], queries = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https:/, r => {
    const u = r.request().url();
    if (u.includes('/content/items/')) return r.fulfill({ json: scene, headers: { 'access-control-allow-origin': '*' } });
    if (u.includes('/query?')) { queries.push(new URL(u)); return r.fulfill({ json: { features: [] }, headers: { 'access-control-allow-origin': '*' } }); }
    if (u.startsWith('https://js.arcgis.com/')) return r.fulfill({ body: fakeSdk, contentType: 'text/javascript' });
    return r.abort();
  });
  if (stored) await page.addInitScript(v => localStorage.setItem('mg.boundUrl', JSON.stringify(v)), stored);
  await page.goto('file://' + process.cwd() + '/model-geolocator.html'); await page.getByText('Start', { exact: true }).click();
  await page.locator('header input[type=file]').first().setInputFiles(['tests/out/block.3ds', 'tests/out/brick.png']); await page.locator('.info').waitFor();
  return { page, errors, queries };
}
const old = 'https://services-ap1.arcgis.com/P744lA0wf4LlBZ84/ArcGIS/rest/services/Vicmap_Property/FeatureServer';
const { page, errors, queries } = await run(old);
const ground = () => page.getByLabel('Ground level (m AHD)').inputValue();
const exp = page.getByRole('button', { name: 'Export ArcGIS package' });
const wait = () => page.waitForTimeout(1200);
await wait();
const q = queries.at(-1);
check('boundaries use the scene layer and filter', q?.pathname === '/Prop/FeatureServer/0/query' && q.searchParams.get('where') === "lga = 'X'", q?.href.slice(0, 80));
check('old stored default is dropped', await page.getByLabel(/Property boundary layer/).inputValue() === '');
const g0 = +await ground();
check('ground filled from the DTM', g0 > 50 && g0 < 53 && await page.getByText(/Ground from Test DTM/).count() === 1, g0);
check('export enabled', await exp.isEnabled());
await page.locator('header b').click(); await page.keyboard.press('Shift+ArrowRight');
check('export waits while the level is re-read', await exp.isDisabled());
await wait(); check('ground follows the model', +await ground() > g0, await ground());
await page.getByLabel('Ground level (m AHD)').fill('12.3'); await page.keyboard.press('Tab'); await page.locator('header b').click(); await page.keyboard.press('Shift+ArrowRight'); await wait();
check('typed level is kept', await ground() === '12.3');
await page.evaluate(() => window.mode = 'outside'); await page.getByRole('button', { name: 'Use terrain level' }).click(); await wait();
check('world terrain used outside the DTM', +await ground() > 40 && +await ground() < 43 && await page.getByText(/World Terrain/).count() === 1, await ground());
await page.evaluate(() => window.mode = 'down'); await page.locator('header b').click(); await page.keyboard.press('Shift+ArrowRight'); await wait();
check('failure clears the level and blocks export', await ground() === '' && await exp.isDisabled() && await page.getByText(/could not be read/).count() === 1);
await page.evaluate(() => window.mode = ''); await page.getByRole('button', { name: 'try again' }).click(); await wait();
check('try again recovers', +await ground() > 50);
await page.locator('header input[type=file]').first().setInputFiles(['tests/out/block.3ds', 'tests/out/brick.png']); await wait(); await page.locator('header input[type=file]').first().setInputFiles(['tests/out/block.3ds', 'tests/out/brick.png']); await wait();
check('reloading a model reads the ground again', await ground() !== '' && await exp.isEnabled());
await page.getByLabel('Basemap').selectOption('none'); await page.waitForTimeout(200);
check('no basemap removes tiles', await page.locator('.map img').count() === 0);
check('no page errors', !errors.length, errors.join('; '));

// the copy built in to the app agrees with the scene settings
const src = readFileSync('src/scene.ts', 'utf8');
check('fallback holds the council filter', src.includes("prop_lga_code IN ('351','') OR prop_lga_code IS NULL"));
await browser.close(); process.exit(failed ? 1 : 0);
