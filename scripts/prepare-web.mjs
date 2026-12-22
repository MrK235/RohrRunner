// Stellt die Webversion für GitHub Pages in site/ zusammen.
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { policy } from './csp.mjs';

const root = new URL('../', import.meta.url), site = new URL('site/', root);
// Nur für den Direktstart über file:// beziehungsweise bereits in coolprop-local.js enthalten.
const unused = ['src/worker-bundle.js', 'vendor/coolprop/coolprop.wasm'].map(path => fileURLToPath(new URL(path, root)));

await rm(site, { recursive: true, force: true });
await mkdir(site);
for (const file of ['manifest.webmanifest', 'sw.js']) await cp(new URL(file, root), new URL(file, site));
for (const directory of ['src', 'data', 'icons', 'vendor'])
  await cp(new URL(directory, root), new URL(directory, site), { recursive: true, filter: source => !unused.includes(source) });
const html = await readFile(new URL('index.html', root), 'utf8'), marker = '<meta charset="utf-8">';
if (!html.includes(marker)) throw new Error('Einfügestelle für die Content Security Policy fehlt.');
await writeFile(new URL('index.html', site), html.replace(marker, `${marker}<meta http-equiv="Content-Security-Policy" content="${policy}">`));
console.log('Webversion in site/ vorbereitet.');
