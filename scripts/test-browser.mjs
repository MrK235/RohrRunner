// Bedient die Anwendung in einem installierten Browser. Aufruf: npm run test:browser [-- Dateien]
import { run } from 'node:test';
import { spec } from 'node:test/reporters';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
// Die längsten zuerst, damit am Ende nicht eine einzelne Datei den Rest aufhält.
const all = ['editor', 'folder', 'layout', 'export', 'sharing', 'forms', 'storage', 'overview', 'pdf', 'offline'].map(name => `tests/browser/${name}.test.mjs`);
const chosen = process.argv.slice(2);
// Jede Datei öffnet bis zu vier Browser (siehe parallel() in tests/browser/helpers.mjs). Mehr als etwa ein Browser je
// zwei Kerne macht den Gesamtlauf nicht schneller, sondern nur einzelne Abläufe langsam und unzuverlässig.
const cores = availableParallelism(), files = Number(process.env.ROHRRUNNER_TEST_FILES) || (cores >= 16 ? Math.floor(cores / 8) : Math.max(1, cores - 1));

const started = performance.now();
let failed = false;
run({ files: (chosen.length ? chosen : all).map(file => resolve(root, file)), concurrency: files })
  .on('test:fail', ({ todo }) => { if (!todo) failed = true; })
  .on('end', () => {
    console.log(`Browser-Tests in ${Math.round((performance.now() - started) / 1000)} s, ${files} ${files === 1 ? 'Datei' : 'Dateien'} gleichzeitig.`);
    process.exitCode = failed ? 1 : 0;
  })
  .compose(spec)
  .pipe(process.stdout);
