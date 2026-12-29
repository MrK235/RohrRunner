import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { start, flow, parallel } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());

// Fängt ausgegebene Dateien ab, statt sie zu speichern.
const capture = app => app.page.evaluate(() => {
  const blobs = new Map(), create = URL.createObjectURL;
  window.exported = [];
  URL.createObjectURL = blob => { const url = create.call(URL, blob); blobs.set(url, blob); return url; };
  HTMLAnchorElement.prototype.click = function () { window.exported.push(new File([blobs.get(this.href)], this.download)); };
});
const exported = async (app, selector) => {
  const before = await app.page.evaluate(() => window.exported.length);
  await app.page.$eval(selector, element => element.click());
  await app.page.waitForFunction(count => window.exported.length > count, {}, before);
  return app.page.evaluate(() => window.exported.at(-1).name);
};
const message = async (app, pattern) => {
  await app.page.waitForFunction(source => document.getElementById('toast').matches(':popover-open') && new RegExp(source).test(document.getElementById('toastText').textContent), {}, pattern.source);
  return app.page.$eval('#toast', toast => toast.classList.contains('error'));
};
const drop = (app, target, make) => app.page.evaluate((selector, source) => {
  const transfer = new DataTransfer();
  transfer.items.add(source === 'zip' ? window.exported.at(-1) : new File(['x'], source));
  document.querySelector(selector).dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
}, target, make);

test('Export und Öffnen im Browser', { concurrency: parallel(4) }, async t => {
  const sub = (name, body) => flow(session, t, name, body);
  await Promise.all([
    sub('alle Exporte melden sich gleich und lassen den Speicherstatus stehen', async app => {
      await app.sample(); await app.calculate(); await capture(app);
      await app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert');
      for (const [selector, name, label] of [
        ['#exportProject', 'Neues Rohrnetz-projektpaket.zip', 'Projektpaket'],
        ['#exportPlanPdf', 'Neues Rohrnetz-rohrnetz.pdf', 'PDF Rohrnetz'],
        ['#exportReportPdf', 'Neues Rohrnetz-berechnung.pdf', 'PDF Berechnung'],
        ['#exportCsv', 'Neues Rohrnetz-berechnung.csv', 'Berechnungs-CSV'],
        ['#exportMaterialsCsv', 'Neues Rohrnetz-materialliste.csv', 'Material-CSV']
      ]) {
        assert.equal(await exported(app, selector), name);
        assert.equal(await message(app, new RegExp(`^${label} wird heruntergeladen: `)), false);
        assert.equal(await app.text('#saveState'), 'Gespeichert');
      }
      await app.projectList();
      assert.equal(await exported(app, '[data-project-action="export"]'), 'Neues Rohrnetz.rohrrunner');
      assert.equal(await message(app, /^Projektdatei wird heruntergeladen: /), false);
    }),
    sub('fehlgeschlagene Exporte bleiben als Fehler stehen und nennen die Ausgabe', async app => {
      await app.sample(); await app.calculate();
      await app.page.evaluate(() => { URL.createObjectURL = () => { throw new Error('Testfehler'); }; });
      for (const [selector, label] of [['#exportPlanPdf', 'PDF Rohrnetz'], ['#exportReportPdf', 'PDF Berechnung'], ['#exportCsv', 'Berechnungs-CSV'], ['#exportMaterialsCsv', 'Material-CSV'], ['#exportProject', 'Projektpaket']]) {
        await app.page.$eval(selector, element => element.click());
        assert.equal(await message(app, new RegExp(`^${label} konnte nicht exportiert werden: Testfehler`)), true, label);
      }
    }),
    sub('CSV-Schaltflächen sind ohne aktuelles Ergebnis gesperrt', async app => {
      await app.sample();
      const state = () => app.page.$$eval('.export-csv', buttons => buttons.map(button => [button.disabled, button.title.split(' · ')[1] || '']));
      assert.deepEqual(await state(), [[true, 'zuerst das Netz berechnen'], [true, 'zuerst das Netz berechnen']]);
      await app.calculate();
      assert.deepEqual(await state(), [[false, ''], [false, '']]);
      await app.setting('evaporationC', '-12');
      assert.deepEqual(await state(), [[true, 'Ergebnis veraltet, zuerst neu berechnen'], [true, 'Ergebnis veraltet, zuerst neu berechnen']]);
    }),
    sub('ein Export verdeckt keinen Speicherkonflikt', async app => {
      await app.sample(); await capture(app);
      await app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert');
      await app.page.evaluate(async () => {
        const store = RohrRunnerStore.create(), [record] = await store.list();
        await store.save({ ...record, name: 'Fremder Stand' });
        new BroadcastChannel('rohrrunner.projects').postMessage({ type: 'saved', id: record.id, windowId: 'anderes' });
      });
      await app.page.waitForSelector('#conflictNotice:not(.hidden)');
      await exported(app, '#exportProject');
      assert.match(await app.text('#saveState'), /Nicht gespeichert/);
      assert.ok(await app.page.evaluate(() => document.getElementById('conflictNotice').getBoundingClientRect().right <= document.querySelector('.inspector').getBoundingClientRect().left), 'Hinweis verdeckt die Seitenleiste nicht');
    }),
    sub('„Neues Projekt“ öffnet auch eine Projektdatei, per Auswahl und durch Ablegen', async app => {
      const folder = mkdtempSync(join(tmpdir(), 'rohrrunner-export-')), path = join(folder, 'Bestand.rohrrunner');
      const stored = name => JSON.stringify({ version: 1, name, calibration: 0.05, nodes: [{ id: 's', type: 'start', name: 'Start', x: 0, y: 0 }], edges: [] });
      const opened = name => app.page.waitForFunction(text => document.getElementById('overview').hidden && !document.getElementById('projectForm').open && document.getElementById('projectName').value === text, {}, name);
      try {
        writeFileSync(path, stored('Aus Auswahl'));
        // Vom Startbildschirm über die Dateiauswahl, die hinter keinem gesperrten Bereich liegen darf
        await app.click('#overviewNew'); await app.page.waitForSelector('#projectForm[open]');
        const [chooser] = await Promise.all([app.page.waitForFileChooser(), app.click('#formOpen')]);
        await chooser.accept([path]); await opened('Aus Auswahl');
        // Aus der Kopfzeile, Datei auf den Dialog gezogen
        await app.click('#resetProject'); await app.page.waitForSelector('#projectForm[open]');
        await app.page.evaluate(text => {
          const transfer = new DataTransfer(); transfer.items.add(new File([text], 'Abgelegt.rohrrunner'));
          document.getElementById('projectForm').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
        }, stored('Abgelegt'));
        await opened('Abgelegt');
        assert.deepEqual(await app.page.$$eval('.top-actions .icon-button:not([data-person-button],.theme-toggle)', items => items.map(item => item.textContent.trim())), ['Projekte', 'Neu', 'ZIP Export']);
      } finally { rmSync(folder, { recursive: true, force: true }); }
    }),
    sub('Projektpaket lässt sich ohne Entpacken wieder öffnen, auch vom Startbildschirm', async app => {
      await app.sample(); await capture(app);
      await app.field('#projectName', 'Paketnetz');
      await exported(app, '#exportProject');
      await drop(app, '#stage', 'zip');
      await app.page.waitForSelector('#confirmDialog[open]'); await app.click('#confirmAlternative');
      await message(app, /^Projekt importiert/);
      assert.equal(await app.value('#projectName'), 'Paketnetz');
      assert.match(await app.network(), /4 Knoten · 3 Leitungen/);
      // Derselbe Weg über die Projektübersicht.
      await app.projectList();
      assert.equal(await app.count('#overviewOpen'), 1);
      await drop(app, '#overview', 'zip');
      await app.page.waitForSelector('#confirmDialog[open]'); await app.click('#confirmAlternative');
      await app.page.waitForFunction(() => document.getElementById('overview').hidden);
      await drop(app, '#stage', 'Bild.png');
      assert.equal(await message(app, /^Bitte eine PDF-Datei, eine \.rohrrunner-Datei oder ein Projektpaket ablegen/), false);
      await drop(app, '#stage', 'defekt.rohrrunner');
      assert.equal(await message(app, /^Projekt konnte nicht geöffnet werden: Die Datei ist keine RohrRunner-Projektdatei/), true);
    }),
    sub('Planlänge enthält die Steigleitung auch ohne aktuelle Berechnung', async app => {
      await app.sample();
      await app.page.evaluate(() => {
        const box = document.querySelector('[data-edge-riser="enabled"]'); box.checked = true; box.dispatchEvent(new Event('change'));
        const length = document.querySelector('[data-edge-riser="length"]'); length.value = '3'; length.dispatchEvent(new Event('change'));
      });
      const lengths = async () => [await app.page.$$eval('.length-annotation text', labels => labels.map(label => label.textContent).sort()), await app.page.$$eval('.edge-card .terminal-card-length strong', items => items.map(item => item.textContent).sort())];
      const [plan, list] = await lengths();
      assert.deepEqual(plan, list);
      // Der Klickpunkt weicht je nach Browser um einen Bildpunkt ab; geprüft wird deshalb der Zuschlag von 3 m.
      const metres = plan.map(text => Number(text.replace(' m', '').replace(',', '.'))).sort((x, y) => x - y);
      assert.ok(Math.abs(metres.at(-1) - metres[0] - 3) < 0.25, plan.join());
      await app.calculate();
      assert.deepEqual((await lengths())[0], plan, 'Länge ändert sich durch die Berechnung nicht');
    }),
    sub('Kopfzeile bleibt ab 960 px ohne Überdeckung', async app => {
      await app.sample(); await app.calculate();
      for (const width of [960, 1040, 1100, 1180, 1300, 1440]) {
        await app.page.setViewport({ width, height: 800 });
        const boxes = await app.page.evaluate(() => ['.topbar .brand', '.topbar .project-title', '#calcBadge', '.top-actions'].map(selector => { const box = document.querySelector(selector).getBoundingClientRect(); return [Math.round(box.left), Math.round(box.right)]; }));
        for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1], `${width} px: ${JSON.stringify(boxes)}`);
        assert.ok(boxes.at(-1)[1] <= width && boxes[1][1] - boxes[1][0] >= 80, `${width} px: ${JSON.stringify(boxes)}`);
      }
    })
  ]);
});
