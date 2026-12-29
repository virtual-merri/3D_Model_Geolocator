// Loads each sample in headless Chrome, places it, exports, and saves the ZIPs for check.py.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('/opt/npm-tools/node_modules/playwright');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let failed = 0;
for (const [file, extra] of [['block.3ds', ['brick.png']], ['block.dae', []], ['block7400.fbx', []], ['block7500.fbx', []], ['blockascii.fbx', []], ['blockmax.fbx', []]]) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, acceptDownloads: true }), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https:/, r => r.abort());
  await page.goto('file://' + process.cwd() + '/model-geolocator.html');
  await page.getByText('Start', { exact: true }).click();
  await page.locator('header input[type=file]').first().setInputFiles([file, ...extra].map(f => 'tests/out/' + f));
  await page.locator('.info').waitFor({ timeout: 10000 }).catch(() => {});
  const info = await page.locator('.info').textContent().catch(() => null);
  if (!info) { console.log(file, 'FAILED', errors, await page.locator('.error').textContent().catch(() => '')); failed++; continue; }
  await page.getByLabel('Easting', { exact: true }).fill('320000');
  await page.getByLabel('Northing').fill('5815000');
  await page.getByLabel('Rotation (° anticlockwise)').fill('30');
  await page.getByLabel('Ground level (m AHD)').fill('50');
  await page.getByRole('button', { name: 'Find model' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `tests/out/${file}.png` });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByText('Export ArcGIS package').click()]);
  await dl.saveAs(`tests/out/${file}.zip`);
  console.log(file, '|', info, errors.length ? errors : '');
  if (errors.length) failed++;
  await page.close();
}
await browser.close(); process.exit(failed ? 1 : 0);
