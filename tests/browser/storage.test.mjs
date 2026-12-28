import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow, parallel } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());

const saved = app => app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert', { timeout: 5000 });
const records = app => app.page.evaluate(() => RohrRunnerStore.create().list());
const pdfKeys = app => app.page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('rohrrunner.projects.v1');
  request.onsuccess = () => { const keys = request.result.transaction('pdfs').objectStore('pdfs').getAllKeys(); keys.onsuccess = () => { request.result.close(); resolve(keys.result); }; };
  request.onerror = () => reject(request.error);
}));
// Synthetischer Grundriss aus der mitgelieferten PDF-Bibliothek.
const loadPlan = (app, name, width, height) => app.page.evaluate(async (fileName, w, h) => {
  const doc = await PDFLib.PDFDocument.create();
  doc.addPage([w, h]).drawRectangle({ x: 50, y: 50, width: w - 100, height: h - 100, borderWidth: 2 });
  const transfer = new DataTransfer(), input = document.getElementById('pdfFile');
  transfer.items.add(new File([await doc.save()], fileName, { type: 'application/pdf' }));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
}, name, width, height).then(() => app.page.waitForFunction(label => document.getElementById('pageLabel').textContent.startsWith(label), { timeout: 10000 }, name));
const reopen = async (app, name) => {
  await app.page.reload({ waitUntil: 'load' });
  await app.openProject(name);
};

test('Speichern im Browser', { concurrency: parallel(4) }, async t => {
  const sub = (...args) => flow(session, t, ...args);
  await Promise.all([
    sub('Plan ohne Netz bleibt nach dem Neuladen erhalten und behält den Projektnamen', async app => {
      await app.newProject();
      await app.field('#projectName', 'Markt Muster');
      await loadPlan(app, 'Plan_rev_B.pdf', 1000, 700);
      assert.equal(await app.value('#projectName'), 'Markt Muster');
      await saved(app);
      await reopen(app, 'Markt Muster');
      assert.match(await app.text('#pageLabel'), /^Plan_rev_B\.pdf/);
    }),
    sub('Planwechsel ist rückgängig zu machen und warnt bei anderer Blattgröße', async app => {
      await app.sample();
      await loadPlan(app, 'Erster.pdf', 1200, 800);
      await loadPlan(app, 'Zweiter.pdf', 600, 900);
      assert.match(await app.text('#toastText'), /andere Blattgröße/);
      await app.click('#undo');
      await app.page.waitForFunction(() => document.getElementById('pageLabel').textContent.startsWith('Erster.pdf'));
      await app.click('#redo');
      await app.page.waitForFunction(() => document.getElementById('pageLabel').textContent.startsWith('Zweiter.pdf'));
      await saved(app);
      assert.equal((await pdfKeys(app)).length, 1, 'nicht mehr verwendete Pläne werden entfernt');
    }),
    sub('Datenbank der Vorversion wird verlustfrei übernommen', async app => {
      await app.page.evaluate(() => new Promise(resolve => { const request = indexedDB.deleteDatabase('rohrrunner.projects.v1'); request.onsuccess = request.onerror = resolve; }));
      await app.page.evaluate(() => new Promise((resolve, reject) => {
        const request = indexedDB.open('rohrrunner.projects.v1', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('projects', { keyPath: 'id' });
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction('projects', 'readwrite'), base = { version: 1, nodes: [{ id: 's', type: 'start', name: 'Start', x: 10, y: 10 }], edges: [], settings: {}, calibration: 0.1, updatedAt: 1000 };
          tx.objectStore('projects').put({ ...base, id: 'alt-1', name: 'Altprojekt', pdfName: 'alt.pdf', pdfBytes: new Uint8Array([1, 2, 3]) });
          tx.objectStore('projects').put({ ...base, id: 'alt-2', name: 'Ohne Plan', pdfName: '', pdfBytes: null });
          tx.oncomplete = () => { request.result.close(); resolve(); };
        };
      }));
      await app.page.reload({ waitUntil: 'load' });
      const list = await records(app);
      assert.deepEqual(list.map(item => item.name).sort(), ['Altprojekt', 'Ohne Plan']);
      assert.ok(list.every(item => !('pdfBytes' in item)), 'Projektliste enthält keine PDF-Daten');
      assert.deepEqual(await app.page.evaluate(async () => [...(await RohrRunnerStore.create().get('alt-1')).pdfBytes]), [1, 2, 3]);
      await reopen(app, 'Ohne Plan');
      assert.equal(await app.network(), '1 Knoten · 0 Leitungen');
    }),
    sub('zweites Fenster überschreibt nichts', async app => {
      await app.sample();
      await app.field('#projectName', 'Gemeinsam');
      await saved(app);
      const [{ id }] = await records(app);
      // Ein anderes Fenster speichert denselben Datensatz.
      await app.page.evaluate(async projectId => {
        const store = RohrRunnerStore.create(), record = await store.get(projectId);
        await store.save({ ...record, pdfBytes: undefined, name: 'Fremder Stand' }, { revision: record.revision });
      }, id);
      await app.tool('endpoint'); await app.plan(300, 700);
      await app.page.waitForSelector('#conflictNotice:not(.hidden)');
      assert.match(await app.text('#saveState'), /Nicht gespeichert/);
      assert.equal((await records(app))[0].name, 'Fremder Stand');
      await app.click('[data-conflict="copy"]');
      await saved(app);
      const list = await records(app);
      assert.deepEqual(list.map(item => item.name).sort(), ['Fremder Stand', 'Gemeinsam · Kopie']);
      assert.equal(list.find(item => item.name !== 'Fremder Stand').nodes.length, 5);
    }),
    sub('Sicherungsstände: automatisch begrenzt, mit dem Projekt gelöscht, eigene Stände bleiben', async app => {
      const outcome = await app.page.evaluate(async () => {
        let time = 1e12;
        const store = RohrRunnerStore.create(indexedDB, () => time), base = { id: 'p', nodes: [], edges: [], settings: {}, calibration: 1, pdfKey: 'pdf-p' };
        for (let i = 0; i < 9; i++) { await store.save({ ...base, name: `Stand ${i}` }, { pdfBytes: i ? null : new Uint8Array([7]) }); time += 16 * 60 * 1000; }
        const automatic = (await store.list()).filter(item => item.automaticSnapshotAt).length;
        await store.snapshot('p');
        await store.remove('p');
        const left = await store.list();
        return { automatic, left: left.map(item => Boolean(item.automaticSnapshotAt)), pdf: [...(await store.get(left[0].id)).pdfBytes] };
      });
      assert.deepEqual(outcome, { automatic: 5, left: [false], pdf: [7] });
    }),
    sub('neue Projekte starten mit 20 K, 7 K und 25 % Teillast, ältere behalten ihre Vorgaben', async app => {
      const values = async () => [await app.value('[data-setting="superheatK"]'), await app.value('[data-setting="usefulSuperheatK"]')],
        partLoad = () => app.value('[data-setting="minPartLoadPercent"]');
      await app.newProject();
      assert.deepEqual(await values(), ['20', '7']);
      assert.equal(await partLoad(), '25');
      const open = settings => app.page.evaluate(async value => {
        const transfer = new DataTransfer(), input = document.getElementById('projectFile'), id = crypto.randomUUID();
        transfer.items.add(new File([JSON.stringify({ version: 1, id, name: id, nodes: [], edges: [], calibration: 0, settings: value })], 'alt.rohrrunner', { type: 'application/json' }));
        input.files = transfer.files; input.dispatchEvent(new Event('change'));
        return id;
      }, settings).then(id => app.page.waitForFunction(name => document.getElementById('projectName').value === name, {}, id));
      await open({ fluid: 'R513A', superheatK: 5 });
      assert.deepEqual(await values(), ['5', '']);
      assert.equal(await partLoad(), '', 'älteres Projekt ohne Angabe');
      await open({ fluid: 'R513A' });
      assert.deepEqual(await values(), ['25', '']);
      await open({ fluid: 'R513A', superheatK: 18, usefulSuperheatK: 6, minPartLoadPercent: 40 });
      assert.equal(await partLoad(), '40');
      assert.deepEqual(await values(), ['18', '6']);
      await app.click('#tabCalculation'); await app.click('#resetSettings');
      assert.deepEqual(await values(), ['20', '7']);
    }),
    sub('Suche in der Projektliste filtert beim Tippen', async app => {
      await app.newProject();
      await app.page.evaluate(async () => {
        const store = RohrRunnerStore.create(), base = { version: 1, nodes: [], edges: [], settings: {} };
        await store.save({ ...base, id: 'a', name: 'Markt Kühlraum Nord' });
        await store.save({ ...base, id: 'b', name: 'Markt Süd', pdfName: 'Erdgeschoss.pdf' });
        await store.save({ ...base, id: 'c', name: 'Lager' });
        for (let i = 0; i < 10; i++) await store.save({ ...base, id: `h${i}`, name: `Halle ${i}` });
      });
      const names = () => app.page.$$eval('.project-row', rows => rows.filter(row => row.offsetHeight).map(row => row.querySelector('b').firstChild.textContent).sort());
      const search = async text => { await app.page.$eval('#projectSearch', input => { input.focus(); input.select(); }); await app.page.keyboard.press('Backspace'); await app.page.keyboard.type(text); };
      const top = () => app.page.$eval('#projectSearch', input => input.getBoundingClientRect().top);
      await app.projectList();
      // Die Öffnungsanimation verschiebt den Dialog kurz.
      await app.page.$eval('#projectsDialog', async dialog => { await Promise.all(dialog.getAnimations().map(animation => animation.finished)); });
      const all = await names(), start = await top();
      assert.ok(all.length >= 13);
      const fits = () => app.page.$eval('#projectsDialog', dialog => dialog.scrollHeight <= dialog.clientHeight);
      assert.ok(await fits(), 'nur die Liste scrollt, die Knöpfe bleiben sichtbar');
      await search('mar'); assert.deepEqual(await names(), ['Markt Kühlraum Nord', 'Markt Süd']);
      await app.page.keyboard.type('kt sü'); assert.deepEqual(await names(), ['Markt Süd']);
      await search('nord KÜHL'); assert.deepEqual(await names(), ['Markt Kühlraum Nord'], 'Wortfolge und Großschreibung sind egal');
      await search('erdgeschoss'); assert.deepEqual(await names(), ['Markt Süd'], 'PDF-Name');
      await search('xyz'); assert.deepEqual(await names(), []);
      assert.equal(await app.text('.project-no-match'), 'Kein Projekt passt zu „xyz“.');
      assert.equal(await top(), start, 'Suchfeld bleibt beim Filtern an seinem Platz');
      assert.ok(await fits(), 'Filtern macht den Dialog nicht scrollbar');
      // Neu gezeichnete Listen behalten den Filter.
      await search('lager');
      await app.click('.project-row:not([hidden]) [data-project-action="snapshot"]');
      await app.page.waitForFunction(() => document.querySelectorAll('.project-row:not([hidden])').length === 2);
      await app.page.focus('#projectSearch'); await app.page.keyboard.press('Escape');
      assert.equal(await app.value('#projectSearch'), '');
      assert.equal(await app.count('#projectsDialog[open]'), 1, 'Escape leert zuerst die Suche');
      assert.equal((await names()).length, all.length + 1);
      await search('süd'); await app.click('#projectsDialog .dialog-actions [data-close]'); await app.projectList();
      assert.equal((await names()).length, all.length + 1);
      assert.equal(await app.value('#projectSearch'), '', 'erneutes Öffnen zeigt wieder alle Projekte');
      await app.page.focus('#projectSearch'); await app.page.keyboard.press('Escape');
      assert.equal(await app.count('#projectsDialog[open]'), 0);
    }, { width: 1366, height: 768 }),
    sub('Umbenennen des geöffneten Projekts übernimmt nur den Namen', async app => {
      await app.sample();
      await app.field('#projectName', 'Markt Süd');
      await saved(app);
      await app.projectList();
      await app.click('.project-row.current [data-project-action="rename"]');
      assert.equal(await app.value('.project-rename'), 'Markt Süd');
      await app.page.keyboard.press('End'); await app.page.keyboard.type(' 2'); await app.page.keyboard.press('Enter');
      await app.page.waitForSelector('.project-row.current .project-current');
      assert.equal(await app.value('#projectName'), 'Markt Süd 2');
      assert.deepEqual((await records(app)).map(record => record.name), ['Markt Süd 2']);
    }),
    sub('erneuter Import derselben Datei bietet Ersetzen oder Kopie an', async app => {
      await app.sample();
      await app.field('#projectName', 'Datei');
      await saved(app);
      const upload = () => app.page.evaluate(async () => {
        const [record] = (await RohrRunnerStore.create().list()).sort((a, b) => a.updatedAt - b.updatedAt), transfer = new DataTransfer(), input = document.getElementById('projectFile');
        transfer.items.add(new File([JSON.stringify({ ...record, version: 1, pdfBase64: null })], 'datei.rohrrunner', { type: 'application/json' }));
        input.files = transfer.files; input.dispatchEvent(new Event('change'));
      });
      for (const [button, count] of [['#confirmAccept', 1], ['#confirmAlternative', 2]]) {
        await upload();
        await app.page.waitForSelector('#confirmDialog[open]');
        await app.click(button);
        await app.page.waitForFunction(() => document.getElementById('toastText').textContent.startsWith('Projekt importiert'));
        await saved(app);
        assert.equal((await records(app)).length, count);
        await app.click('#toastClose');
        await app.page.evaluate(() => { document.getElementById('toastText').textContent = ''; });
      }
    })
  ]);
});
