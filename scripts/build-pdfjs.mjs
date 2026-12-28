// Erzeugt vendor/pdfjs/ aus dem npm-Paket pdfjs-dist. PDF.js erscheint nur noch als ES-Modul; der Direktstart
// über file:// braucht klassische Skripte. Aufruf: npm run build:pdfjs
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url), source = new URL('node_modules/pdfjs-dist/', root), target = new URL('vendor/pdfjs/', root);
const path = url => fileURLToPath(url);
const { version } = JSON.parse(readFileSync(new URL('package.json', source), 'utf8'));
mkdirSync(target, { recursive: true });

const banner = `/* PDF.js ${version}, Apache-2.0, siehe LICENSE. Erzeugt durch scripts/build-pdfjs.mjs. */`;
const common = { bundle: true, minify: true, format: 'iife', platform: 'browser', target: ['chrome111', 'firefox115', 'safari16.4'], banner: { js: banner },
  legalComments: 'none', logLevel: 'warning', define: { 'import.meta.url': '""' } };
await build({ ...common, entryPoints: [path(new URL('legacy/build/pdf.mjs', source))], globalName: 'pdfjsLib', outfile: path(new URL('pdf.min.js', target)) });
await build({ ...common, entryPoints: [path(new URL('legacy/build/pdf.worker.mjs', source))], outfile: path(new URL('pdf.worker.min.js', target)) });

// Decoder für JBIG2- und JPEG-2000-Bilder, wie sie in gescannten Plänen vorkommen. Als Skript eingebettet, weil file:// keine Dateien nachladen darf;
// die App lädt es erst, wenn eine PDF einen Decoder verlangt.
const decoders = Object.fromEntries(['jbig2.wasm', 'openjpeg.wasm'].map(name => [name, readFileSync(new URL(`wasm/${name}`, source)).toString('base64')]));
writeFileSync(new URL('pdf.decoders.js', target), `${banner}\nwindow.RohrRunnerPdfDecoders = ${JSON.stringify(decoders)};\n`);
copyFileSync(new URL('LICENSE', source), new URL('LICENSE', target));
for (const name of ['LICENSE_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_PDFJS_JBIG2', 'LICENSE_PDFJS_OPENJPEG'])
  copyFileSync(new URL(`wasm/${name}`, source), new URL(name, target));
console.log(`vendor/pdfjs/ aus pdfjs-dist ${version} erzeugt.`);
