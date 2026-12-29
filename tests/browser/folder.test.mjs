import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, renameSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { start, flow, parallel } from './helpers.mjs';
import { checked, chip, closed, create, jonas, names, projects, saved, teamFlow, turn, use } from './team.mjs';
import { folderBackend } from '../helpers/folder-backend.mjs';

const session = await start();
test.after(() => session.stop());

test('Gemeinsamer Projektordner', { concurrency: parallel(4) }, async t => {
  const team = teamFlow(session, t), opened = [];
  let browserMissing = false;
  await Promise.all([
    flow(session, t, 'Das Logo öffnet GitHub über den Standardbrowser, in Übersicht und Editor', async app => {
      await app.page.waitForSelector('#folderDialog[open]'); await app.page.keyboard.press('Escape'); await closed(app);
      const tabs = (await app.browser.pages()).length;
      await app.click('.overview-top .brand');
      await app.newProject();
      await app.click('.topbar .brand');
      // Der Aufruf erreicht die nachgebildete Desktop-App erst kurz nach dem Klick.
      for (let i = 0; i < 100 && opened.length < 2; i++) await new Promise(done => setTimeout(done, 20));
      assert.equal(opened.length, 2);
      assert.deepEqual([(await app.browser.pages()).length, app.page.url()], [tabs, session.url], 'die App selbst bleibt stehen');
      browserMissing = true;
      await app.click('.topbar .brand');
      await app.page.waitForFunction(() => /^Browser konnte nicht geöffnet werden\. Adresse: https:\/\/github\.com\/MrK235\/RohrRunner$/.test(document.getElementById('toastText').textContent));
      app.errors.length = 0; // Der Fehlschlag steht absichtlich in der Konsole.
    }, { desktop: { files: folderBackend(), open_repository_page: () => { if (browserMissing) throw new Error('kein Browser'); opened.push(1); return null; } } }),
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
    team('Die Datei im Projektordner enthält den Grundriss und öffnet sich ohne den Ordner vollständig', async (a, station, path) => {
      await use(a, path); await create(a, { Customer: 'Musterkauf', Name: 'Umbau', Plant: 'NK' });
      await a.page.evaluate(async () => {
        const doc = await PDFLib.PDFDocument.create(); doc.addPage([700, 500]).drawText('Synthetischer Grundriss', { x: 40, y: 400, size: 24 });
        const transfer = new DataTransfer(), input = document.getElementById('pdfFile');
        transfer.items.add(new File([await doc.save()], 'Erdgeschoss.pdf', { type: 'application/pdf' })); input.files = transfer.files; input.dispatchEvent(new Event('change'));
      });
      const root = join(path, 'Musterkauf', 'Umbau'), file = join(root, 'NK', 'NK.rohrrunner'), stored = () => JSON.parse(readFileSync(file, 'utf8'));
      await a.page.waitForFunction(() => document.getElementById('pdfCanvas').width > 100);
      for (let i = 0; i < 100 && !stored().pdfBase64; i++) await new Promise(done => setTimeout(done, 100));
      await saved(a);
      assert.deepEqual(names(join(root, 'Grundrisse')), ['Erdgeschoss.pdf']);
      assert.ok(Buffer.from(stored().pdfBase64, 'base64').equals(readFileSync(join(root, 'Grundrisse', 'Erdgeschoss.pdf'))), 'eingebettet und abgelegt ist derselbe Plan');
      // Weiterarbeiten: Der Plan bleibt in der Datei, das Rohrnetz selbst trägt ihn nicht mit sich herum.
      await a.tool('start'); await a.plan(200, 200); await saved(a);
      assert.deepEqual([stored().nodes.length, stored().pdfBase64.length > 100], [1, true]);
      // An einem Rechner ohne Projektordner geöffnet
      const b = await station(jonas); await b.page.waitForSelector('#folderDialog[open]'); await b.page.keyboard.press('Escape'); await closed(b);
      await b.click('#overviewNew'); await b.page.waitForSelector('#projectForm[open]');
      const [chooser] = await Promise.all([b.page.waitForFileChooser(), b.click('#formOpen')]); await chooser.accept([file]);
      await b.page.waitForFunction(() => document.getElementById('overview').hidden && document.getElementById('pdfCanvas').width > 100);
      assert.equal(await b.network(), '1 Knoten · 0 Leitungen');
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
      assert.deepEqual(names(join(path, 'Musterkauf', 'Umbau', 'NK')), ['NK.rohrrunner', 'anlage.json'], 'die Sperre ist freigegeben');
      calls.length = 0; renameSync(path, `${path}-weg`);
      await b.tool('endpoint'); await b.plan(600, 400);
      await b.page.evaluate(() => window.dispatchEvent(new Event('rohrrunner-close')));
      await b.page.waitForSelector('#confirmDialog[open]');
      assert.deepEqual([calls, await b.text('#confirmTitle')], [['anhalten'], 'Noch nicht im Projektordner']);
      assert.match(await b.text('#confirmMessage'), /Änderungen an „NK“ sind auf diesem Rechner gesichert/);
      renameSync(`${path}-weg`, path);
      await b.page.keyboard.press('Escape');
    }),
    flow(session, t, 'im Browser bleibt alles lokal und ohne Ordnerschaltfläche', async app => {
      assert.equal(await app.page.$eval('#overviewFolder', button => button.offsetWidth), 0);
      assert.equal(await app.count('#folderDialog[open]'), 0);
    })
  ]);
});
