// Alle Prüfungen vor einer Veröffentlichung mit einem Aufruf: npm run check
// Was sich nicht gegenseitig ausbremst, läuft nebeneinander; die Browser-Tests folgen allein, weil sie den Rechner auslasten.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(fileURLToPath(new URL('..', import.meta.url))), node = process.execPath;
const run = ([name, command, args, options = {}]) => new Promise(done => {
  const started = performance.now(), child = spawn(command, args, { cwd: root, ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data; });
  const finish = (state, note = '') => {
    console.log(`${{ ok: '✔', skipped: '–', failed: '✖' }[state]} ${name} (${Math.round((performance.now() - started) / 1000)} s)${note}`);
    if (state === 'failed') console.log(output);
    done(state !== 'failed');
  };
  child.on('error', error => (options.optional && error.code === 'ENOENT' ? finish('skipped', ' übersprungen: Rust ist nicht installiert') : finish('failed', ` ${error.message}`)));
  child.on('exit', code => finish(code === 0 ? 'ok' : 'failed'));
});

const started = performance.now(), results = await Promise.all([
  ['Formatierung', node, ['node_modules/prettier/bin/prettier.cjs', '--check', 'src/*.js']],
  ['Rechenkern, Speicher und Oberfläche', node, ['--test', '--test-reporter=spec', 'tests/*.test.mjs']],
  ['Review-Regressionen', node, ['scripts/review-audit.mjs']],
  ['Dateizugriff der Desktop-App', 'cargo', ['test', '--lib'], { cwd: resolve(root, 'src-tauri'), optional: true }]
].map(run));
results.push(await run(['Abläufe im Browser', node, ['scripts/test-browser.mjs']]));
const passed = results.every(Boolean);
console.log(`${passed ? 'Alles bestanden' : 'Es gibt Fehler'} nach ${Math.round((performance.now() - started) / 1000)} s.`);
process.exitCode = passed ? 0 : 1;
