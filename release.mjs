// Archives the current app, raises the build number, stamps today's date and rebuilds.
// Usage: node release.mjs [new-version]
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'fs';
import { execFileSync } from 'child_process';
const old = JSON.parse(readFileSync('version.json', 'utf8'));
const dir = `Archive/v${old.version}_build${old.build}_${old.date}`;
if (existsSync('model-geolocator.html')) { mkdirSync(dir, { recursive: true }); for (const f of ['model-geolocator.html', 'README.md']) copyFileSync(f, `${dir}/${f}`); }
const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(new Date());
writeFileSync('version.json', `{ "version": "${process.argv[2] || old.version}", "build": ${old.build + 1}, "date": "${date}" }\n`);
execFileSync('node', ['build.mjs'], { stdio: 'inherit' });
copyFileSync('dist/model-geolocator.html', 'model-geolocator.html');
