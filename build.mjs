// Bundles everything into one self-contained HTML file.
import { createRequire } from 'module';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
const require = createRequire(import.meta.url);
let esbuild; try { esbuild = require('esbuild'); } catch { esbuild = require('/opt/npm-tools/node_modules/esbuild'); }
const V = JSON.parse(readFileSync('version.json', 'utf8'));
const app = (await esbuild.build({ entryPoints: ['src/App.tsx'], bundle: true, minify: true, write: false, format: 'iife', target: 'es2022', jsx: 'transform', nodePaths: ['/opt/npm-tools/node_modules'],
  define: { 'process.env.NODE_ENV': '"production"', APP_VERSION: JSON.stringify(V.version), APP_BUILD: String(V.build), BUILD_DATE: JSON.stringify(V.date) } })).outputFiles[0].text;
mkdirSync('dist', { recursive: true });
writeFileSync('dist/model-geolocator.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>3D Model Geolocator</title><style>${readFileSync('src/styles.css', 'utf8')}</style></head><body><div id="root"></div><script>${app.replace(/<\/script/g, '<\\/script')}</script></body></html>`);
console.log('built dist/model-geolocator.html');
