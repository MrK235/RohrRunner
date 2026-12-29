// Gemeinsame Handgriffe für Tests mit mehreren Arbeitsplätzen an einem Projektordner.
import { readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { flow, openApp } from './helpers.mjs';
import { folderBackend, removeFolder, temporaryFolder } from '../helpers/folder-backend.mjs';

export const saved = app => app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert', { timeout: 8000 });
export const names = path => readdirSync(path).sort();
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
    const path = await temporaryFolder(), context = await first.browser.createBrowserContext(), opened = [];
    const station = async (person, extra = {}) => { const app = await openApp({ ...session, browser: context }, { person, desktop: desktop(extra) }); opened.push(app); return app; };
    try { await body(first, station, path, link); for (const app of opened) assert.deepEqual(app.errors, []); } finally { await context.close(); await first.page.goto('about:blank').catch(() => {}); await removeFolder(path); }
  }, { person: lena, desktop: desktop({ files: switchable(folderBackend({ delay: 1 }), link) }) });
};
// Dateizugriff mit Schalter: link.down trennt nur diesen Arbeitsplatz vom Ordner.
const switchable = (files, link) => Object.fromEntries(Object.entries(files).map(([name, run]) => [name, typeof run !== 'function' ? run : async (...args) => { if (link.down) throw 'Verbindung verloren'; return run(...args); }]));
