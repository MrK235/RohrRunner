import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow, parallel } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());

const saved = app => app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert', { timeout: 5000 });
const records = app => app.page.evaluate(() => RohrRunnerStore.create().list());
const shown = app => app.page.$$eval('.overview-group', groups => groups.map(group => [group.querySelector('h2').textContent, [...group.querySelectorAll('.overview-project b')].map(name => name.textContent)]));
const names = async app => (await shown(app)).flatMap(([, list]) => list);
const search = async (app, text) => { await app.page.$eval('#overviewSearch', input => { input.focus(); input.select(); }); await app.page.keyboard.press('Backspace'); if (text) await app.page.keyboard.type(text); };
const isOpen = app => app.page.$eval('#overview', element => !element.hidden);
// Synthetischer Bestand mit zwei Kunden, drei Projekten und einem nicht zugeordneten Rohrnetz.
const stock = app => app.page.evaluate(async () => {
  let time = Date.now() - 1e7;
  const store = RohrRunnerStore.create(indexedDB, () => time += 1000), net = (id, name, projectId, fluid, extra) => store.save({ version: 1, id, name, projectId, nodes: [{ id: `${id}-k`, type: 'endpoint', name: 'K1', x: 10, y: 10, coolingKW: 12.5 }], edges: [], settings: { fluid }, calibration: 0, ...extra });
  const markt = await store.saveCustomer({ name: 'Musterkauf Handels KG', number: 'K-1001', city: 'Musterstadt' }), lager = await store.saveCustomer({ name: 'Kühlhaus Beispiel AG', city: 'Neudorf' }), lena = { id: 'b-lena', name: 'Lena Brandt', kuerzel: 'LB' };
  const nord = await store.saveProject({ name: 'Umbau Filiale Nord', number: '2026-014', customerId: markt.id, bearbeiter: { id: 'b-test', name: 'Test Person', kuerzel: 'TP' } });
  const hafen = await store.saveProject({ name: 'Neubau Filiale Hafen', number: '2026-021', customerId: markt.id, bearbeiter: lena, status: 'Zur Prüfung' });
  const halle = await store.saveProject({ name: 'Halle 3', customerId: lager.id, bearbeiter: lena, status: 'Abgeschlossen' });
  await net('halle', 'Raum 1', halle.id, 'R134A'); await net('hafen', 'NK-Verbund', hafen.id, 'R513A'); await net('lose', 'Entwurf', null, 'R448A');
  await net('nk', 'NK-Verbund', nord.id, 'R448A', { pdfName: 'EG.pdf' }); await net('tk', 'TK-Verbund', nord.id, 'R744');
}).then(() => app.page.reload({ waitUntil: 'load' })).then(() => app.page.waitForSelector('.overview-project'));

test('Projektübersicht im Browser', { concurrency: parallel(4) }, async t => {
  const sub = (...args) => flow(session, t, ...args);
  await Promise.all([
    sub('leerer Start: Hinweis, kein Zurück, Suche hat den Fokus', async app => {
      await app.page.waitForSelector('.overview-empty');
      assert.equal(await app.text('.overview-empty b'), 'Noch keine Projekte.');
      assert.equal(await app.page.evaluate(() => document.activeElement.id), 'overviewSearch');
      assert.equal(await app.page.$eval('#overviewClose', button => button.offsetWidth), 0);
      assert.equal(await app.page.$eval('#overviewDetails', panel => panel.hidden), true);
      await app.page.keyboard.press('Escape');
      assert.equal(await isOpen(app), true, 'ohne Rohrnetz dahinter schließt Escape nicht');
      assert.equal(await app.page.$eval('.topbar', bar => bar.inert), true);
      assert.equal(await app.count('#updateCheck'), 1);
    }),
    sub('gruppiert nach Kunde, Bearbeiter und Status, filtert und blendet Abgeschlossenes aus', async app => {
      await stock(app);
      assert.deepEqual(await shown(app), [['Musterkauf Handels KG', ['Umbau Filiale Nord', 'Neubau Filiale Hafen']], ['Ohne Kunde', ['Entwurf']]]);
      assert.equal(await app.text('#overviewSummary'), '3 Projekte bei 1 Kunden');
      await app.click('#overviewDone');
      assert.deepEqual((await shown(app)).map(([title]) => title), ['Kühlhaus Beispiel AG', 'Musterkauf Handels KG', 'Ohne Kunde']);
      await app.click('[data-group="person"]');
      assert.deepEqual((await shown(app)).map(([title]) => title), ['Lena Brandt', 'Test Person', 'Ohne Bearbeiter']);
      await app.click('[data-group="status"]');
      assert.deepEqual((await shown(app)).map(([title]) => title), ['In Bearbeitung', 'Zur Prüfung', 'Abgeschlossen', 'Nicht zugeordnet']);
      const filter = async label => { await app.page.$$eval('.overview-filter', (buttons, text) => buttons.find(button => button.querySelector('span').textContent === text).click(), label); return names(app); };
      assert.deepEqual(await filter('Meine Projekte'), ['Umbau Filiale Nord']);
      assert.deepEqual(await filter('Lena Brandt'), ['Neubau Filiale Hafen', 'Halle 3']);
      assert.equal(await app.text('#overviewTitle'), 'Lena Brandt');
      assert.deepEqual(await filter('Nicht zugeordnet'), ['Entwurf']);
      assert.deepEqual(await filter('Kühlhaus Beispiel AG'), ['Halle 3']);
    }),
    sub('Suche: Treffer mit Grund, Pfeiltasten wählen, Eingabe öffnet die passende Anlage', async app => {
      await stock(app);
      await search(app, 'kuhl');
      assert.deepEqual(await names(app), ['Halle 3'], 'findet auch Abgeschlossenes');
      assert.equal(await app.text('.overview-group h2 mark'), 'Kühl');
      await search(app, 'filiale r744');
      assert.deepEqual(await names(app), ['Umbau Filiale Nord']);
      assert.match(await app.text('.overview-project small'), /Treffer: R744 in TK-Verbund$/);
      assert.equal(await app.text('.overview-plant.hit'), 'TK-Verbund');
      await search(app, 'xyz');
      assert.equal(await app.text('.overview-empty b'), 'Kein Projekt passt zu „xyz“.');
      await app.click('.overview-empty button');
      assert.equal((await names(app)).length, 3);
      await search(app, 'filiale');
      assert.equal(await app.text('#overviewDetails h2'), 'Umbau Filiale Nord');
      assert.deepEqual(await app.page.$$eval('#overviewDetails dd', values => values.slice(0, 3).map(value => value.textContent)), ['Test Person', 'In Bearbeitung', 'EG.pdf']);
      await app.page.keyboard.press('ArrowDown');
      assert.equal(await app.text('#overviewDetails h2'), 'Neubau Filiale Hafen');
      await app.page.keyboard.press('ArrowUp');
      await app.page.keyboard.press('Escape');
      assert.equal(await app.value('#overviewSearch'), '', 'Escape leert zuerst die Suche');
      await search(app, 'nord tk'); await app.page.keyboard.press('Enter');
      await app.page.waitForFunction(() => document.getElementById('overview').hidden);
      assert.equal(await app.value('#projectName'), 'TK-Verbund');
      assert.equal(await app.page.evaluate(() => document.activeElement.id), 'stage');
    }),
    sub('Strg+K öffnet die Übersicht aus dem Editor, Escape und Zurück führen zum Rohrnetz', async app => {
      await app.sample();
      await app.field('#projectName', 'Markt');
      await app.page.focus('#stage');
      const find = async () => { await app.page.keyboard.down('Control'); await app.page.keyboard.press('k'); await app.page.keyboard.up('Control'); };
      await find();
      await app.page.waitForFunction(() => document.querySelector('.overview-project b')?.textContent === 'Markt');
      assert.equal(await app.text('.overview-current'), 'Geöffnet', 'gerade gemachte Änderungen sind schon enthalten');
      assert.match(await app.text('.overview-card small'), /^R513A · 20,0 kW · 2 Kühlstellen$/);
      assert.equal(await app.text('.overview-card .overview-status'), 'Noch nicht berechnet');
      await app.page.keyboard.type('markt'); await find(); await app.page.keyboard.type('x');
      assert.equal(await app.value('#overviewSearch'), 'x', 'Strg+K markiert die vorhandene Suche');
      await app.page.keyboard.press('Escape');
      assert.equal(await isOpen(app), true);
      await app.page.keyboard.press('Escape');
      assert.equal(await isOpen(app), false);
      assert.equal(await app.network(), '4 Knoten · 3 Leitungen');
      await app.projectList(); await app.click('#overviewClose');
      assert.equal(await isOpen(app), false);
      assert.equal(await app.page.$eval('.topbar', bar => bar.inert), false);
    }),
    sub('Stand sichern, Stand öffnen und löschen; Löschen des geöffneten Projekts bleibt in der Übersicht', async app => {
      await app.sample();
      await app.field('#projectName', 'Lager');
      await saved(app);
      await app.projectList();
      await app.click('#overviewDetails [data-project-action="snapshot"]');
      await app.page.waitForSelector('.overview-snapshots');
      assert.equal(await app.text('.overview-snapshots summary'), '1 Sicherungsstand');
      assert.deepEqual(await names(app), ['Lager'], 'Sicherungsstände stehen beim Projekt, nicht in der Liste');
      await app.click('.overview-snapshots summary');
      await app.click('.overview-snapshot [data-project-action="open"]');
      await app.page.waitForFunction(() => document.getElementById('overview').hidden);
      assert.match(await app.value('#projectName'), /^Lager · Stand /);
      await app.projectList();
      const remove = async selector => { await app.click(selector); await app.page.waitForSelector('#confirmDialog[open]'); const text = await app.text('#confirmTitle'); await app.click('#confirmAccept'); return text; };
      assert.equal(await remove('.overview-card > .overview-actions [data-project-action="delete"]'), 'Projekt löschen');
      await app.page.waitForFunction(() => document.querySelector('.overview-project b')?.textContent.startsWith('Lager · Stand'));
      assert.equal((await records(app)).length, 1, 'selbst gesicherter Stand bleibt erhalten und auffindbar');
      assert.equal(await remove('.overview-card > .overview-actions [data-project-action="delete"]'), 'Sicherungsstand löschen');
      await app.page.waitForSelector('.overview-empty');
      assert.equal((await records(app)).length, 0);
      assert.equal(await isOpen(app), true);
      assert.equal(await app.page.$eval('#overviewClose', button => button.offsetWidth), 0, 'dahinter liegt kein Rohrnetz mehr');
    }),
    sub('Grundriss aus der Übersicht beginnt ein neues Projekt, defekte Dateien ändern nichts', async app => {
      await app.sample();
      await app.field('#projectName', 'Bestand');
      await saved(app);
      await app.projectList();
      const drop = broken => app.page.evaluate(async bad => {
        const doc = await PDFLib.PDFDocument.create(); doc.addPage([600, 400]);
        const transfer = new DataTransfer(); transfer.items.add(new File([bad ? 'kein PDF' : await doc.save()], 'Filiale Hafen.pdf', { type: 'application/pdf' }));
        document.getElementById('overview').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
      }, broken);
      await drop(true);
      await app.page.waitForFunction(() => /PDF konnte nicht geöffnet werden/.test(document.getElementById('formError').textContent));
      await app.click('#projectForm [data-close]');
      assert.deepEqual([await isOpen(app), await app.value('#projectName'), (await records(app)).length], [true, 'Bestand', 1]);
      await drop(false);
      await app.page.waitForFunction(() => document.getElementById('formName').value === 'Filiale Hafen');
      await app.field('#formCustomer', 'Musterkauf'); await app.field('#formPlant', 'NK'); await app.click('#formSubmit');
      await app.page.waitForFunction(() => document.getElementById('overview').hidden);
      assert.equal(await app.text('#projectCrumb'), 'Musterkauf / Filiale Hafen');
      assert.equal(await app.network(), '0 Knoten · 0 Leitungen');
      await saved(app);
      assert.deepEqual((await records(app)).map(item => [item.name, item.nodes.length, item.bearbeiter.name]).sort(), [['Bestand', 4, 'Test Person'], ['NK', 0, 'Test Person']]);
    }),
    sub('schmales Fenster: Angaben legen sich nach Auswahl über die Liste, nichts ragt hinaus', async app => {
      await stock(app);
      for (const width of [1440, 1181, 1180, 1000]) {
        await app.page.setViewport({ width, height: 760 });
        const state = await app.page.evaluate(() => ({ over: document.documentElement.scrollWidth - innerWidth, details: Boolean(document.getElementById('overviewDetails').offsetWidth), wide: [...document.querySelectorAll('.overview-table')].some(table => table.scrollWidth > table.clientWidth + 1) }));
        assert.deepEqual(state, { over: 0, details: width > 1180, wide: false }, `${width} px`);
      }
      await app.page.$$eval('.overview-project', buttons => buttons[1].click());
      assert.equal(await app.text('#overviewDetails h2'), 'Neubau Filiale Hafen');
      assert.ok(await app.page.$eval('#overviewDetails', panel => panel.offsetWidth > 0));
      await app.click('.overview-details-close');
      assert.equal(await app.page.$eval('#overviewDetails', panel => panel.offsetWidth), 0);
      assert.equal(await app.page.evaluate(() => document.activeElement.className), 'overview-project');
    }),
    sub('500 Projekte: Öffnen und Tippen bleiben bedienbar', async app => {
      await app.newProject();
      const time = await app.page.evaluate(async () => {
        const db = await new Promise(resolve => { const request = indexedDB.open('rohrrunner.projects.v1'); request.onsuccess = () => resolve(request.result); });
        const tx = db.transaction(['customers', 'customerProjects', 'projects'], 'readwrite'), nodes = Array.from({ length: 30 }, (_, i) => ({ id: `n${i}`, type: i ? 'endpoint' : 'start', name: `K${i}`, x: i, y: i, coolingKW: 3 }));
        for (let k = 0; k < 40; k++) tx.objectStore('customers').put({ id: `k${k}`, name: `Kunde ${k}`, number: '', city: '', contact: '', revision: 1 });
        for (let p = 0; p < 500; p++) {
          tx.objectStore('customerProjects').put({ id: `p${p}`, customerId: `k${p % 40}`, name: `Halle ${p}`, number: `2026-${p}`, city: 'Neudorf', status: 'In Bearbeitung', bearbeiter: null, revision: 1, updatedAt: p });
          for (const kind of ['NK', 'TK']) tx.objectStore('projects').put({ id: `${kind}${p}`, name: kind, projectId: `p${p}`, nodes, edges: [], settings: { fluid: 'R448A' }, revision: 1, updatedAt: p });
        }
        await new Promise(resolve => { tx.oncomplete = resolve; }); db.close();
        const frame = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve)));
        const begin = performance.now(); document.getElementById('projectsButton').click();
        while (document.querySelectorAll('.overview-project').length < 500 && performance.now() - begin < 5000) await frame();
        const open = performance.now() - begin, input = document.getElementById('overviewSearch'), steps = [];
        for (const text of ['h', 'ha', 'hal', 'halle 49', '']) { const from = performance.now(); input.value = text; input.dispatchEvent(new Event('input')); document.body.offsetHeight; steps.push(performance.now() - from); }
        return { open, slowest: Math.max(...steps) };
      });
      t.diagnostic(`500 Projekte: Öffnen ${time.open.toFixed(0)} ms, langsamster Tastendruck ${time.slowest.toFixed(0)} ms`);
      assert.ok(time.open < 3000 && time.slowest < 600, JSON.stringify(time));
    })
  ]);
});
