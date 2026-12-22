// Prüfwert aller offline gehaltenen Bibliotheken. Er steht im Namen des Offline-Caches (sw.js): Ändert sich eine
// Bibliothek, entsteht ein neuer Cache. Aktualisieren mit: node scripts/vendor-hash.mjs --write
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url), worker = new URL('sw.js', root);
export function vendorHash() {
  const hash = createHash('sha256');
  for (const [, path] of readFileSync(worker, 'utf8').matchAll(/'\.\/(vendor\/[^']+)'/g)) hash.update(path).update(readFileSync(new URL(path, root)));
  return hash.digest('hex').slice(0, 10);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const value = vendorHash();
  if (process.argv.includes('--write')) writeFileSync(worker, readFileSync(worker, 'utf8').replace(/(VENDOR_HASH = ')[^']*/, `$1${value}`));
  console.log(value);
}
