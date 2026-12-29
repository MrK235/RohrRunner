import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, renameSync, utimesSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { start, parallel } from './helpers.mjs';
import { ageShortLocks, chip, contains, create, jonas, lena, names, plug, saved, teamFlow, turn, unplug, use } from './team.mjs';

const session = await start();
test.after(() => session.stop());

const plant = path => join(path, 'Musterkauf', 'Umbau', 'NK');
const stored = (path, name = 'NK') => JSON.parse(readFileSync(join(path, 'Musterkauf', 'Umbau', name, `${name}.rohrrunner`), 'utf8'));
const expire = path => { const file = join(plant(path), 'sperre.json'), old = new Date(Date.now() - 400000); utimesSync(file, old, old); };
const notice = (app, pattern) => app.page.waitForFunction(source => { const box = document.getElementById('lockNotice'); return !box.hidden && new RegExp(source).test(document.getElementById('lockText').textContent); }, {}, pattern.source);
const state = (app, text) => app.page.waitForFunction(value => document.getElementById('saveState').textContent.trim() === value, {}, text);
// Beim Öffnen steht der Hinweis schon da, während die Übersicht noch einen Moment darüberliegt.
const conflict = app => app.page.waitForFunction(() => document.querySelector('#conflictNotice:not(.hidden)') && document.getElementById('overview').hidden);
const choices = app => app.page.$$eval('#conflictNotice button', list => list.filter(button => button.offsetWidth).map(button => button.textContent));
const kept = app => app.page.evaluate(async () => (await new Promise(done => { const open = indexedDB.open('rohrrunner.zwischenspeicher.v1'); open.onsuccess = () => { const all = open.result.transaction('entries').objectStore('entries').getAll(); all.onsuccess = () => { open.result.close(); done(all.result); }; }; })).map(entry => entry.record.name));
const begin = async (app, path) => { await use(app, path); await create(app, { Customer: 'Musterkauf', Name: 'Umbau', Plant: 'NK' }); };
// Die Übersicht wird laufend neu gezeichnet; Suchen und Klicken müssen deshalb in einem Schritt geschehen.
const press = (app, selector) => app.page.waitForFunction(target => { const button = document.querySelector(target); button?.click(); return Boolean(button); }, {}, selector);
const openPlant = async (station, path) => { const app = await station(jonas); await use(app, path); await press(app, '.overview-plant'); await app.page.waitForFunction(() => document.getElementById('overview').hidden); return app; };

test('Gleichzeitig im Projektordner arbeiten', { concurrency: parallel(4) }, async t => {
  const team = teamFlow(session, t, { hurry: true });
  await Promise.all([
    team('Der zweite liest mit, bekommt neue Stände und bearbeitet nach der Freigabe', async (a, station, path) => {
      await begin(a, path);
      const b = await openPlant(station, path);
      await notice(b, /^Lena Brandt bearbeitet diese Anlage seit \d\d:\d\d\. Hier ist sie schreibgeschützt\.$/);
      assert.equal(await b.text('#saveState'), 'Schreibgeschützt');
      assert.deepEqual(await b.page.$$eval('#lockNotice button', list => list.filter(button => button.offsetWidth).map(button => button.textContent)), ['Als Kopie bearbeiten']);
      await turn(a); await a.tool('start'); await a.plan(200, 400); await a.plan(900, 400); await saved(a); await a.tool('select');
      await turn(b); await b.page.waitForSelector('#lockReload:not([hidden])'); await b.click('#lockReload');
      await b.page.waitForFunction(() => /^2 Knoten/.test(document.getElementById('networkCount').textContent));
      // Weder Werkzeuge noch Tasten, Ziehen oder Felder ändern etwas.
      assert.deepEqual(await b.page.evaluate(() => ['[data-tool="pipe"]', '#deleteSelection', '#undo', '#openPdf', '#scaleInput', '#projectName', '#calculate', '[data-setting="evaporationC"]', '#terminalList input'].filter(selector => !document.querySelector(selector).closest('[inert]'))), []);
      const before = stored(path);
      await b.plan(900, 400); await b.page.keyboard.press('Delete'); await b.page.keyboard.press('k'); await b.plan(500, 600);
      const from = await b.screen(900, 400); await b.page.mouse.move(from.x, from.y); await b.page.mouse.down(); await b.page.mouse.move(from.x + 60, from.y + 60, { steps: 4 }); await b.page.mouse.up();
      await b.page.keyboard.down('Control'); for (const key of ['d', 'z', 's', 'Enter']) await b.page.keyboard.press(key); await b.page.keyboard.up('Control');
      assert.match(await b.network(), /^2 Knoten/); assert.equal(await b.page.$eval('#stage', stage => stage.dataset.tool), 'select');
      await new Promise(done => setTimeout(done, 1500));
      assert.deepEqual(stored(path), before, 'die Datei bleibt unverändert');
      assert.deepEqual(await kept(b), []);
      // Lena beginnt etwas anderes; damit ist die Anlage frei.
      await turn(a); await a.projectList();
      await a.newProject();
      await turn(b); await notice(b, /wieder frei/); await b.click('#lockTake');
      await b.page.waitForFunction(() => document.getElementById('lockNotice').hidden && !document.body.classList.contains('read-only'));
      await b.tool('endpoint'); await b.plan(500, 600); await saved(b);
      assert.deepEqual([stored(path).nodes.length, stored(path).changedBy.name, JSON.parse(readFileSync(join(plant(path), 'sperre.json'), 'utf8')).wer.name], [3, 'Jonas Sommer', 'Jonas Sommer']);
      await turn(a); await a.click('#projectsButton'); await a.page.waitForSelector('.overview-busy');
      assert.match(await a.text('.overview-lock'), /^Jonas Sommer bearbeitet seit \d\d:\d\d$/);
      assert.equal(await a.text('.overview-card [data-project-action="open"]'), 'Ansehen');
      await press(a, '#overviewDetails [data-project-action="delete"]'); await a.page.waitForSelector('#confirmDialog[open]'); await a.click('#confirmAccept');
      await a.page.waitForFunction(() => /Jonas Sommer bearbeitet diese Anlage gerade/.test(document.getElementById('toastText').textContent));
      assert.ok(existsSync(plant(path)), 'eine geöffnete Anlage lässt sich nicht löschen');
    }),
    team('Als Kopie weiterarbeiten, während jemand anderes die Anlage geöffnet hat', async (a, station, path) => {
      await begin(a, path); await a.tool('start'); await a.plan(200, 400); await saved(a);
      const b = await openPlant(station, path); await notice(b, /Lena Brandt bearbeitet/);
      await turn(b); await b.click('#lockCopy'); await saved(b);
      assert.equal(await b.page.$eval('#lockNotice', box => box.hidden), true);
      await b.tool('endpoint'); await b.plan(700, 400); await saved(b);
      assert.deepEqual([stored(path).nodes.length, stored(path, 'NK · Kopie').nodes.length], [1, 2]);
      await contains(plant(path), ['NK.rohrrunner', 'anlage.json', 'sperre.json']);
    }),
    team('Ausfall: weiterarbeiten, neu starten, wieder verbinden, nichts geht verloren', async (a, station, path) => {
      await begin(a, path); await a.tool('start'); await a.plan(200, 400); await saved(a);
      unplug(path);
      await a.plan(900, 300); await state(a, 'Nur lokal gesichert');
      await a.page.keyboard.down('Control'); await a.page.keyboard.press('s'); await a.page.keyboard.up('Control');
      await a.page.waitForFunction(() => /^Auf diesem Rechner gesichert\. Der Projektordner ist gerade nicht erreichbar/.test(document.getElementById('toastText').textContent));
      // Ist der Ausfall schon bekannt, steht nach der nächsten Änderung nicht erst wieder „Gespeichert“.
      await a.page.evaluate(() => { window.states = []; new MutationObserver(() => window.states.push(document.getElementById('saveState').textContent.trim())).observe(document.getElementById('saveState'), { childList: true }); });
      await a.plan(900, 500); await new Promise(done => setTimeout(done, 700));
      assert.deepEqual(await a.page.evaluate(() => [...new Set(window.states)]), ['Speichert …', 'Nur lokal gesichert']);
      // Neustart ohne Verbindung: Der lokale Stand lässt sich öffnen und weiterbearbeiten.
      await a.page.reload({ waitUntil: 'load' });
      await a.page.waitForSelector('.overview-kept button');
      assert.match(await a.text('.overview-kept'), /noch nicht im Projektordner.*NK, geändert heute/s);
      assert.equal(await chip(a), `${path}nicht erreichbar`);
      await press(a, '.overview-kept button'); await a.page.waitForFunction(() => document.getElementById('overview').hidden);
      assert.match(await a.network(), /^3 Knoten/);
      await a.tool('endpoint'); await a.plan(600, 650); await new Promise(done => setTimeout(done, 400));
      plug(path);
      await saved(a);
      assert.equal(stored(path).nodes.length, 4, 'alle Änderungen aus der Unterbrechung stehen im Ordner');
      assert.deepEqual(await kept(a), []);
      assert.deepEqual(names(join(path, 'Musterkauf', 'Umbau')), ['NK', 'projekt.json']);
    }),
    team('Beim Start wird Liegengebliebenes von selbst übertragen', async (a, station, path) => {
      await begin(a, path); unplug(path);
      await a.tool('start'); await a.plan(200, 400); await state(a, 'Nur lokal gesichert');
      // Neue Sitzung wie nach einem Absturz: Erst endet das Fenster, dann kommt der Ordner zurück; die alte Sperre ist abgelaufen.
      await a.page.evaluate(() => sessionStorage.clear()); await a.page.goto('about:blank');
      plug(path); expire(path);
      await a.page.goto(a.url, { waitUntil: 'load' });
      await a.page.waitForFunction(() => /1 lokal gesichertes Rohrnetz in den Projektordner übertragen/.test(document.getElementById('toastText').textContent));
      assert.equal(stored(path).nodes.length, 1); assert.deepEqual(await kept(a), []);
      await a.page.waitForFunction(() => document.querySelector('.overview-plant') && !document.querySelector('.overview-kept'));
      await contains(plant(path), ['NK.rohrrunner', 'anlage.json'], 'die Sperre des abgestürzten Fensters ist entfernt');
    }),
    team('Neustart gleich nach einem Absturz: Die eigene alte Sperre hält nicht auf', async (a, station, path, link) => {
      await begin(a, path); link.down = true; await a.tool('start'); await a.plan(200, 400); await state(a, 'Nur lokal gesichert'); ageShortLocks(path);
      // Erst endet das Fenster, dann kommt die Verbindung zurück; sonst überträgt es selbst noch.
      await a.page.evaluate(() => sessionStorage.clear()); await a.page.goto('about:blank'); link.down = false; await a.page.goto(a.url, { waitUntil: 'load' });
      await press(a, '.overview-kept button'); await conflict(a);
      assert.match(await a.text('#conflictText'), /^Sie haben diese Anlage inzwischen an anderer Stelle geöffnet/);
      assert.deepEqual(await choices(a), ['Hier weiterbearbeiten', 'Als Kopie weiterführen', 'Anderen Stand laden']);
      await a.click('[data-conflict="take"]'); await saved(a);
      assert.deepEqual([stored(path).nodes.length, await kept(a), names(join(path, 'Musterkauf', 'Umbau'))], [1, [], ['NK', 'projekt.json']]);
    }),
    team('Übernahme während eines Ausfalls: Der eigene Stand bleibt und wird zur Kopie', async (a, station, path, link) => {
      await begin(a, path); await a.tool('start'); await a.plan(200, 400); await saved(a);
      link.down = true; await a.plan(900, 300); await state(a, 'Nur lokal gesichert'); ageShortLocks(path);
      const b = await openPlant(station, path); await notice(b, /Lena Brandt bearbeitet/);
      expire(path); await notice(b, /Lena Brandt hat diese Anlage seit \d\d:\d\d geöffnet, meldet sich aber nicht mehr/);
      assert.equal(await b.text('#lockTake'), 'Bearbeitung übernehmen');
      await turn(b); await b.click('#lockTake'); await b.page.waitForFunction(() => document.getElementById('lockNotice').hidden);
      await b.tool('endpoint'); await b.plan(500, 600); await saved(b);
      link.down = false; await turn(a); await conflict(a);
      assert.match(await a.text('#conflictText'), /Jonas Sommer hat diese Anlage inzwischen übernommen\. Ihr Stand ist auf diesem Rechner gesichert/);
      assert.deepEqual(await choices(a), ['Als Kopie weiterführen', 'Anderen Stand laden']);
      await a.click('[data-conflict="copy"]'); await saved(a);
      assert.deepEqual([stored(path).nodes[1].x, stored(path, 'NK · Kopie').nodes[1].x].map(x => Math.round(x / 100)), [5, 9], 'beide Stände sind erhalten');
      // Rückgängig führt nicht zum Original zurück.
      const original = stored(path); await a.page.keyboard.down('Control'); await a.page.keyboard.press('z'); await a.page.keyboard.up('Control');
      await a.page.waitForFunction(() => /^1 Knoten/.test(document.getElementById('networkCount').textContent)); await new Promise(done => setTimeout(done, 1700)); await saved(a);
      assert.deepEqual([stored(path, 'NK · Kopie').nodes.length, stored(path)], [1, original]);
      assert.deepEqual(await kept(a), []);
    }),
    team('Konflikt ohne Sperre: Überschreiben hebt den anderen Stand auf', async (a, station, path) => {
      await begin(a, path); await a.tool('start'); await a.plan(200, 400); await saved(a);
      // Ein anderer Arbeitsplatz hat gespeichert, ohne dass hier davon etwas ankam.
      for (const file of ['NK.rohrrunner', 'anlage.json']) { const name = join(plant(path), file), data = JSON.parse(readFileSync(name, 'utf8')); writeFileSync(name, JSON.stringify({ ...data, revision: data.revision + 1, vorgang: 'fremd', ...(data.nodes && { calibration: 0.123 }) })); }
      await a.plan(900, 300); await conflict(a);
      assert.deepEqual(await choices(a), ['Als Kopie weiterführen', 'Anderen Stand laden', 'Trotzdem überschreiben']);
      await a.plan(900, 500); await new Promise(done => setTimeout(done, 400));
      assert.deepEqual(await kept(a), ['NK'], 'auch bis zur Entscheidung ist jede Änderung gesichert');
      await a.click('[data-conflict="overwrite"]'); await saved(a);
      const [stand] = names(join(plant(path), 'Staende'));
      assert.deepEqual([stored(path).nodes.length, JSON.parse(readFileSync(join(plant(path), 'Staende', stand), 'utf8')).calibration], [3, 0.123]);
    }),
    team('Gelöscht während eines Ausfalls: Der eigene Stand lässt sich behalten oder verwerfen', async (a, station, path, link) => {
      await begin(a, path); await a.tool('start'); await a.plan(200, 400); await saved(a);
      link.down = true; await a.plan(900, 300); await state(a, 'Nur lokal gesichert'); ageShortLocks(path);
      renameSync(join(path, 'Musterkauf', 'Umbau', 'NK'), join(path, 'NK-weg'));
      link.down = false; await conflict(a);
      assert.match(await a.text('#conflictText'), /inzwischen gelöscht/);
      assert.deepEqual(await choices(a), ['Als Kopie weiterführen', 'Eigenen Stand verwerfen']);
      await a.click('[data-conflict="reload"]'); await a.page.waitForSelector('#confirmDialog[open]'); await a.click('#confirmAccept');
      await a.page.waitForFunction(() => !document.getElementById('overview').hidden);
      assert.deepEqual([await kept(a), names(join(path, 'Musterkauf', 'Umbau'))], [[], ['projekt.json']]);
    }),
    team('Nach einem Absturz arbeitet dieselbe Person sofort weiter, das alte Fenster wird zum Leser', async (a, station, path) => {
      await begin(a, path);
      const again = await station(lena); await use(again, path); await again.page.waitForSelector('.overview-lock');
      assert.match(await again.text('.overview-lock'), /^Von Ihnen an anderer Stelle geöffnet seit/);
      await press(again, '.overview-plant'); await notice(again, /^Sie haben diese Anlage seit \d\d:\d\d an anderer Stelle geöffnet/);
      await turn(again); await again.click('#lockTake'); await again.page.waitForFunction(() => document.getElementById('lockNotice').hidden);
      await turn(a); await notice(a, /an anderer Stelle geöffnet/);
      // Neuladen behält die eigene Sperre.
      await turn(again); await again.page.reload({ waitUntil: 'load' }); await again.page.waitForSelector('.overview-plant');
      assert.equal(await again.count('.overview-lock'), 0);
      assert.equal(readdirSync(plant(path)).includes('sperre.json'), true);
    })
  ]);
});
