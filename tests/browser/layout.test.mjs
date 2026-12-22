import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());

// Zellen, deren Inhalt breiter ist als ihr Platz oder die aus der Seitenleiste ragen.
const overflowing = app => app.page.evaluate(() => {
  const panel = document.getElementById('results').getBoundingClientRect();
  return [...document.querySelectorAll('#results .result-table-header>*, #results .result-section-row>*, #results .endpoint-table-header>*, #results .endpoint-result>*')]
    .filter(cell => { const box = cell.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(cell); const content = range.getBoundingClientRect();
      return box.width && (content.width > box.width + 1 || box.right > panel.right + 1 || box.left < panel.left - 1); })
    .map(cell => `${cell.parentElement.className}: ${cell.textContent.trim().slice(0, 30)}`);
});
const setWidth = (app, width) => app.page.evaluate(value => document.documentElement.style.setProperty('--inspector-width', `${value}px`), width);

test('Oberfläche im Browser', { concurrency: 4 }, async t => {
  const sub = (...args) => flow(session, t, ...args);
  await Promise.all([
    ...['refrigerant', 'secondary'].map(mode => sub(`Ergebnistabelle passt in jede Leistenbreite: ${mode}`, async app => {
      await app.sample();
      await app.setting('mode', mode);
      await app.calculate();
      for (const width of [340, 390, 430, 490, 600]) {
        await setWidth(app, width);
        assert.deepEqual(await overflowing(app), [], `${width} px`);
        assert.equal(await app.page.$eval('.result-table', element => element.scrollWidth > element.clientWidth + 1), false, `${width} px scrollt`);
      }
    })),
    sub('Berechnen in der Kopfzeile zeigt den Zustand des Ergebnisses', async app => {
      await app.sample();
      assert.equal(await app.text('#calculateTop'), 'Berechnen');
      await app.click('#calculateTop');
      await app.page.waitForFunction(() => document.getElementById('calculateTop').textContent === 'Aktuell');
      await app.setting('evaporationC', '-12');
      assert.equal(await app.text('#calculateTop'), 'Neu berechnen');
      await app.page.keyboard.down('Control'); await app.page.keyboard.press('Enter'); await app.page.keyboard.up('Control');
      await app.page.waitForFunction(() => document.getElementById('calculateTop').textContent === 'Aktuell');
    }),
    sub('Vorabprüfung nennt alle Mängel und springt zur Stelle', async app => {
      await app.newProject();
      assert.equal(await app.page.evaluate(() => document.activeElement.id), 'stage', 'Fokus liegt auf der Zeichenfläche');
      await app.tool('start'); await app.plan(200, 400); await app.plan(800, 300); await app.tool('select');
      await app.click('#calculateTop');
      const messages = await app.page.$$eval('#calculationError .issue', items => items.map(item => item.textContent));
      assert.ok(messages.length >= 4, messages.join(' | '));
      assert.ok(messages.some(text => /Maßstab/.test(text)) && messages.some(text => /Leistung/.test(text)) && messages.some(text => /nicht angeschlossen/.test(text)));
      await app.page.$$eval('#calculationError .issue', items => items.find(item => /Leistung/.test(item.textContent)).click());
      assert.match(await app.text('#selectionInfo'), /Kühlstelle 01/);
    }),
    sub('Schaltflächen ohne Auswahl sind gesperrt, Hinweise folgen dem Werkzeug', async app => {
      await app.sample();
      await app.plan(300, 750);
      assert.equal(await app.page.$eval('#deleteSelection', button => button.disabled), true);
      await app.plan(1000, 200);
      assert.equal(await app.page.$eval('#deleteSelection', button => button.disabled), false);
      const hints = new Set();
      for (const name of ['select', 'start', 'endpoint', 'pipe']) { await app.tool(name); hints.add(await app.text('#canvasHint')); }
      assert.equal(hints.size, 4);
    }),
    sub('Fehler bleiben sichtbar, bis sie geschlossen werden', async app => {
      await app.newProject();
      await app.page.evaluate(() => {
        const transfer = new DataTransfer(), input = document.getElementById('projectFile');
        transfer.items.add(new File(['kein JSON'], 'defekt.rohrrunner'));
        input.files = transfer.files; input.dispatchEvent(new Event('change'));
      });
      await app.page.waitForSelector('#toast.error:popover-open');
      await new Promise(resolve => setTimeout(resolve, 6500));
      assert.equal(await app.count('#toast:popover-open'), 1);
      await app.click('#toastClose');
      assert.equal(await app.count('#toast:popover-open'), 0);
    }),
    sub('lange Listen lassen sich durchsuchen und folgen der Auswahl im Plan', async app => {
      await app.newProject();
      await app.tool('endpoint');
      for (let i = 0; i < 10; i++) await app.plan(120 + i * 100, 300);
      await app.tool('select'); await app.plan(600, 700);
      await app.field('#listFilter', '07');
      assert.equal(await app.page.$$eval('.terminal-card', cards => cards.filter(card => card.offsetParent).length), 1);
      await app.plan(120 + 9 * 100, 300);
      assert.equal(await app.page.$eval('.terminal-card.selected', card => { const box = card.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight && box.height > 0; }), true);
    })
  ]);
});
