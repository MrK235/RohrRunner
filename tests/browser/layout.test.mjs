import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow, parallel } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());

// Zellen, deren Inhalt breiter ist als ihr Platz oder die aus der Seitenleiste ragen.
const overflowing = app => app.page.evaluate(() => {
  const panel = document.getElementById('results').getBoundingClientRect();
  return [...document.querySelectorAll('#results .result-title-row>*, #results .result-line-name, #results .result-line-values, #results .result-metric, #results .endpoint-table-header>*, #results .endpoint-result>*, #results .riser-results>summary, #results .riser-result>*')]
    .filter(cell => { const box = cell.getBoundingClientRect(), range = document.createRange(); range.selectNodeContents(cell); const content = range.getBoundingClientRect();
      return box.width && (content.width > box.width + 1 || box.right > panel.right + 1 || box.left < panel.left - 1); })
    .map(cell => `${cell.parentElement.className}: ${cell.textContent.trim().slice(0, 30)}`);
});
const setWidth = (app, width) => app.page.evaluate(value => document.documentElement.style.setProperty('--inspector-width', `${value}px`), width);

test('Oberfläche im Browser', { concurrency: parallel(4) }, async t => {
  const sub = (...args) => flow(session, t, ...args);
  await Promise.all([
    ...['refrigerant', 'secondary'].map(mode => sub(`Ergebnistabelle passt in jede Leistenbreite: ${mode}`, async app => {
      await app.sample();
      await app.click('#tabTerminals');
      await app.click('.edge-card [data-edge-riser="enabled"]'); await app.field('.edge-card [data-edge-riser="length"]', '4');
      await app.setting('mode', mode);
      await app.calculate();
      assert.equal(await app.count('.result-table-header'), 0);
      assert.equal(await app.count('.riser-result'), mode === 'refrigerant' ? 1 : 0);
      for (const width of [300, 340, 375, 390, 430, 490, 600]) {
        await setWidth(app, width);
        assert.deepEqual(await overflowing(app), [], `${width} px`);
        // Messwerte stehen in jeder Breite direkt unter ihrer Rohrgröße.
        assert.ok(await app.page.$$eval('.result-line', lines => lines.length && lines.every(line => {
          const box = line.getBoundingClientRect(), size = line.querySelector('select').getBoundingClientRect(), values = line.querySelector('.result-line-values').getBoundingClientRect();
          return values.top >= size.bottom && Math.abs(values.left - box.left) < 1 && values.right <= size.right + 1;
        })), `${width} px: Messwerte unter der Rohrgröße`);
        // Kurzname vor der Rohrgröße, Formelzeichen vor dem Wert; schmal bleiben nur die Einheiten.
        const secondary = mode === 'secondary', wide = width >= (secondary ? 390 : 375);
        assert.deepEqual(await app.page.$$eval('.result-section:first-child .result-line-name', names => names.map(name => name.textContent)), secondary ? ['VL', 'RL'] : ['SL', 'FL']);
        const [loss, speed] = await app.page.$$eval('.result-section:first-child .result-line:first-child .result-metric', metrics => metrics.map(metric => metric.innerText));
        assert.match(loss, new RegExp(`^${wide ? (secondary ? 'Δp ' : 'ΔT ') : ''}[\\d,]+ ${secondary ? 'kPa' : 'K'}$`), `${width} px`);
        assert.match(speed, new RegExp(`^${wide ? 'v ' : ''}[\\d,]+ m/s$`), `${width} px`);
        assert.equal(await app.page.$eval('.result-table', element => element.scrollWidth > element.clientWidth + 1), false, `${width} px scrollt`);
      }
    })),
    sub('Strg+Enter berechnet, Änderungen machen das Ergebnis wieder zum Entwurf', async app => {
      await app.sample();
      const calculate = async () => {
        await app.page.keyboard.down('Control'); await app.page.keyboard.press('Enter'); await app.page.keyboard.up('Control');
        await app.page.waitForFunction(() => document.querySelector('#calcBadge.valid, #calcBadge.warning'), { timeout: 60000 });
      };
      await calculate();
      await app.setting('evaporationC', '-12');
      assert.match(await app.text('#calcBadge'), /ENTWURF/);
      await calculate();
    }),
    sub('Vorabprüfung nennt alle Mängel und springt zur Stelle', async app => {
      await app.newProject();
      assert.equal(await app.page.evaluate(() => document.activeElement.id), 'stage', 'Fokus liegt auf der Zeichenfläche');
      await app.tool('start'); await app.plan(200, 400); await app.plan(800, 300); await app.tool('select');
      await app.click('#tabCalculation'); await app.click('#calculate');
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
    sub('Auswahl im Plan zeigt den Listeneintrag mittig, Klick in die Liste verschiebt sie nicht', async app => {
      await app.sample();
      await app.calculate();
      // Abstand der Eintragsmitte zur Mitte des sichtbaren Bereichs unter der Tab-Leiste.
      const offset = selector => app.page.$eval(selector, card => {
        const box = card.getBoundingClientRect(), top = document.querySelector('.inspector-tabs').getBoundingClientRect().bottom,
          bottom = document.querySelector('.inspector').getBoundingClientRect().bottom;
        return Math.abs((box.top + box.bottom) / 2 - (top + bottom) / 2);
      });
      // Leerraum um die Listen, damit jeder Eintrag bis zur Mitte scrollen kann.
      await app.page.addStyleTag({ content: '.inspector-panel{padding:900px 0}' });
      for (const [tab, cases] of [
        ['#tabResults', [['.result-section.selected', 850, 200], ['.endpoint-result.selected', 1000, 600]]],
        ['#tabTerminals', [['.terminal-card:not(.edge-card).selected', 1000, 200], ['.edge-card.selected', 850, 600]]]
      ]) {
        await app.click(tab);
        for (const [selector, x, y] of cases) for (const from of [0, 1e6]) {
          await app.plan(300, 750);
          await app.page.$eval('.inspector', (element, top) => { element.scrollTop = top; }, from);
          await app.plan(x, y);
          assert.ok(await offset(selector) < 3, `${selector}: ${await offset(selector)} px neben der Mitte`);
        }
      }
      await app.click('#tabResults');
      await app.plan(300, 750);
      const scroll = () => app.page.$eval('.inspector', element => element.scrollTop);
      await app.page.$eval('.result-section', card => { card.scrollIntoView({ block: 'center' }); card.closest('.inspector').scrollTop -= 100; });
      const before = await scroll();
      const point = await app.page.$eval('.result-section .result-section-title', title => { const box = title.getBoundingClientRect(); return { x: box.x + 20, y: box.y + box.height / 2 }; });
      await app.page.mouse.click(point.x, point.y);
      assert.equal(await app.count('.result-section.selected'), 1);
      assert.equal(await scroll(), before);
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
    sub('Rückfragen zeigen nur beschriftete Knöpfe', async app => {
      await app.sample();
      await app.projectList();
      await app.click('#overviewDetails [data-project-action="delete"]');
      await app.page.waitForSelector('#confirmDialog[open]');
      const labels = await app.page.$$eval('#confirmDialog .dialog-actions button', buttons => buttons.filter(button => button.offsetWidth).map(button => button.textContent));
      assert.deepEqual(labels, ['Abbrechen', 'Dauerhaft löschen']);
    }),
    sub('lange Listen folgen der Auswahl im Plan', async app => {
      await app.newProject();
      await app.tool('endpoint');
      for (let i = 0; i < 10; i++) await app.plan(120 + i * 100, 300);
      await app.tool('select'); await app.plan(600, 700);
      await app.plan(120 + 9 * 100, 300);
      assert.equal(await app.page.$eval('.terminal-card.selected', card => { const box = card.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight && box.height > 0; }), true);
    })
  ]);
});
