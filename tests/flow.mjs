// Interaction test: textures, drag, rotate, corner matching, save/open, and re-import of the exported COLLADA.
import { createRequire } from 'module';
import { execSync } from 'child_process';
const { chromium } = createRequire(import.meta.url)('/opt/npm-tools/node_modules/playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true }), errors = [];
let failed = 0; const check = (name, ok, extra = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, extra); if (!ok) failed++; };
page.on('pageerror', e => errors.push(e.message));
await page.route(/^https:/, r => r.abort());
const open = async () => { await page.goto('file://' + process.cwd() + '/model-geolocator.html'); await page.getByText('Start', { exact: true }).click(); };
const load = async files => { await page.locator('header input[type=file]').first().setInputFiles(files); await page.locator('.info').waitFor(); await page.waitForTimeout(500); };
const val = async l => +(await page.getByLabel(l, { exact: true }).inputValue());
await open(); await load(['tests/out/block.3ds', 'tests/out/brick.png']);
await page.screenshot({ path: 'tests/out/loaded.png' });
await page.getByRole('button', { name: 'Find model' }).click(); await page.waitForTimeout(300);
const box = await page.locator('.map').boundingBox(), cx = box.x + box.width / 2, cy = box.y + box.height / 2;
const e0 = await val('Easting'), n0 = await val('Northing');
await page.mouse.move(cx - 8, cy + 8); await page.mouse.down(); await page.mouse.move(cx + 52, cy - 22, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(200);
const de = await val('Easting') - e0, dn = await val('Northing') - n0;
check('drag moves model east and north', de > 1 && dn > 0.5 && de / dn > 1.6 && de / dn < 2.4, `${de.toFixed(2)} ${dn.toFixed(2)}`);
await page.locator('header b').click(); await page.keyboard.press('Shift+ArrowRight'); await page.waitForTimeout(100);
check('arrow key nudges 1 m', Math.abs(await val('Easting') - e0 - de - 1) < 0.01);
// rotate with the handle: it sits north of the centre, so dragging it west turns the model anticlockwise
await page.getByRole('button', { name: 'Find model' }).click(); await page.waitForTimeout(300);
const perM = 256 * 2 ** 19.5 / 40075016.7 / Math.cos(37.768 * Math.PI / 180), up = (7 + Math.max(3, 7 * 0.35)) * perM;
await page.mouse.move(cx + up * 0.022, cy - up); await page.mouse.down(); await page.mouse.move(cx - up, cy, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(200);
const r = await val('Rotation (° anticlockwise)'); check('handle rotates anticlockwise', r > 80 && r < 100, r);
// match two model corners to two map clicks
const before = await val('Rotation (° anticlockwise)');
const canvas = page.locator('.viewer canvas'), cb = await canvas.boundingBox();
await page.getByRole('button', { name: 'Fit view' }).click();
const tryPick = async (fx, fy) => page.mouse.click(cb.x + cb.width * fx, cb.y + cb.height * fy);
await page.getByRole('button', { name: 'Add a corner pair' }).click(); await tryPick(0.45, 0.5);
await page.waitForTimeout(100); await page.mouse.click(cx - 150, cy + 100);
await page.getByRole('button', { name: 'Add a corner pair' }).click(); await tryPick(0.65, 0.5);
await page.waitForTimeout(100); await page.mouse.click(cx + 150, cy + 100);
await page.waitForTimeout(300);
const rows = await page.locator('.pts tr').allTextContents();
check('two corner pairs matched', rows.length === 2 && rows.every(r => r.includes('model ✓') && r.includes('map ✓')), JSON.stringify(rows));
const snap = page.getByRole('button', { name: /Snap model to these/ });
if (await snap.count()) { await snap.click(); check('snap changes placement', Math.abs(await val('Rotation (° anticlockwise)') - before) > 0.1 || Math.abs(await val('Easting') - e0) > 0.1); }
else check('solver offered or explained', await page.locator('aside .warn').count() > 0);
await page.getByLabel('Easting', { exact: true }).fill('320100'); await page.getByLabel('Northing').fill('5815100');
await page.getByLabel('Rotation (° anticlockwise)').fill('75'); await page.getByLabel('Ground level (m AHD)').fill('48.5'); await page.getByLabel('Sink below ground (m)').fill('1.5');
const save = async (label, path) => { const [dl] = await Promise.all([page.waitForEvent('download'), page.getByText(label).click()]); await dl.saveAs(path); };
await save('Export ArcGIS package', 'tests/out/flow.zip'); await save('Save placement', 'tests/out/flow.json');
await page.getByLabel('Easting', { exact: true }).fill('1'); await page.locator('header b').click();
await page.locator('header input[type=file]').nth(1).setInputFiles('tests/out/flow.json'); await page.waitForTimeout(300);
check('placement file restores', await val('Easting') === 320100 && await val('Rotation (° anticlockwise)') === 75);
// the exported COLLADA is georeferenced: loading it again must land in the same place
execSync('rm -rf tests/out/rt && mkdir -p tests/out/rt && cd tests/out/rt && unzip -q ../flow.zip');
await open(); await load(['tests/out/rt/block.dae', 'tests/out/rt/textures/brick.png']);
const E = await val('Easting'), N = await val('Northing'), Z = await val('Ground level (m AHD)');
// anchor is the centre of the rotated model's grid-aligned extent
const c = Math.cos(75 * Math.PI / 180), s = Math.sin(75 * Math.PI / 180);
const pts = [[0, 0], [20, 0], [20, 8], [8, 8], [8, 14], [0, 14]].map(([x, y]) => [320100 + c * (x - 10) - s * (y - 7), 5815100 + s * (x - 10) + c * (y - 7)]);
const mid = i => (Math.min(...pts.map(p => p[i])) + Math.max(...pts.map(p => p[i]))) / 2;
check('re-import is auto-placed', Math.abs(E - mid(0)) < 0.002 && Math.abs(N - mid(1)) < 0.002 && Math.abs(Z - 47) < 0.002, `${E} ${N} ${Z}`);
check('no missing textures', await page.getByText(/Missing textures/).count() === 0);
await page.screenshot({ path: 'tests/out/reimport.png' });
check('no page errors', !errors.length, errors.join('; '));
await browser.close(); process.exit(failed ? 1 : 0);
