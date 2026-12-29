import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow, parallel } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());

test('Editor im Browser', { concurrency: parallel(4) }, async t => {
  const sub = (...args) => flow(session, t, ...args);
  await Promise.all([
    sub('zeichnen, rechnen und rückgängig machen', async app => {
      await app.sample();
      assert.equal(await app.network(), '4 Knoten · 3 Leitungen');
      await app.calculate();
      assert.match(await app.text('#calcBadge'), /GRENZEN EINGEHALTEN|PRÜFEN/);
      assert.equal(await app.count('.result-section'), 3);
      await app.click('#undo');
      assert.match(await app.text('#issues'), /Ergebnis veraltet/);
    }),
    sub('leeres Pflichtfeld verhindert die Berechnung und führt zum Feld', async app => {
      await app.sample();
      await app.setting('evaporationC', '');
      await app.click('#calculate');
      assert.match(await app.text('#calculationError'), /Verdampfung: Bitte einen Wert eingeben/);
      assert.notEqual(await app.page.$eval('#results', element => element.dataset.hasResult), '1');
      await app.click('#calculationError .issue');
      assert.equal(await app.page.evaluate(() => document.activeElement.dataset.setting), 'evaporationC');
      await app.setting('evaporationC', '-10');
      await app.calculate();
    }),
    sub('Einstellungen, Maßstab und Name lassen sich einzeln zurücknehmen', async app => {
      await app.sample();
      const before = await app.network();
      await app.setting('evaporationC', '-6');
      await app.click('#undo');
      assert.equal(await app.value('[data-setting="evaporationC"]'), '-10');
      assert.equal(await app.network(), before);
      await app.click('#redo');
      assert.equal(await app.value('[data-setting="evaporationC"]'), '-6');
      await app.field('#scaleInput', '0,2');
      await app.click('#undo');
      assert.equal(await app.value('#scaleInput'), '0,05');
      await app.click('#tabTerminals');
      // Chromium rundet Mausklicks auf ganze Bildschirmpixel; 0,1 m sind zwei Planpunkte.
      const length = Number((await app.text('.edge-card .terminal-card-length strong')).replace(' m', '').replace(',', '.'));
      assert.ok([25, 15].some(expected => Math.abs(length - expected) < 0.11), `${length} m`);
      await app.field('#projectName', 'Anderer Name');
      await app.click('#undo');
      assert.equal(await app.value('#projectName'), 'Neues Rohrnetz');
    }),
    sub('abgebrochene Leitung hinterlässt nichts', async app => {
      await app.sample();
      const before = await app.network();
      for (const point of [[400, 700], [450, 400]]) {
        await app.tool('pipe');
        await app.plan(...point);
        await app.page.keyboard.press('Escape');
        assert.equal(await app.network(), before, point.join());
      }
      await app.tool('pipe'); await app.plan(400, 700); await app.click('#undo');
      assert.equal(await app.network(), before);
    }),
    sub('Fang gilt in Bildschirmpixeln und lässt sich mit Alt abschalten', async app => {
      await app.sample();
      for (let i = 0; i < 8; i++) await app.click('#zoomIn');
      await new Promise(resolve => setTimeout(resolve, 900));
      await app.tool('pipe');
      const before = await app.network();
      await app.plan(600, 400, { dy: 30 });
      assert.equal(await app.network(), '5 Knoten · 3 Leitungen', 'Klick 30 px daneben teilt die Leitung nicht');
      await app.page.keyboard.press('Escape');
      assert.equal(await app.network(), before);
      await app.tool('pipe');
      await app.plan(600, 400, { dy: 5 });
      assert.equal(await app.network(), '5 Knoten · 4 Leitungen', 'gezielter Klick teilt die Leitung');
      await app.page.keyboard.press('Escape');
      await app.tool('pipe');
      await app.page.keyboard.down('Alt');
      await app.plan(600, 400, { dy: 6 });
      await app.page.keyboard.up('Alt');
      assert.equal(await app.network(), '5 Knoten · 3 Leitungen', 'Alt setzt frei');
    }),
    sub('Tastenkürzel stören das Zeichnen nicht', async app => {
      await app.sample();
      await app.tool('select');
      await app.page.keyboard.press('l');
      await app.plan(400, 700);
      await app.page.keyboard.down('Control'); await app.page.keyboard.press('s'); await app.page.keyboard.up('Control');
      assert.equal(await app.page.$eval('#stage', element => element.dataset.tool), 'pipe');
      await app.page.keyboard.press('Escape');
      for (const [key, tool] of [['a', 'start'], ['k', 'endpoint'], ['s', 'select']]) {
        await app.page.keyboard.press(key);
        assert.equal(await app.page.$eval('#stage', element => element.dataset.tool), tool);
      }
      await app.page.keyboard.type('?');
      assert.ok(await app.count('#shortcutList dt') > 10);
    }),
    sub('Namen wiederholen sich nach dem Löschen nicht, manuelle Größe zeigt die Automatik richtig', async app => {
      await app.sample();
      await app.plan(1000, 200);
      await app.page.keyboard.press('Delete');
      await app.tool('endpoint'); await app.plan(900, 100); await app.tool('select');
      const names = await app.page.$$eval('.terminal-name input', inputs => inputs.map(input => input.value));
      assert.deepEqual(names.sort(), ['Kühlstelle 02', 'Kühlstelle 03']);
    }),
    sub('Steigleitungslänge erscheint nur im Kältemittelkreis und bleibt beim Wechsel erhalten', async app => {
      await app.sample();
      const lengths = async () => { await app.click('#tabTerminals'); return app.page.$$eval('.terminal-card .terminal-card-length strong', items => items.map(item => parseFloat(item.textContent.replace(',', '.'))).reduce((a, b) => a + b, 0)); };
      const plain = await lengths();
      await app.click('.edge-card [data-edge-riser="enabled"]');
      await app.field('.edge-card [data-edge-riser="length"]', '4');
      const withRiser = await lengths();
      assert.ok(withRiser > plain);
      await app.setting('mode', 'secondary');
      assert.equal(await lengths(), plain);
      await app.calculate();
      const shown = await app.page.$$eval('.edge-card .terminal-card-length strong', items => items.map(item => item.textContent).sort()),
        calculated = await app.page.$$eval('#results .result-length', items => items.map(item => item.textContent).sort());
      assert.deepEqual(shown, calculated, 'Liste und Ergebnis zeigen dieselben Längen');
      await app.setting('mode', 'refrigerant');
      assert.equal(await lengths(), withRiser);
    }),
    sub('Steigleitung wird mit der Berechnung geprüft, im Plan markiert und im Dialog automatisch nachgerechnet', async app => {
      await app.sample();
      await app.setting('minVelocityMS', '0,1');
      await app.click('#tabTerminals');
      await app.click('.edge-card [data-edge-riser="enabled"]');
      await app.field('.edge-card [data-edge-riser="length"]', '4');
      const checked = () => app.page.waitForFunction(() => !document.getElementById('riserApply').disabled),
        marker = () => app.page.$eval('#network .riser-marker', item => item.classList.contains('success'));
      assert.equal(await marker(), false, 'vor der Berechnung orange');
      await app.click('#network .riser-marker');
      assert.equal(await app.count('#riserDialog[open]'), 0, 'ohne Ergebnis kein Dialog');
      await app.calculate();
      await app.click('#tabResults');
      assert.equal(await app.text('.riser-result .riser-state.success'), 'OK');
      assert.equal(await marker(), true);
      // Aus dem Plan öffnen: rechnet ohne weiteren Klick, auch nach neuer Größe und Länge
      await app.click('#network .riser-marker');
      assert.equal(await app.count('#riserDialog[open]'), 1);
      await checked();
      assert.equal(await app.count('#riserPreview.ok'), 1);
      assert.equal(await app.count('#riserCalcBadge.valid'), 1);
      const before = await app.text('#riserPreview');
      const smaller = await app.page.$eval('#riserSize', select => { const auto = select.selectedOptions[0].textContent.replace(' auto', ' mm'), sizes = [...select.options]; return sizes[sizes.findIndex(option => option.textContent === auto) - 1].value; });
      await app.page.select('#riserSize', smaller);
      await checked();
      assert.notEqual(await app.text('#riserPreview'), before);
      await app.page.$eval('#riserLength', input => input.select());
      await app.page.keyboard.type('0');
      await app.page.waitForSelector('#riserPreview.limit');
      assert.equal(await app.page.$eval('#riserApply', button => button.disabled), true);
      await app.page.$eval('#riserLength', input => input.select());
      await app.page.keyboard.type('3');
      await checked();
      await app.click('#riserDialog .dialog-actions [data-close]');
      assert.equal(await app.value('.edge-card [data-edge-riser="length"]'), '4', 'Abbrechen ändert nichts');
      await app.click('.riser-result');
      await checked();
      await app.page.select('#riserSize', smaller);
      await checked();
      await app.click('#riserApply');
      assert.equal(await app.count('#riserDialog[open]'), 0);
      await app.click('#network .riser-marker');
      await checked();
      assert.equal(await app.value('#riserSize'), smaller);
      await app.click('#riserDialog .dialog-actions [data-close]');
      // Änderung am Netz macht das Ergebnis alt, die nächste Berechnung prüft erneut
      await app.setting('minVelocityMS', '30');
      assert.equal(await marker(), false);
      await app.calculate();
      assert.equal(await marker(), false);
      await app.click('#tabResults');
      assert.equal(await app.text('.riser-result .riser-state:not(.success)'), 'prüfen');
      await app.setting('mode', 'secondary');
      assert.equal(await app.count('#network .riser-marker'), 0);
    }),
    sub('Steigleitungsdialog prüft beide Grenzen, setzt zurück und entfernt', async app => {
      await app.sample();
      await app.click('#tabTerminals');
      const index = await app.page.$$eval('.edge-card', cards => cards.findIndex(card => /Start/.test(card.querySelector('b').textContent)));
      await (await app.page.$$('.edge-card [data-edge-riser="enabled"]'))[index].click();
      await (await app.page.$$('.edge-card [data-edge-riser="length"]'))[index].click({ clickCount: 3 }); await app.page.keyboard.type('4'); await app.page.keyboard.press('Tab');
      await app.setting('minPartLoadPercent', '100');
      await app.calculate();
      const checked = () => app.page.waitForFunction(() => !document.getElementById('riserApply').disabled),
        open = async () => { await app.click('#network .riser-marker'); await checked(); },
        success = () => app.page.$eval('#network .riser-marker', item => item.classList.contains('success'));
      await open();
      assert.equal(await app.text('#riserLimits'), '7,0 bis 30,0');
      assert.equal(await app.value('#riserSize'), 'auto');
      assert.match(await app.page.$eval('#riserSize', select => select.selectedOptions[0].textContent), /^\d+ × [\d,]+ auto$/);
      // Unverändert übernehmen legt die Größe nicht fest.
      await app.click('#riserApply'); await open();
      assert.equal(await app.value('#riserSize'), 'auto');
      await app.page.select('#riserSize', '28x1.5'); await checked();
      assert.equal(await app.count('#riserPreview.limit .riser-value.high'), 1);
      assert.match(await app.text('#riserStatus'), /Höchstgeschwindigkeit überschritten/);
      assert.equal(await app.count('#riserCalcBadge.warning'), 1);
      await app.click('#riserApply');
      assert.equal(await success(), false, 'zu schnell ist nicht in Ordnung');
      // Zurücksetzen gilt erst mit dem Übernehmen.
      await open();
      await app.page.$eval('#riserLength', input => { input.focus(); input.select(); }); await app.page.keyboard.type('6');
      await app.click('#riserReset'); await checked();
      assert.deepEqual([await app.value('#riserSize'), await app.value('#riserLength')], ['auto', '4']);
      assert.equal(await app.count('#riserPreview.ok'), 1);
      await app.click('#riserDialog .dialog-actions [data-close]'); await open();
      assert.equal(await app.value('#riserSize'), '28x1.5', 'Abbrechen verwirft das Zurücksetzen');
      await app.click('#riserTabDouble'); await checked();
      await app.click('#riserReset'); await checked();
      assert.equal(await app.page.$eval('#riserTabSingle', tab => tab.getAttribute('aria-selected')), 'true');
      await app.click('#riserApply'); await open();
      assert.equal(await app.value('#riserSize'), 'auto');
      // Entfernen rechnet neu und lässt sich zurücknehmen.
      const settled = () => app.page.waitForFunction(() => document.querySelector('#calcBadge.valid, #calcBadge.warning'));
      await app.click('#riserRemove');
      assert.equal(await app.count('#riserDialog[open]'), 0);
      await settled();
      assert.equal(await app.count('#network .riser-marker'), 0);
      assert.equal(await app.text('#toastText'), 'Steigleitung entfernt.');
      await app.click('#tabTerminals');
      const field = async name => (await app.page.$$eval(`.edge-card [data-edge-riser="${name}"]`, inputs => inputs.map(input => input.type === 'checkbox' ? input.checked : input.value)))[index];
      assert.deepEqual([await field('enabled'), await field('length')], [false, '0']);
      await app.click('#toastAction');
      assert.equal(await app.count('#network .riser-marker'), 1);
      assert.deepEqual([await field('enabled'), await field('length')], [true, '4']);
    }),
    sub('Steigleitungsliste lässt sich abarbeiten, Rohrstrecken bleiben davon unberührt', async app => {
      await app.sample();
      await app.click('#tabTerminals');
      for (let i = 0; i < 3; i++) {
        await (await app.page.$$('.edge-card [data-edge-riser="enabled"]'))[i].click();
        await (await app.page.$$('.edge-card [data-edge-riser="length"]'))[i].click({ clickCount: 3 }); await app.page.keyboard.type('4'); await app.page.keyboard.press('Tab');
      }
      await app.setting('minPartLoadPercent', '100');
      await app.setting('maxVelocityMS', '15');
      await app.calculate();
      const checked = () => app.page.waitForFunction(() => !document.getElementById('riserApply').disabled),
        names = selector => app.page.$$eval(selector, items => items.map(item => item.querySelector('b, .riser-name').textContent)),
        focused = () => app.page.evaluate(() => document.activeElement.dataset.riser && document.activeElement.querySelector('.riser-name').textContent),
        apply = async (row, size) => {
          await (await app.page.$$('.riser-result'))[row].click(); await checked();
          await app.page.select('#riserSize', size); await checked(); await app.click('#riserApply');
        };
      // Sichtbar markierte Einträge (Rahmen in der Auswahlfarbe) und zusätzliche Fokusrahmen.
      const marked = () => app.page.$$eval('.riser-result', items => items.filter(item => getComputedStyle(item).boxShadow !== 'none').map(item => item.querySelector('.riser-name').textContent)),
        outlined = () => app.page.$$eval('.riser-result', items => items.filter(item => { const style = getComputedStyle(item); return style.outlineStyle !== 'none' && !/, 0\)$|transparent/.test(style.outlineColor); }).length),
        chosen = () => app.page.$$eval('.riser-result.selected .riser-name', items => items.map(item => item.textContent));
      // Gleiche Reihenfolge und Namen wie die Rohrstrecken, zwischen Kühlstellen und Rohrstrecken.
      const all = await names('.riser-result');
      assert.deepEqual(all, await names('.result-section'));
      assert.deepEqual(await app.page.$$eval('#results>details>summary', items => items.map(item => item.firstChild.textContent)), ['Kühlstellen', 'Steigleitungen', 'Rohrstrecken']);
      assert.equal(await app.text('.riser-count'), 'alle OK');
      assert.equal(await app.count('#issues .issue'), 0);
      // Zwei Steigleitungen zu eng: eine Zeile oben, der Grund am Eintrag, die Rohrstrecken bleiben ungefärbt.
      await apply(0, '22x1'); await apply(2, '35x1.5');
      assert.equal(await app.text('.riser-count'), '2 von 3 prüfen');
      assert.deepEqual(await app.page.$$eval('#issues .issue', items => items.map(item => item.textContent).filter(text => !/Druckverlust/.test(text))), ['2 von 3 Steigleitungen prüfen']);
      assert.match(await app.text('.riser-result.limit .riser-reason'), /^Volllast [\d,]+ m\/s, über 15 m\/s$/);
      assert.equal(await app.count('.result-section .result-metric.limit:nth-child(2)'), 0, 'Geschwindigkeit der Rohrstrecken');
      assert.equal(await app.count('.result-section .riser-state'), 0);
      // Übernehmen führt zum nächsten offenen Eintrag, auch über das Listenende hinweg.
      assert.equal(await focused(), all[0]);
      await app.click('#issues .issue:last-child');
      assert.equal(await focused(), all[0]);
      await app.page.keyboard.press('Enter'); await checked();
      await app.click('#riserReset'); await checked(); await app.click('#riserApply');
      assert.equal(await focused(), all[2]);
      assert.deepEqual([await marked(), await chosen(), await outlined()], [[all[2]], [all[2]], 0], 'genau eine Markierung, gleich der Auswahl');
      await app.page.focus('.riser-result');
      assert.deepEqual([await marked(), await outlined()], [[all[0]], 0], 'der Fokus ersetzt die Markierung der Auswahl');
      await app.page.evaluate(() => document.activeElement.blur());
      assert.deepEqual(await marked(), [all[2]]);
      // Entfernen aus der Liste: Der erledigte Eintrag verschwindet, zugeklappte Gruppen bleiben zu.
      await app.click('.pipe-results>summary');
      await (await app.page.$$('.riser-result'))[2].click(); await checked();
      await app.click('#riserRemove');
      await app.page.waitForFunction(() => document.querySelectorAll('.riser-result').length === 2 && document.querySelector('#calcBadge.valid'));
      assert.deepEqual(await app.page.$$eval('#results>details', items => items.map(item => item.open)), [true, true, false]);
      assert.equal(await app.text('.riser-count'), 'alle OK');
      assert.equal(await focused(), all[0]);
      // Eine Änderung am Netz macht auch die Liste alt.
      await app.setting('evaporationC', '-12');
      await app.click('#tabResults');
      assert.equal(await app.text('.riser-count'), 'neu berechnen');
      assert.equal(await app.count('.riser-state.success'), 0);
      await app.setting('mode', 'secondary'); await app.calculate();
      assert.equal(await app.count('.riser-results'), 0);
    }),
    sub('Geprüfte Steigleitungen gelten als OK und oben steht kein Hinweis mehr', async app => {
      await app.sample();
      await app.click('#tabTerminals');
      for (let i = 0; i < 2; i++) {
        await (await app.page.$$('.edge-card [data-edge-riser="enabled"]'))[i].click();
        await (await app.page.$$('.edge-card [data-edge-riser="length"]'))[i].click({ clickCount: 3 }); await app.page.keyboard.type('4'); await app.page.keyboard.press('Tab');
      }
      // Hoher Mindestwert: Beide Steigleitungen sind zu langsam, sonst ist nichts zu beanstanden.
      await app.setting('minPartLoadPercent', '100');
      await app.setting('minVelocityMS', '25');
      await app.calculate();
      const checked = () => app.page.waitForFunction(() => !document.getElementById('riserApply').disabled),
        open = async row => { await (await app.page.$$('.riser-result'))[row].click(); await checked(); },
        states = () => app.page.$$eval('.riser-result .riser-state', items => items.map(item => item.textContent)),
        focused = () => app.page.evaluate(() => [...document.querySelectorAll('.riser-result')].indexOf(document.activeElement)),
        above = () => app.page.$$eval('#issues:not(.hidden) .issue', items => items.map(item => item.textContent)),
        badge = () => app.page.$eval('#calcBadge', item => [item.classList.contains('valid'), item.textContent.trim()]);
      assert.deepEqual([await states(), await above(), await badge()], [['prüfen', 'prüfen'], ['2 von 2 Steigleitungen prüfen'], [false, 'PRÜFEN']]);
      // Übernehmen ohne Bestätigung lässt den Eintrag offen.
      await open(0);
      assert.equal(await app.page.$eval('#riserConfirm', button => button.hidden), false);
      await app.click('#riserApply');
      assert.deepEqual(await states(), ['prüfen', 'prüfen']);
      await open(0); await app.click('#riserConfirm');
      assert.deepEqual([await states(), await above(), await badge()], [['OK', 'prüfen'], ['1 von 2 Steigleitungen prüfen'], [false, 'PRÜFEN']]);
      assert.equal(await focused(), 1, 'weiter zum nächsten offenen Eintrag');
      assert.match(await app.text('.riser-result:not(.check,.limit) .riser-reason'), /^Geprüft: Volllast [\d,]+ m\/s, unter 25 m\/s/);
      await open(1); await app.click('#riserConfirm');
      assert.deepEqual([await states(), await above(), await badge()], [['OK', 'OK'], [], [true, 'GEPRÜFT']]);
      assert.equal(await app.text('.riser-count'), 'alle OK');
      assert.equal(await app.count('#network .riser-marker.success'), 2);
      assert.equal(await app.count('.riser-result .riser-reason.reviewed'), 2, 'die Hinweise bleiben am Eintrag stehen');
      // Eine Neuberechnung mit gleichen Werten behält die Bestätigung.
      await app.calculate();
      assert.deepEqual([await states(), await badge()], [['OK', 'OK'], [true, 'GEPRÜFT']]);
      // Strengere Vorgabe: Die Entscheidung deckt den neuen Stand nicht mehr.
      await app.setting('minVelocityMS', '27'); await app.calculate();
      assert.deepEqual([await states(), await badge()], [['prüfen', 'prüfen'], [false, 'PRÜFEN']]);
      assert.match(await app.text('.riser-result .riser-reason.notice'), /Frühere Bestätigung gilt nicht mehr/);
      await app.setting('minVelocityMS', '25'); await app.calculate();
      assert.deepEqual(await states(), ['OK', 'OK']);
      // Aufheben und rückgängig machen
      await open(0);
      assert.equal(await app.text('#riserApply'), 'Bestätigung aufheben');
      assert.match(await app.text('#riserStatus'), /^✓ Geprüft und bestätigt/);
      assert.deepEqual([await app.count('#riserPreview.ok .riser-card.ok'), await app.count('#riserPreview .riser-value.low')], [1, 1], 'grün, der abweichende Wert bleibt markiert');
      await app.click('#riserApply');
      assert.deepEqual(await states(), ['prüfen', 'OK']);
      await app.click('#undo'); await app.calculate();
      assert.deepEqual(await states(), ['OK', 'OK']);
    }),
    sub('Doppelte Steigleitung wird im Reiter ausgelegt und erscheint in allen Listen', async app => {
      await app.sample();
      await app.click('#tabTerminals');
      const index = await app.page.$$eval('.edge-card', cards => cards.findIndex(card => /Start/.test(card.querySelector('b').textContent)));
      const nth = async (selector, position) => (await app.page.$$(selector))[position];
      await (await nth('.edge-card [data-edge-riser="enabled"]', index)).click();
      await (await nth('.edge-card [data-edge-riser="length"]', index)).click({ clickCount: 3 }); await app.page.keyboard.type('4'); await app.page.keyboard.press('Tab');
      await app.calculate();
      const checked = () => app.page.waitForFunction(() => !document.getElementById('riserApply').disabled),
        kind = () => app.page.$$eval('.edge-card .edge-riser span:last-child', items => items.map(item => item.textContent)),
        materials = () => app.page.$$eval('#materials .material-section', sections => Object.fromEntries(sections.map(section => [section.querySelector('b').textContent,
          [...section.querySelectorAll('.material-row')].map(row => [row.querySelector('span').textContent, parseFloat(row.querySelector('b').textContent.replace(',', '.'))])])));
      const sum = rows => rows.reduce((total, [, value]) => total + value, 0), before = await materials(),
        length = await app.page.$$eval('#results .result-length', items => items.map(item => item.textContent));
      await app.click('#tabResults');
      await app.click('.riser-result');
      await checked();
      assert.equal(await app.page.$eval('#riserTabSingle', tab => tab.getAttribute('aria-selected')), 'true');
      // Reiterwechsel mit Klick und Pfeiltaste; die Größen schlägt die Berechnung vor.
      await app.click('#riserTabDouble');
      await checked();
      assert.equal(await app.count('#riserPanel label[data-riser-kind="single"]:not([hidden])'), 0);
      const sizes = [await app.value('#riserSmallSize'), await app.value('#riserLargeSize')];
      assert.ok(sizes.every(Boolean) && parseFloat(sizes[0]) <= parseFloat(sizes[1]), sizes.join());
      const cards = () => app.page.$$eval('#riserPreview .riser-card:not([hidden])', items => items.map(item => item.querySelectorAll('.riser-value').length));
      assert.deepEqual(await cards(), [2, 2]);
      await app.page.focus('#riserTabDouble'); await app.page.keyboard.press('ArrowLeft');
      await checked();
      assert.deepEqual(await cards(), [2]);
      await app.page.keyboard.press('ArrowRight');
      await checked();
      assert.deepEqual([await app.value('#riserSmallSize'), await app.value('#riserLargeSize')], sizes);
      await app.click('#riserApply');
      assert.equal(await app.count('#riserDialog[open]'), 0);
      assert.equal((await kind())[index], 'doppelt');
      assert.match(await app.text('.riser-result .riser-pipes'), /^doppelt \d+ × [\d,]+ \+ \d+ × [\d,]+ mm$/);
      assert.equal(await app.text('#network .riser-marker text'), 'S+');
      const after = await materials(), riser = 'Steigleitung · Saugleitung', hose = 'Armaflex Schlauch · Steigleitung';
      assert.equal(sum(before[riser]), 4);
      assert.equal(sum(after[riser]), 8, 'Rohr für beide Leitungen');
      assert.equal(sum(after[hose]), 8, 'Dämmung für beide Leitungen');
      assert.deepEqual(after.Rohrleitung, before.Rohrleitung, 'übrige Rohre unverändert');
      assert.equal(sum(after['T-Stücke · gleich']), sum(before['T-Stücke · gleich']) + 2);
      assert.equal(sum(after['Ölsiphon · doppelte Steigleitung']), 1);
      assert.deepEqual(await app.page.$$eval('#results .result-length', items => items.map(item => item.textContent)), length, 'Trassenlänge unverändert');
      // Eine neue Netzberechnung behält Ausführung und Größen.
      await app.calculate();
      assert.deepEqual((await materials())[riser], after[riser]);
      await app.click('#network .riser-marker');
      await checked();
      assert.equal(await app.page.$eval('#riserTabDouble', tab => tab.getAttribute('aria-selected')), 'true');
      assert.deepEqual([await app.value('#riserSmallSize'), await app.value('#riserLargeSize')], sizes);
      // Zurück zur einfachen Ausführung
      await app.click('#riserTabSingle'); await checked(); await app.click('#riserApply');
      assert.equal((await kind())[index], 'ja');
      assert.equal(sum((await materials())[riser]), 4);
      assert.equal((await materials())['Ölsiphon · doppelte Steigleitung'], undefined);
      await app.page.keyboard.down('Control'); await app.page.keyboard.press('z'); await app.page.keyboard.up('Control');
      assert.equal((await kind())[index], 'doppelt', 'Rückgängig stellt die Ausführung wieder her');
      await app.click('#tabTerminals');
      await (await nth('.edge-card [data-edge-riser="enabled"]', index)).click();
      assert.equal((await kind())[index], 'ja', 'Abschalten entfernt auch die doppelte Ausführung');
      assert.equal(await app.count('#network .riser-marker'), 0);
    }),
    sub('Minimale Teillast in Prozent prüft Steigleitungen und gilt nur im Kältemittelkreis', async app => {
      await app.sample();
      await app.click('#tabTerminals');
      const index = await app.page.$$eval('.edge-card', cards => cards.findIndex(card => /Start/.test(card.querySelector('b').textContent)));
      await (await app.page.$$('.edge-card [data-edge-riser="enabled"]'))[index].click();
      await (await app.page.$$('.edge-card [data-edge-riser="length"]'))[index].click({ clickCount: 3 }); await app.page.keyboard.type('4'); await app.page.keyboard.press('Tab');
      assert.equal(await app.value('[data-setting="minPartLoadPercent"]'), '25', 'Standard für neue Projekte');
      await app.setting('minPartLoadPercent', '');
      await app.calculate();
      assert.equal(await app.count('#issues .issue'), 0, 'ohne Vorgabe nur ein Hinweis');
      assert.match(await app.text('.riser-result .riser-reason.notice'), /^Hinweis: Teillast \(8,0 kW\)/);
      assert.equal(await app.count('#resultNotices .issue'), 0);
      assert.equal(await app.text('.riser-count'), 'OK');
      await app.setting('minPartLoadPercent', '30');
      assert.equal(await app.count('#calcBadge.draft'), 1, 'neue Vorgabe macht das Ergebnis alt');
      await app.calculate();
      assert.equal(await app.text('#issues .issue'), 'Steigleitung prüfen');
      assert.match(await app.text('.riser-result.check .riser-reason'), /^Teillast \(6,0 kW\) [\d,]+ m\/s, unter 7 m\/s: Ölrückführung prüfen$/);
      const checked = () => app.page.waitForFunction(() => !document.getElementById('riserApply').disabled);
      await app.click('.riser-result'); await checked();
      assert.equal(await app.count('#riserPreview.check .riser-card.low .riser-value.low'), 1, 'nur die Teillast ist orange');
      assert.equal(await app.count('#riserPreview .riser-card.low .riser-value.ok'), 1);
      await app.click('#riserTabDouble'); await checked();
      assert.match(await app.text('#riserPreview.ok .riser-card[data-riser-card="small"]'), /Teillast 6,0\skW/);
      assert.match(await app.text('#riserPreview .riser-card[data-riser-card="large"]'), /Öl verschließt/);
      await app.click('#riserApply');
      assert.equal(await app.count('#issues .issue'), 0);
      assert.equal(await app.text('.riser-result .riser-state.success'), 'OK');
      // Am Anschluss einer einzelnen Kühlstelle gibt es keine Teillast.
      await app.click('#tabTerminals');
      const end = await app.page.$$eval('.edge-card', cards => cards.findIndex(card => /^Kühlstelle/.test(card.querySelector('b').textContent)));
      await (await app.page.$$('.edge-card [data-edge-riser="enabled"]'))[end].click();
      await (await app.page.$$('.edge-card [data-edge-riser="length"]'))[end].click({ clickCount: 3 }); await app.page.keyboard.type('2'); await app.page.keyboard.press('Tab');
      await app.calculate();
      const opened = await app.page.$$eval('.riser-result', buttons => { const button = buttons.find(item => /einfach/.test(item.textContent)); button.click(); return buttons.length; });
      assert.equal(opened, 2); await checked();
      assert.match(await app.text('#riserPreview .riser-card[data-riser-card="single"]'), /Teillastimmer 100 %/);
      await app.click('#riserTabDouble'); await checked();
      assert.match(await app.text('#riserPreview .riser-card[data-riser-card="large"]'), /Teillastimmer 100 %/);
      await app.click('#riserDialog .dialog-actions [data-close]');
      await app.setting('minPartLoadPercent', '120');
      await app.click('#calculate');
      assert.match(await app.text('#calculationError'), /Minimale Teillast ist außerhalb des zulässigen Bereichs \(1 bis 100\)/);
      const hidden = () => app.page.$eval('[data-setting="minPartLoadPercent"]', input => input.closest('label').classList.contains('hidden') && document.getElementById('partLoadNote').classList.contains('hidden'));
      assert.equal(await hidden(), false);
      await app.setting('mode', 'secondary');
      assert.equal(await hidden(), true);
      await app.calculate();
      await app.setting('mode', 'refrigerant');
      await app.click('#resetSettings');
      assert.equal(await app.value('[data-setting="minPartLoadPercent"]'), '25', 'Zurücksetzen stellt den Standard her');
    }),
    sub('eigene Standardwerte gelten für neue Projekte und Zurücksetzen, nicht für bestehende', async app => {
      await app.newProject();
      await app.click('#tabCalculation');
      const value = key => app.value(`[data-setting="${key}"]`), message = text => app.page.waitForFunction(expected => document.getElementById('toastText').textContent.includes(expected), {}, text);
      assert.deepEqual(await app.page.$$eval('[data-setting="fluid"] option', options => options.map(option => option.textContent)), ['R134a', 'R404A', 'R407C', 'R448A', 'R449A', 'R452A', 'R513A', 'R744']);
      assert.equal(await value('fluid'), 'R513A', 'die Sortierung ändert die Vorauswahl nicht');
      assert.equal(await app.page.$eval('#clearStandard', button => button.disabled), true);
      // Unzulässige Werte werden nicht zum Standard.
      await app.setting('evaporationC', '');
      await app.click('#saveStandard'); await message('Standard nicht gesetzt');
      assert.equal(await app.text('#standardState'), 'WERKSVORGABEN');
      await app.setting('evaporationC', '-8'); await app.setting('condensationC', '40'); await app.setting('usefulSuperheatK', '');
      await app.page.select('[data-setting="fluid"]', 'R448A');
      await app.click('#saveStandard'); await message('als Standard gesetzt');
      assert.equal(await app.text('#standardState'), 'EIGENE WERTE');
      await app.setting('evaporationC', '-20');
      await app.click('#resetSettings');
      assert.deepEqual([await value('evaporationC'), await value('usefulSuperheatK')], ['-8', '']);
      // Der Standard für R448A gibt keine Drücke und Temperaturen für R744 vor.
      await app.page.select('[data-setting="fluid"]', 'R744');
      assert.deepEqual([await value('condensationC'), await value('designPressureBar')], ['5', '100']);
      await app.click('#resetSettings');
      assert.deepEqual([await value('fluid'), await value('condensationC'), await value('evaporationC')], ['R744', '5', '-8']);
      await app.page.select('[data-setting="fluid"]', 'R513A');
      assert.equal(await value('condensationC'), '40');
      // Nach dem Neuladen übernimmt ein neues Projekt den Standard.
      await app.page.reload({ waitUntil: 'load' }); await app.newProject();
      assert.deepEqual([await value('fluid'), await value('evaporationC'), await value('condensationC')], ['R448A', '-8', '40']);
      await app.click('#tabCalculation');
      await app.click('#clearStandard'); await message('Werksvorgaben');
      assert.deepEqual([await value('evaporationC'), await app.text('#standardState')], ['-8', 'WERKSVORGABEN'], 'das Projekt bleibt unverändert');
      await app.click('#toastAction');
      assert.deepEqual([await value('fluid'), await value('evaporationC'), await value('condensationC'), await value('usefulSuperheatK')], ['R448A', '-10', '45', '7']);
    }),
    sub('Steigleitungszeichnung trägt die Eingabefelder und passt in jede Breite', async app => {
      await app.sample();
      await app.click('#tabTerminals');
      const index = await app.page.$$eval('.edge-card', cards => cards.findIndex(card => /Start/.test(card.querySelector('b').textContent)));
      await (await app.page.$$('.edge-card [data-edge-riser="enabled"]'))[index].click();
      await (await app.page.$$('.edge-card [data-edge-riser="length"]'))[index].click({ clickCount: 3 }); await app.page.keyboard.type('4'); await app.page.keyboard.press('Tab');
      await app.calculate();
      const checked = () => app.page.waitForFunction(() => !document.getElementById('riserApply').disabled);
      await app.click('.riser-result'); await checked();
      await app.click('#riserTabDouble'); await checked();
      const pipe = () => app.page.$$eval('#riserDrawing .rf-line:not(.rf-main)', items => Math.max(...items.map(item => item.getBBox().height > 90 ? item.getBBox().width : 0)));
      const before = await pipe(), smaller = await app.page.$eval('#riserLargeSize', select => select.options[select.selectedIndex - 1].value);
      await app.page.select('#riserLargeSize', smaller); await checked();
      assert.ok(await pipe() < before, 'das Rohr wird mit der Auswahl dünner');
      // Beim Tippen bleiben Feld und Fokus erhalten, die Zeichnung wartet neutral auf das Ergebnis.
      await app.page.$eval('#riserLength', input => { input.focus(); input.select(); }); await app.page.keyboard.type('6,5');
      assert.equal(await app.count('#riserPreview.pending'), 1);
      assert.equal(await app.count('#riserDrawing .rf-ok, #riserDrawing .rf-low'), 0);
      await checked();
      assert.deepEqual([await app.value('#riserLength'), await app.page.evaluate(() => document.activeElement.id)], ['6,5', 'riserLength']);
      assert.match(await app.text('#riserCurrent'), /2 × 6,5 m$/);
      await app.page.keyboard.press('Backspace'); await app.page.keyboard.press('Backspace'); await app.page.keyboard.press('Backspace');
      await app.page.waitForSelector('#riserPreview.limit');
      assert.equal(await app.page.$eval('#riserLength', input => input.getAttribute('aria-invalid')), 'true');
      assert.match(await app.text('#riserStatus'), /Länge größer 0 m/);
      await app.page.keyboard.type('4'); await checked();
      assert.equal(await app.page.$eval('#riserLength', input => input.getAttribute('aria-invalid')), 'false');
      // Tafeln und Längenfeld überdecken weder einander noch Rohre oder Beschriftung und bleiben im Rahmen.
      const clashes = () => app.page.evaluate(() => {
        const rect = element => element.getBoundingClientRect(), frame = rect(document.getElementById('riserPreview')), found = [],
          boxes = [...document.querySelectorAll('#riserPreview .riser-card:not([hidden]), #riserLengthField')].map(element => [element.id || element.dataset.riserCard, rect(element)]),
          parts = [...document.querySelectorAll('#riserDrawing .rf-line, #riserDrawing text')].map(element => [element.textContent || 'Rohr', rect(element)]);
        const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
        boxes.forEach(([name, box], i) => {
          if (box.left < frame.left || box.right > frame.right || box.bottom > frame.bottom) found.push(`${name} außerhalb`);
          for (const [other, part] of [...boxes.slice(i + 1), ...parts.filter(([, part]) => part.width < 60 || part.height < 60)]) if (overlap(box, part)) found.push(`${name} / ${other}`);
        });
        const field = document.getElementById('riserLength');
        if (field.scrollWidth > field.clientWidth) found.push('Länge abgeschnitten');
        return found;
      });
      for (const [small, large] of [['first', 'first'], ['first', 'last'], ['last', 'last']]) {
        for (const [id, which] of [['riserSmallSize', small], ['riserLargeSize', large]])
          await app.page.$eval(`#${id}`, (select, end) => { select.selectedIndex = end === 'first' ? 0 : select.options.length - 1; }, which);
        await app.page.$eval('#riserLargeSize', select => select.dispatchEvent(new Event('change')));
        // Sehr enge Rohre können auch mit einer Fehlermeldung enden; die Anordnung muss trotzdem passen.
        await app.page.waitForSelector('#riserPreview:not(.pending)');
        for (const width of [1440, 700, 400]) {
          await app.page.setViewport({ width, height: 900 });
          await app.page.waitForFunction(narrow => (document.querySelector('#riserDrawing svg').viewBox.baseVal.width < 400) === narrow, {}, width < 641);
          assert.deepEqual(await clashes(), [], `${small}/${large} bei ${width} px`);
        }
        await app.page.setViewport({ width: 1440, height: 900 });
      }
    }),
    sub('Steigleitungswarnung steht einmal in der Steigleitungsliste, nicht an Rohrstrecke und Kühlstellen', async app => {
      await app.sample();
      await app.setting('minVelocityMS', '30');
      await app.click('#tabTerminals');
      // Gemeinsame Strecke zwischen Start und T-Stück
      const index = await app.page.$$eval('.edge-card', cards => cards.findIndex(card => /Start/.test(card.querySelector('b').textContent)));
      const inputs = await app.page.$$('.edge-card [data-edge-riser="enabled"]');
      await inputs[index].click();
      const lengths = await app.page.$$('.edge-card [data-edge-riser="length"]');
      await lengths[index].click({ clickCount: 3 }); await app.page.keyboard.type('4'); await app.page.keyboard.press('Tab');
      await app.calculate();
      const messages = await app.page.$$eval('#issues .issue', items => items.map(item => item.textContent).filter(text => /Steigleitung/.test(text)));
      assert.deepEqual(messages, ['Steigleitung prüfen']);
      assert.match(await app.text('.riser-result:is(.check, .limit)'), /^T-1 ↔ Start.*Ölrückführung prüfen$/);
      assert.equal(await app.count('.riser-result'), 1);
      assert.equal(await app.count('.result-section.check, .result-section.limit'), 0);
      assert.equal(await app.count('.endpoint-result.check, .endpoint-result.limit'), 0);
    }),
    sub('manuelle Kälteträgergröße behält die automatische Größe als Vergleich', async app => {
      await app.sample();
      await app.setting('mode', 'secondary');
      await app.calculate();
      const select = '.result-section .result-size-select.suction', automatic = await app.page.$eval(select, element => element.options[0].text);
      await app.page.select(select, '54x1.5');
      await app.page.waitForFunction(selector => document.querySelector(selector)?.value === '54x1.5' && !document.getElementById('calcBadge').classList.contains('running'), {}, select);
      assert.equal(await app.page.$eval(select, element => element.options[0].text), automatic);
    })
  ]);
});
