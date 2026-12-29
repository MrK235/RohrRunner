// Gemeinsame Handgriffe für Tests mit mehreren Arbeitsplätzen an einem Projektordner.
import { readdirSync, renameSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { flow, openApp } from './helpers.mjs';
import { folderBackend, removeFolder, temporaryFolder } from '../helpers/folder-backend.mjs';

export const saved = app => app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert');
export const names = path => readdirSync(path).sort();
// Prüft den Inhalt eines Verzeichnisses, sobald laufende Zugriffe fertig sind: Ihre kurzen Sperren stehen zu Recht einen
// Moment darin. Was liegen bleibt, fällt weiterhin auf.
export const contains = async (path, expected, message) => {
  for (let i = 0; i < 100 && names(path).join() !== expected.join(); i++) await new Promise(done => setTimeout(done, 50));
  assert.deepEqual(names(path), expected, message);
};
// Reißt die Verbindung mitten in einem Zugriff ab, bleibt dessen kurze Sperre liegen und gilt noch 30 Sekunden. Damit
// kein Ablauf zufällig so lange wartet, altert sie hier sofort. Die Bearbeitungssperre „sperre.json“ bleibt unberührt.
export const ageShortLocks = path => {
  const old = new Date(Date.now() - 60000);
  for (const file of readdirSync(path, { recursive: true }).filter(name => /.\.sperre\.json$/.test(name)))
    try { utimesSync(join(path, file), old, old); } catch (error) { if (error.code !== 'ENOENT') throw error; }
};
// Hängt den Projektordner aus und wieder ein.
export const unplug = path => { renameSync(path, `${path}-weg`); ageShortLocks(`${path}-weg`); };
export const plug = path => renameSync(`${path}-weg`, path);
// Fenster im Hintergrund hält der Browser an; bedient wird deshalb immer das vordere.
export const turn = app => app.page.bringToFront();
export const lena = { id: 'b-lena', name: 'Lena Brandt', kuerzel: 'LB' }, jonas = { id: 'b-jonas', name: 'Jonas Sommer', kuerzel: 'JS' };
export const chip = app => app.page.$eval('#overviewFolder', button => button.textContent.replace('\u200e', '').trim());
export const closed = app => app.page.waitForFunction(() => !document.getElementById('folderDialog').open);
export const checked = (app, pattern) => app.page.waitForFunction(source => new RegExp(source).test(document.getElementById('folderChecks').textContent), {}, pattern.source);
export const projects = app => app.page.$$eval('.overview-project b', list => list.map(item => item.textContent));
export const use = async (app, path) => {
  if (!await app.count('#folderDialog[open]')) await app.click('#overviewFolder');
  await app.page.$eval('#folderPath', (input, value) => { input.value = value; input.dispatchEvent(new Event('input')); }, path);
  await app.page.waitForFunction(() => !document.getElementById('folderUse').disabled);
  await app.click('#folderUse'); await closed(app);
};
export const create = async (app, values) => {
  await app.click('#overviewNew'); await app.page.waitForSelector('#projectForm[open]');
  for (const [id, text] of Object.entries(values)) await app.field(`#form${id}`, text);
  await app.click('#formSubmit'); await app.page.waitForFunction(() => document.getElementById('overview').hidden); await saved(app);
};

// Zwei Arbeitsplätze: getrennter Browserspeicher, gemeinsamer Ordner. options gilt für den ersten.
export const teamFlow = (session, t, options = {}) => (name, body) => {
  const desktop = extra => ({ files: folderBackend({ delay: 1 }), folder_pick: () => null, finish_close: () => null, cancel_close: () => null, ...options, ...extra });
  const link = { down: false };
  return flow(session, t, name, async first => {
    const path = await temporaryFolder(), context = await first.browser.browser().createBrowserContext(), opened = [];
    const station = async (person, extra = {}) => { const app = await openApp({ ...session, browser: context }, { person, desktop: desktop(extra) }); opened.push(app); return app; };
    try { await body(first, station, path, link); for (const app of opened) assert.deepEqual(app.errors, []); } finally { await context.close(); await first.page.goto('about:blank').catch(() => {}); await removeFolder(path); }
  }, { person: lena, desktop: desktop({ files: switchable(folderBackend({ delay: 1 }), link) }) });
};
// Dateizugriff mit Schalter: link.down trennt nur diesen Arbeitsplatz vom Ordner.
const switchable = (files, link) => Object.fromEntries(Object.entries(files).map(([name, run]) => [name, typeof run !== 'function' ? run : async (...args) => { if (link.down) throw 'Verbindung verloren'; return run(...args); }]));
