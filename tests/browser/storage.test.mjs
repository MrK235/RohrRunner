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
  await app.click('#welcomeProjects');
  await app.page.waitForSelector('.project-row');
  const found = await app.page.$$eval('.project-row', (rows, title) => {
    const row = rows.find(item => item.querySelector('b').textContent.startsWith(title));
    row?.querySelector('[data-project-action="open"]').click();
    return Boolean(row);
  }, name);
  assert.ok(found, `Projekt ${name} fehlt in der Liste`);
  await app.page.waitForFunction(() => !document.getElementById('projectsDialog').open).catch(async error => {
    throw new Error(`${name} wurde nicht geöffnet: ${await app.text('#toastText')} ${app.errors.join(' | ')}`, { cause: error });
  });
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
    sub('neue Projekte starten mit 20 K und 7 K, ältere behalten ihre Überhitzung', async app => {
      const values = async () => [await app.value('[data-setting="superheatK"]'), await app.value('[data-setting="usefulSuperheatK"]')];
      await app.newProject();
      assert.deepEqual(await values(), ['20', '7']);
      const open = settings => app.page.evaluate(async value => {
        const transfer = new DataTransfer(), input = document.getElementById('projectFile'), id = crypto.randomUUID();
        transfer.items.add(new File([JSON.stringify({ version: 1, id, name: id, nodes: [], edges: [], calibration: 0, settings: value })], 'alt.rohrrunner', { type: 'application/json' }));
        input.files = transfer.files; input.dispatchEvent(new Event('change'));
        return id;
      }, settings).then(id => app.page.waitForFunction(name => document.getElementById('projectName').value === name, {}, id));
      await open({ fluid: 'R513A', superheatK: 5 });
      assert.deepEqual(await values(), ['5', '']);
      await open({ fluid: 'R513A' });
      assert.deepEqual(await values(), ['25', '']);
      await open({ fluid: 'R513A', superheatK: 18, usefulSuperheatK: 6 });
      assert.deepEqual(await values(), ['18', '6']);
      await app.click('#tabCalculation'); await app.click('#resetSettings');
      assert.deepEqual(await values(), ['20', '7']);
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
