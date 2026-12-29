import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, renameSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { start, flow, openApp, parallel } from './helpers.mjs';
import { folderBackend, removeFolder, temporaryFolder } from '../helpers/folder-backend.mjs';

const session = await start();
test.after(() => session.stop());

const saved = app => app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert', { timeout: 8000 });
const names = path => readdirSync(path).sort();
// Fenster im Hintergrund hält der Browser an; bedient wird deshalb immer das vordere.
const turn = app => app.page.bringToFront();
const lena = { id: 'b-lena', name: 'Lena Brandt', kuerzel: 'LB' }, jonas = { id: 'b-jonas', name: 'Jonas Sommer', kuerzel: 'JS' };
const chip = app => app.page.$eval('#overviewFolder', button => button.textContent.replace('\u200e', '').trim());
const closed = app => app.page.waitForFunction(() => !document.getElementById('folderDialog').open);
const checked = (app, pattern) => app.page.waitForFunction(source => new RegExp(source).test(document.getElementById('folderChecks').textContent), {}, pattern.source);
const projects = app => app.page.$$eval('.overview-project b', list => list.map(item => item.textContent));
const use = async (app, path) => {
  if (!await app.count('#folderDialog[open]')) await app.click('#overviewFolder');
  await app.page.$eval('#folderPath', (input, value) => { input.value = value; input.dispatchEvent(new Event('input')); }, path);
  await app.page.waitForFunction(() => !document.getElementById('folderUse').disabled);
  await app.click('#folderUse'); await closed(app);
};
const create = async (app, values) => {
  await app.click('#overviewNew'); await app.page.waitForSelector('#projectForm[open]');
  for (const [id, text] of Object.entries(values)) await app.field(`#form${id}`, text);
  await app.click('#formSubmit'); await app.page.waitForFunction(() => document.getElementById('overview').hidden); await saved(app);
};

test('Gemeinsamer Projektordner', { concurrency: parallel(4) }, async t => {
  // Zwei Arbeitsplätze: getrennter Browserspeicher, gemeinsamer Ordner.
  const team = (name, body) => flow(session, t, name, async first => {
    const path = await temporaryFolder(), context = await first.browser.createBrowserContext(), opened = [];
    const station = async (person, extra = {}) => { const app = await openApp({ ...session, browser: context }, { person, desktop: { files: folderBackend({ delay: 1 }), finish_close: () => null, cancel_close: () => null, ...extra } }); opened.push(app); return app; };
    try { await body(first, station, path); for (const app of opened) assert.deepEqual(app.errors, []); } finally { await context.close(); await removeFolder(path); }
  }, { person: lena, desktop: { files: folderBackend({ delay: 1 }), folder_pick: () => null, finish_close: () => null, cancel_close: () => null } });
  await Promise.all([
    team('Einrichten, kopieren und am zweiten Arbeitsplatz dasselbe sehen', async (a, station, path) => {
      await a.page.waitForSelector('#folderDialog[open]');
      assert.equal(await a.page.$eval('#folderUse', button => button.disabled), true);
      await a.page.keyboard.press('Escape'); await closed(a);
      assert.equal(await chip(a), 'Nur dieser Rechner');
      await a.sample(); await a.field('#projectName', 'Altbestand'); await saved(a);
      await a.projectList(); await a.click('#overviewFolder');
      await use(a, path);
      assert.equal(await chip(a), `${path}verbunden`);
      await a.page.waitForFunction(() => document.querySelector('.overview-project b')?.textContent === 'Altbestand');
      assert.match(await a.text('#toastText'), /^1 Rohrnetz in den Projektordner kopiert/);
      assert.match(await a.text('.overview-card small'), /^R513A · 20,0 kW · 2 Kühlstellen$/, 'Kopfdaten ohne das ganze Rohrnetz');
      await create(a, { Customer: 'Musterkauf', Name: 'Umbau Nord', Plant: 'NK' });
      const b = await station(jonas); await b.page.waitForSelector('#folderDialog[open]');
      await b.page.$eval('#folderPath', (input, value) => { input.value = value; input.dispatchEvent(new Event('input')); }, path);
      await checked(b, /RohrRunner-Projektordner gefunden/);
      assert.deepEqual(await b.page.$$eval('#folderPeopleList span', list => list.map(item => item.textContent)), ['Lena Brandt']);
      await b.click('#folderUse'); await closed(b);
      await b.page.waitForFunction(() => document.querySelectorAll('.overview-project').length === 2);
      assert.deepEqual((await projects(b)).sort(), ['Altbestand', 'Umbau Nord']);
      assert.deepEqual(await b.page.$$eval('.overview-filter .overview-short', list => list.map(item => item.textContent)), ['JS', 'LB'], 'beide Bearbeiter erscheinen, auch ohne eigenes Projekt');
      assert.deepEqual(JSON.parse(readFileSync(join(path, 'bearbeiter.json'), 'utf8')).bearbeiter.map(item => item.name).sort(), ['Jonas Sommer', 'Lena Brandt']);
      assert.deepEqual(names(join(path, 'Musterkauf', 'Umbau Nord')), ['NK', 'projekt.json']);
      await b.page.reload({ waitUntil: 'load' }); await b.page.waitForSelector('.overview-project');
      assert.equal(await chip(b), `${path}verbunden`, 'nach dem Neustart wieder verbunden');
    }),
    team('Beide ändern dieselbe Anlage: Der zweite wird gefragt, nichts geht verloren', async (a, station, path) => {
      await use(a, path); await create(a, { Customer: 'Musterkauf', Name: 'Umbau', Plant: 'NK' });
      const b = await station(jonas); await use(b, path); await b.page.waitForSelector('.overview-project');
      await b.click('.overview-plant'); await b.page.waitForFunction(() => document.getElementById('overview').hidden);
      await turn(a); await a.tool('start'); await a.plan(200, 400); await saved(a);
      await turn(b); await b.tool('start'); await b.plan(600, 500);
      await b.page.waitForSelector('#conflictNotice:not(.hidden)');
      assert.match(await b.text('#conflictText'), /an einem anderen Arbeitsplatz geändert/);
      assert.match(await b.text('#saveState'), /anderer Arbeitsplatz/);
      await b.click('[data-conflict="copy"]'); await saved(b);
      assert.deepEqual(names(join(path, 'Musterkauf', 'Umbau')), ['NK', 'NK · Kopie', 'projekt.json']);
      const start = file => JSON.parse(readFileSync(join(path, 'Musterkauf', 'Umbau', file, `${file}.rohrrunner`), 'utf8')).nodes[0].x;
      assert.ok(Math.abs(start('NK') - 200) < 3 && Math.abs(start('NK · Kopie') - 600) < 3, 'beide Stände sind erhalten');
      const header = JSON.parse(readFileSync(join(path, 'Musterkauf', 'Umbau', 'NK', 'anlage.json'), 'utf8'));
      assert.deepEqual([header.bearbeiter.name, header.changedBy.name], ['Lena Brandt', 'Lena Brandt']);
    }),
    team('Name ändern gilt für alle, Ausgeschiedene lassen sich ausblenden, vergebene Kürzel nicht verwenden', async (a, station, path) => {
      await use(a, path); await create(a, { Customer: 'Musterkauf', Name: 'Umbau', Plant: 'NK' });
      const b = await station(jonas); await use(b, path); await b.page.waitForSelector('.overview-project');
      await turn(a); await a.projectList(); await a.click('.overview-top [data-person-button]');
      await a.field('#personName', 'Lena Brandt-Vogt'); await a.field('#personKuerzel', 'JS'); await a.click('#personSave');
      await a.page.waitForFunction(() => /JS gehört schon Jonas Sommer/.test(document.getElementById('personError').textContent));
      await a.field('#personKuerzel', 'LV'); await a.click('#personSave');
      await a.page.waitForFunction(() => !document.getElementById('personDialog').open);
      await turn(b); await b.page.reload({ waitUntil: 'load' }); await b.page.waitForSelector('.overview-project');
      assert.match(await b.text('#overviewDetails dl'), /BearbeiterLena Brandt-Vogt/, 'bestehende Projekte zeigen den neuen Namen');
      await b.click('#overviewFolder'); await b.page.waitForSelector('#folderPeopleList .quiet');
      assert.deepEqual(await b.page.$$eval('#folderPeopleList li', rows => rows.map(row => [row.querySelector('span').textContent, Boolean(row.querySelector('button'))])), [['Lena Brandt-Vogt', true], ['Jonas Sommer (Sie)', false]]);
      await b.click('#folderPeopleList .quiet'); await b.page.waitForSelector('#folderPeopleList .inactive');
      await b.page.keyboard.press('Escape'); await closed(b);
      await b.click('#overviewNew'); await b.page.waitForSelector('#projectForm[open]');
const options = () => b.page.$$eval('#formPerson option', list => list.map(item => item.textContent));
      assert.deepEqual(await options(), ['Nicht angegeben', 'Jonas Sommer (Sie)'], 'neue Projekte bieten Ausgeblendete nicht an');
      await b.page.keyboard.press('Escape');
      await b.page.$$eval('#overviewDetails button', buttons => buttons.find(button => button.textContent === 'Angaben bearbeiten').click()); await b.page.waitForSelector('#projectForm[open]');
      assert.deepEqual([await options(), await b.page.$eval('#formPerson', select => select.selectedOptions[0].textContent)], [['Nicht angegeben', 'Jonas Sommer (Sie)', 'Lena Brandt-Vogt'], 'Lena Brandt-Vogt'], 'wo sie eingetragen ist, bleibt sie stehen');
    }),
    team('Ungeeignete Ordner werden erklärt, ein Unterordner angeboten', async (a, station, path) => {
      await a.page.waitForSelector('#folderDialog[open]');
      const type = value => a.page.$eval('#folderPath', (input, text) => { input.value = text; input.dispatchEvent(new Event('input')); }, value);
      await type(join(path, 'fehlt')); await checked(a, /nicht gefunden/);
      mkdirSync(join(path, 'Büro')); writeFileSync(join(path, 'Büro', 'Brief.txt'), 'x');
      await type(join(path, 'Büro')); await checked(a, /enthält andere Dateien/);
      assert.equal(await a.page.$eval('#folderUse', button => button.disabled), true);
      await a.click('#folderSub'); await closed(a);
      assert.equal(await chip(a), `${join(path, 'Büro', 'RohrRunner')}verbunden`);
      assert.deepEqual(names(join(path, 'Büro')), ['Brief.txt', 'RohrRunner']);
      await a.click('#overviewFolder'); await a.page.waitForSelector('#folderLeave:not([hidden])'); await a.page.waitForFunction(() => !document.getElementById('folderUse').disabled);
      await a.click('#folderLeave'); await closed(a);
      assert.equal(await chip(a), 'Nur dieser Rechner');
      assert.equal(await a.page.evaluate(async () => (await RohrRunnerStore.create().list()).length), 0);
    }),
    team('Fehlt der Ordner beim Start, wird nichts lokal gespeichert; später geht es ohne Neustart weiter', async (a, station, path) => {
      await use(a, path); await create(a, { Customer: 'Musterkauf', Name: 'Umbau', Plant: 'NK' });
      renameSync(path, `${path}-weg`);
      await a.page.reload({ waitUntil: 'load' });
      await a.page.waitForSelector('.overview-recover button');
      assert.equal(await chip(a), `${path}nicht erreichbar`);
      assert.equal(await a.page.evaluate(async () => (await RohrRunnerStore.create().list()).length), 0);
      renameSync(`${path}-weg`, path);
      await a.click('.overview-recover button'); await a.page.waitForSelector('.overview-project');
      assert.equal(await chip(a), `${path}verbunden`);
      assert.deepEqual(await projects(a), ['Umbau']);
    }),
    team('Löschen legt in den Papierkorb, Änderungen anderer erscheinen von selbst', async (a, station, path) => {
      await use(a, path); await create(a, { Customer: 'Musterkauf', Name: 'Umbau', Plant: 'NK' });
      const b = await station(jonas); await use(b, path); await b.page.waitForSelector('.overview-project');
      await turn(a); await a.projectList(); await a.click('#overviewDetails [data-project-action="delete"]'); await a.page.waitForSelector('#confirmDialog[open]');
      assert.match(await a.text('#confirmMessage'), /für alle Bearbeiter löschen\? Es wird in den Papierkorb des Projektordners verschoben/);
      await a.click('#confirmAccept');
      await a.page.waitForFunction(() => !document.querySelector('.overview-plant'));
      assert.match(names(join(path, '_Papierkorb'))[0], /^\d{4}-\d\d-\d\d NK$/);
      await turn(b); await b.page.waitForFunction(() => !document.querySelector('.overview-plant'), { timeout: 20000 });
    }),
    team('Schließen wartet auf das Speichern und fragt nach, wenn es scheitert', async (a, station, path) => {
      const calls = [], files = folderBackend(), b = await station(jonas, { files, finish_close: () => { calls.push('schließen'); return null; }, cancel_close: () => { calls.push('anhalten'); return null; } });
      await use(b, path); await create(b, { Customer: 'Musterkauf', Name: 'Umbau', Plant: 'NK' });
      await b.tool('start'); await b.plan(200, 400);
      await b.page.evaluate(() => window.dispatchEvent(new Event('rohrrunner-close')));
      while (!calls.length) await new Promise(done => setTimeout(done, 30));
      assert.deepEqual(calls, ['schließen']);
      assert.equal(JSON.parse(readFileSync(join(path, 'Musterkauf', 'Umbau', 'NK', 'NK.rohrrunner'), 'utf8')).nodes.length, 1, 'die letzte Änderung ist gespeichert');
      calls.length = 0; renameSync(path, `${path}-weg`);
      await b.tool('endpoint'); await b.plan(600, 400);
      await b.page.evaluate(() => window.dispatchEvent(new Event('rohrrunner-close')));
      await b.page.waitForSelector('#confirmDialog[open]');
      assert.deepEqual([calls, await b.text('#confirmTitle')], [['anhalten'], 'Änderungen nicht gespeichert']);
      renameSync(`${path}-weg`, path);
      await b.page.keyboard.press('Escape');
    }),
    flow(session, t, 'im Browser bleibt alles lokal und ohne Ordnerschaltfläche', async app => {
      assert.equal(await app.page.$eval('#overviewFolder', button => button.offsetWidth), 0);
      assert.equal(await app.count('#folderDialog[open]'), 0);
    })
  ]);
});
