import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow, parallel } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());

const saved = app => app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert', { timeout: 5000 });
const stock = app => app.page.evaluate(async () => {
  const { customers, projects, plants } = await RohrRunnerStore.create().inventory(), name = id => customers.find(item => item.id === id)?.name;
  return { customers: customers.map(item => item.name).sort(), projects: projects.map(item => [name(item.customerId), item.number, item.name, item.bearbeiter?.name || '', item.status]).sort(), plants: plants.map(item => [projects.find(project => project.id === item.projectId)?.name || '', item.name]).sort() };
});
const type = async (app, selector, text) => { await app.page.$eval(selector, input => { input.focus(); input.select(); }); await app.page.keyboard.press('Backspace'); if (text) await app.page.keyboard.type(text); };
const fill = async (app, values) => { for (const [id, text] of Object.entries(values)) await type(app, `#form${id}`, text); };
const formOpen = app => app.page.waitForSelector('#projectForm[open]');
const formClosed = app => app.page.waitForFunction(() => !document.getElementById('projectForm').open);
const press = (app, scope, label) => app.page.$$eval(`${scope} button`, (buttons, text) => buttons.find(button => button.textContent === text && button.offsetWidth).click(), label);
const add = (app, customer, project, extra = {}) => app.page.evaluate(async (owner, name, more) => { const store = RohrRunnerStore.create(), { customers } = await store.inventory(), found = customers.find(item => item.name === owner) || await store.saveCustomer({ name: owner }); return store.saveProject({ name, customerId: found.id, ...more }); }, customer, project, extra);
const plan = (app, name, selector = '#formPdfFile', broken = false) => app.page.evaluate(async (fileName, target, bad) => {
  const doc = await PDFLib.PDFDocument.create(); doc.addPage([800, 600]);
  const transfer = new DataTransfer(), input = document.querySelector(target);
  transfer.items.add(new File([bad ? 'kein PDF' : await doc.save()], fileName, { type: 'application/pdf' }));
  input.files = transfer.files; input.dispatchEvent(new Event('change'));
}, name, selector, broken);
// Synthetischer Plan mit Schriftfeld; Zeilen sind [Beschriftung, Wert].
const titled = (app, name, rows, target = '#formPdfFile') => app.page.evaluate(async (fileName, lines, selector) => {
  const doc = await PDFLib.PDFDocument.create(), font = await doc.embedFont(PDFLib.StandardFonts.Helvetica), sheet = doc.addPage([1200, 850]);
  sheet.drawRectangle({ x: 50, y: 50, width: 700, height: 700, borderWidth: 3, borderColor: PDFLib.rgb(0, 0, 0), color: PDFLib.rgb(1, 1, 1) });
  lines.forEach(([label, value], i) => { sheet.drawText(label, { x: 900, y: 120 - i * 16, size: 8, font }); sheet.drawText(value, { x: 970, y: 120 - i * 16, size: 9, font }); });
  const transfer = new DataTransfer(), input = document.querySelector(selector); transfer.items.add(new File([await doc.save()], fileName, { type: 'application/pdf' })); input.files = transfer.files;
  document.getElementById('formPdfName').textContent = ''; input.dispatchEvent(new Event('change'));
}, name, rows, target).then(() => target === '#formPdfFile' && app.page.waitForFunction(text => document.getElementById('formPdfName').textContent === text && !document.getElementById('formPlanInfo').hidden, {}, name));
// Fängt die nächste Datei ab, statt sie zu speichern.
const exported = (app, selector) => app.page.evaluate(target => new Promise(resolve => {
  const create = URL.createObjectURL; let blob;
  URL.createObjectURL = value => { blob = value; return create.call(URL, value); };
  HTMLAnchorElement.prototype.click = function () { blob.text().then(text => resolve({ name: this.download, text })); };
  document.querySelector(target).click();
}), selector);

test('Projekte anlegen und bearbeiten im Browser', { concurrency: parallel(4) }, async t => {
  const sub = (...args) => flow(session, t, ...args);
  await Promise.all([
    sub('neues Projekt mit neuem Kunden: Pflichtangaben, Kopfzeile, Speicherung ohne gezeichnetes Netz', async app => {
      await app.click('#overviewNew'); await formOpen(app);
      assert.equal(await app.page.evaluate(() => document.activeElement.id), 'formCustomer');
      await app.click('#formSubmit');
      assert.equal(await app.text('#formError'), 'Es fehlt noch: Kunde und Projekt.');
      await app.page.keyboard.type('Musterkauf Handels KG');
      assert.equal(await app.text('#formCustomerInfo'), 'Wird als neuer Kunde angelegt.');
      await fill(app, { Name: 'Umbau Filiale Nord', Number: '2026-014', City: 'Musterstadt' });
      await app.page.keyboard.press('Enter'); await formClosed(app);
      assert.equal(await app.text('#projectCrumb'), 'Musterkauf Handels KG / 2026-014 Umbau Filiale Nord');
      assert.equal(await app.value('#projectName'), 'Anlage 1');
      assert.equal(await app.page.evaluate(() => document.activeElement.id), 'stage');
      await saved(app);
      assert.deepEqual(await stock(app), { customers: ['Musterkauf Handels KG'], projects: [['Musterkauf Handels KG', '2026-014', 'Umbau Filiale Nord', 'Test Person', 'In Bearbeitung']], plants: [['Umbau Filiale Nord', 'Anlage 1']] });
      await app.page.reload({ waitUntil: 'load' }); await app.openProject('Umbau');
      assert.match(await app.text('#projectCrumb'), /2026-014 Umbau Filiale Nord$/, 'nach dem Neustart');
    }),
    sub('vorhandene Kunden und Projekte werden erkannt statt doppelt angelegt', async app => {
      await add(app, 'Müller & Söhne GmbH', 'Umbau', { number: '14', city: 'Neudorf' });
      await app.click('#overviewNew'); await formOpen(app);
      await app.page.keyboard.type('Mueller');
      await press(app, '#formCustomerHints', 'Müller & Söhne GmbH');
      assert.equal(await app.text('#formCustomerInfo'), 'Vorhandener Kunde.');
      await press(app, '#formNameHints', '14 Umbau');
      assert.match(await app.text('#formNameInfo'), /^Vorhandenes Projekt/);
      assert.equal(await app.page.$eval('#formDetails', element => element.offsetHeight), 0, 'Angaben des vorhandenen Projekts gelten weiter');
      await fill(app, { Plant: 'TK-Verbund' });
      await app.click('#formSubmit'); await formClosed(app); await saved(app);
      const { customers, projects, plants } = await stock(app);
      assert.deepEqual([customers, projects.length, plants], [['Müller & Söhne GmbH'], 1, [['Umbau', 'TK-Verbund']]]);
    }),
    sub('altes Rohrnetz zuordnen: aus dem Editor und aus der Übersicht, samt Sicherungsstand und Rückgängig', async app => {
      await app.sample(); await app.field('#projectName', 'Markt Nord'); await saved(app);
      assert.equal(await app.text('#projectCrumb'), 'Kunde zuordnen');
      await app.click('#projectCrumb'); await formOpen(app);
      assert.equal(await app.value('#formName'), 'Markt Nord', 'bisheriger Name wird als Projekt vorgeschlagen');
      await fill(app, { Customer: 'Musterkauf', Plant: 'NK' });
      await app.click('#formSubmit'); await formClosed(app);
      assert.deepEqual([await app.text('#projectCrumb'), await app.value('#projectName')], ['Musterkauf / Markt Nord', 'NK']);
      await app.click('#undo'); await saved(app);
      assert.equal(await app.text('#projectCrumb'), 'Musterkauf / Markt Nord');
      assert.deepEqual((await stock(app)).plants.map(([project]) => project), ['Markt Nord'], 'Rückgängig löst die Zuordnung nicht');
      await app.page.evaluate(async () => { const store = RohrRunnerStore.create(); await store.save({ id: 'alt', name: 'Altes Netz', nodes: [], edges: [], settings: {} }); await store.snapshot('alt'); });
      await app.projectList();
      await app.page.waitForFunction(() => document.querySelectorAll('.overview-project').length === 2);
      await app.page.$$eval('.overview-project', buttons => buttons.find(button => button.textContent.startsWith('Altes')).click());
      await press(app, '#overviewDetails', 'Kunde zuordnen'); await formOpen(app);
      await fill(app, { Customer: 'musterkauf', Name: 'markt nord' });
      assert.match(await app.text('#formPlantInfo'), /„Altes Netz“/);
      await app.click('#formSubmit'); await formClosed(app);
      assert.equal(await app.text('#overviewDetails h2'), 'Markt Nord');
      const records = await app.page.evaluate(async () => { const { projects, plants } = await RohrRunnerStore.create().inventory(); return [projects.length, plants.length, new Set(plants.map(item => item.projectId)).size]; });
      assert.deepEqual(records, [1, 3, 1], 'ein Projekt, zwei Anlagen und der Sicherungsstand');
    }),
    sub('Angaben, Kunde und Status ändern wirkt auf Übersicht und Kopfzeile', async app => {
      await app.click('#overviewNew'); await formOpen(app);
      await fill(app, { Customer: 'Musterkauf', Name: 'Umbau' }); await app.click('#formSubmit'); await formClosed(app); await saved(app);
      await app.click('#projectCrumb'); await formOpen(app);
      assert.equal(await app.text('#projectFormTitle'), 'Angaben bearbeiten');
      await fill(app, { Number: '99', Name: 'Umbau Süd' }); await app.page.select('#formStatus', 'Zur Prüfung');
      await app.click('#formSubmit'); await formClosed(app);
      assert.equal(await app.text('#projectCrumb'), 'Musterkauf / 99 Umbau Süd');
      await add(app, 'Kühlhaus Beispiel', 'Halle 3');
      await app.projectList(); await app.page.waitForFunction(() => document.querySelectorAll('.overview-group').length === 2);
      await app.page.$$eval('.overview-group', groups => [...groups.find(group => group.querySelector('h2').textContent === 'Musterkauf').querySelectorAll('button')].find(button => button.textContent === 'Kunde bearbeiten').click());
      await app.page.waitForSelector('#customerForm[open]');
      assert.equal(await app.page.$eval('#customerRemove', button => button.offsetWidth), 0, 'Kunde mit Projekten ist nicht löschbar');
      await type(app, '#customerName', 'Kühlhaus Beispiel'); await app.page.keyboard.press('Enter');
      await app.page.waitForFunction(() => /gibt es schon/.test(document.getElementById('customerError').textContent));
      await type(app, '#customerName', 'Musterkauf GmbH'); await type(app, '#customerContact', 'Frau Beispiel'); await app.page.keyboard.press('Enter');
      await app.page.waitForFunction(() => !document.getElementById('customerForm').open);
      assert.ok((await app.page.$$eval('.overview-group h2', titles => titles.map(title => title.textContent))).includes('Musterkauf GmbH'));
      await app.click('#overviewClose');
      assert.equal(await app.text('#projectCrumb'), 'Musterkauf GmbH / 99 Umbau Süd');
    }),
    sub('Anlage hinzufügen übernimmt Grundriss und Maßstab ohne zweite Kopie, Verschieben ordnet um', async app => {
      await app.click('#overviewNew'); await formOpen(app);
      await plan(app, 'defekt.pdf', '#formPdfFile', true);
      await app.page.waitForFunction(() => /PDF konnte nicht geöffnet werden/.test(document.getElementById('formError').textContent));
      await plan(app, 'Filiale Nord.pdf');
      await app.page.waitForSelector('#formPreview:not([hidden])');
      assert.equal(await app.value('#formName'), 'Filiale Nord', 'Dateiname als Vorschlag');
      await fill(app, { Customer: 'Musterkauf', Plant: 'NK' }); await app.click('#formSubmit'); await formClosed(app);
      assert.match(await app.text('#pageLabel'), /^Filiale Nord\.pdf/);
      await app.tool('select'); await app.field('#scaleInput', '0,05'); await saved(app);
      await app.projectList(); await press(app, '#overviewDetails', 'Anlage hinzufügen'); await formOpen(app);
      assert.equal(await app.text('#formContext'), 'Musterkauf · Filiale Nord');
      assert.equal(await app.text('#formTakePlanName'), 'Filiale Nord.pdf');
      await fill(app, { Plant: 'TK' }); await app.click('#formSubmit'); await formClosed(app); await saved(app);
      assert.deepEqual([await app.value('#projectName'), await app.value('#scaleInput')], ['TK', '0,05']);
      const keys = await app.page.evaluate(async () => (await RohrRunnerStore.create().list()).map(item => item.pdfKey));
      assert.equal(keys.length, 2); assert.equal(new Set(keys).size, 1, 'beide Anlagen verweisen auf denselben Plan');
      await app.projectList(); await app.page.waitForFunction(() => document.querySelectorAll('.overview-card').length === 2);
      await press(app, '.overview-card:last-of-type', 'Verschieben'); await formOpen(app);
      assert.equal(await app.value('#formPlant'), 'TK');
      await fill(app, { Name: 'Anderes Projekt' }); await app.click('#formSubmit'); await formClosed(app);
      assert.deepEqual((await stock(app)).plants, [['Anderes Projekt', 'TK'], ['Filiale Nord', 'NK']]);
    }),
    sub('Schriftfeld füllt das Formular vor, nennt die Quelle und lässt eigene Eingaben stehen', async app => {
      await add(app, 'Musterkauf GmbH', 'Anderes');
      await app.click('#overviewNew'); await formOpen(app);
      await fill(app, { Number: 'eigene Nummer' });
      await titled(app, 'Neudorf_Marktplatz 7_22222 Neudorf.pdf', [['Bauherr:', 'Musterkauf KG'], ['Projekt:', 'Filiale'], ['Projekt-Nr.:', '2026-014'], ['Bauort:', 'Marktplatz 7, 22222 Neudrof']]);
      assert.match(await app.text('#formPlanInfo'), /^Vorschläge aus dem Plan eingetragen/);
      const values = () => app.page.evaluate(() => ['formCustomer', 'formName', 'formNumber', 'formCity'].map(id => document.getElementById(id).value));
      assert.deepEqual(await values(), ['Musterkauf GmbH', 'Filiale Neudrof, Marktplatz 7', 'eigene Nummer', 'Marktplatz 7, 22222 Neudrof']);
      assert.equal(await app.text('#formCustomerInfo'), 'Aus dem Schriftfeld, Feld „Bauherr“. Vorhandener Kunde.', 'gleiche Firma trotz anderer Rechtsform');
      assert.deepEqual(await app.page.$$eval('.form-field input.suggested', inputs => inputs.map(input => input.id)), ['formCustomer', 'formName', 'formCity']);
      await app.page.focus('#formCustomer');
      const marks = await app.page.evaluate(() => { const frame = document.getElementById('formBlock').getBoundingClientRect(); return [...document.querySelectorAll('#formBoxes i')].map(mark => { const box = mark.getBoundingClientRect(); return [mark.className, box.left >= frame.left - 2 && box.right <= frame.right + 2 && box.top >= frame.top - 2 && box.bottom <= frame.bottom + 2]; }); });
      assert.equal(marks.filter(([name]) => name === 'active').length, 1, 'das Feld mit dem Fokus ist hervorgehoben');
      assert.ok(marks.every(([, inside]) => inside), 'Markierungen liegen im Ausschnitt');
      const [drawn, frame] = await app.page.evaluate(() => { const canvas = document.getElementById('formBlock'); return [canvas, canvas.parentElement].map(element => { const box = element.getBoundingClientRect(); return [box.left, box.top, box.width, box.height].map(Math.round); }); });
      assert.deepEqual(drawn, frame, 'Zeichnung und Markierungsfläche sind deckungsgleich');
      await app.click('#formCityHints button');
      assert.deepEqual((await values()).slice(1), ['Filiale Neudorf, Marktplatz 7', 'eigene Nummer', 'Marktplatz 7, 22222 Neudorf'], 'Schreibweise aus dem Dateinamen gilt auch im Projektnamen');
      await fill(app, { Name: 'Mein Name' });
      await app.click('#formPdfRemove');
      assert.deepEqual(await values(), ['', 'Mein Name', 'eigene Nummer', ''], 'Entfernen nimmt nur unveränderte Vorschläge zurück');
      assert.equal(await app.page.$eval('#formPlanInfo', note => note.offsetHeight), 0);
    }),
    sub('Plan zu einem vorhandenen Projekt, Plan ohne Text und Zuordnen mit gespeichertem Grundriss', async app => {
      await add(app, 'Musterkauf GmbH', 'Umbau Nord', { number: '2026-014' });
      await app.click('#overviewNew'); await formOpen(app);
      await titled(app, 'a.pdf', [['Bauherr:', 'Musterkauf GmbH'], ['Bauvorhaben:', 'Filiale Nord, Umbau'], ['Projekt-Nr.:', '2026-014']]);
      assert.equal(await app.value('#formName'), 'Umbau Nord');
      assert.match(await app.text('#formNameInfo'), /^Vorhandenes Projekt/);
      await titled(app, '25-03-07_Kälte_Schloss_Beispiel.pdf', []);
      assert.deepEqual([await app.value('#formCustomer'), await app.value('#formName')], ['', 'Schloss Beispiel'], 'der neue Plan ersetzt die Vorschläge des alten');
      assert.match(await app.text('#formPlanInfo'), /^Der Plan enthält keinen auslesbaren Text\. Der Vorschlag stammt aus dem Dateinamen\./);
      assert.equal(await app.text('#formBlockLabel'), 'Ecke unten rechts vergrößert');
      await app.click('#formEmpty'); await app.page.waitForFunction(() => document.getElementById('overview').hidden);
      await titled(app, 'Altplan.pdf', [['Bauherr:', 'Kühlhaus Beispiel AG'], ['Bauvorhaben:', 'Halle 3']], '#pdfFile');
      await app.page.waitForFunction(() => document.getElementById('toastAction').textContent === 'Kunde zuordnen' && !document.getElementById('toastAction').hidden);
      await saved(app); await app.click('#toastAction'); await formOpen(app);
      await app.page.waitForFunction(() => document.getElementById('formCustomer').value === 'Kühlhaus Beispiel AG');
      assert.equal(await app.value('#formName'), 'Halle 3', 'der Dateiname war kein gewählter Projektname');
      assert.equal(await app.page.$eval('#formPdfRemove', button => button.offsetWidth), 0, 'der Plan gehört zum Rohrnetz');
      await app.click('#formSubmit'); await formClosed(app); await saved(app);
      assert.equal(await app.text('#projectCrumb'), 'Kühlhaus Beispiel AG / Halle 3');
      assert.match(await app.text('#pageLabel'), /^Altplan\.pdf/);
      await app.page.reload({ waitUntil: 'load' }); await app.openProject('Halle 3');
      assert.match(await app.text('#pageLabel'), /^Altplan\.pdf/, 'Grundriss bleibt beim Zuordnen erhalten');
    }),
    sub('ähnlicher Kunde aus dem Plan wird angeboten, nicht eingetragen; die Auswahl findet auch sein Projekt', async app => {
      await add(app, 'Bäcker Muster GmbH', 'Umbau Nord', { number: '2026-014' });
      await app.click('#overviewNew'); await formOpen(app);
      await titled(app, 'a.pdf', [['Bauherr:', 'Bäckerei Mustre GmbH'], ['Bauvorhaben:', 'Filiale Nord, Umbau'], ['Projekt-Nr.:', '2026-014']]);
      assert.equal(await app.value('#formCustomer'), 'Bäckerei Mustre GmbH', 'nichts wird von selbst ersetzt');
      assert.match(await app.text('#formCustomerInfo'), /Ohne Auswahl wird ein neuer Kunde angelegt\.$/);
      assert.match(await app.text('#formCustomerHints'), /^Ist es dieser Kunde\?/);
      assert.equal(await app.text('#formNameInfo'), 'Aus dem Schriftfeld, Feld „Bauvorhaben“.');
      await press(app, '#formCustomerHints', 'Bäcker Muster GmbH');
      assert.deepEqual([await app.value('#formCustomer'), await app.value('#formName')], ['Bäcker Muster GmbH', 'Umbau Nord']);
      assert.match(await app.text('#formNameInfo'), /^Vorhandenes Projekt/);
      await app.click('#formSubmit'); await formClosed(app); await saved(app);
      const { customers, projects } = await stock(app);
      assert.deepEqual([customers, projects.length], [['Bäcker Muster GmbH'], 1], 'keine Dublette');
    }),
    sub('leere Projekte und Kunden lassen sich löschen, belegte nicht', async app => {
      const project = await add(app, 'Musterkauf', 'Leer');
      const refused = await app.page.evaluate(async entry => {
        const store = RohrRunnerStore.create(), message = promise => promise.then(() => '', error => error.message);
        await store.save({ id: 'n', name: 'NK', nodes: [], edges: [], settings: {}, projectId: entry.id });
        const result = [await message(store.removeProject(entry.id)), await message(store.removeCustomer(entry.customerId))];
        await store.remove('n'); return result;
      }, project);
      assert.deepEqual(refused, ['Das Projekt enthält noch Anlagen.', 'Der Kunde hat noch Projekte.']);
      await app.page.reload({ waitUntil: 'load' }); await app.page.waitForSelector('.overview-project');
      await press(app, '#overviewDetails', 'Leeres Projekt löschen'); await app.page.waitForSelector('#confirmDialog[open]'); await app.click('#confirmAccept');
      await app.page.waitForSelector('.overview-empty');
      await app.page.$$eval('.overview-filter', buttons => buttons.find(button => button.textContent.startsWith('Musterkauf')).click());
      await app.click('#overviewCustomer'); await app.page.waitForSelector('#customerForm[open]'); await app.click('#customerRemove');
      await app.page.waitForSelector('#confirmDialog[open]'); await app.click('#confirmAccept');
      await app.page.waitForFunction(async () => !(await RohrRunnerStore.create().inventory()).customers.length);
    }),
    sub('CSV und Projektdatei nennen Kunde und Projekt, ein Import ordnet sie im eigenen Bestand zu', async app => {
      await app.sample(); await app.click('#projectCrumb'); await formOpen(app);
      await fill(app, { Customer: 'Musterkauf', Name: 'Umbau', Number: '2026-014', City: 'Neudorf', Plant: 'NK' }); await app.click('#formSubmit'); await formClosed(app);
      await app.calculate();
      const csv = await exported(app, '#exportCsv');
      assert.equal(csv.name, '2026-014 Umbau - NK-berechnung.csv');
      for (const line of ['"Kunde";"Musterkauf"', '"Projekt";"Umbau"', '"Projektnummer";"2026-014"', '"Standort";"Neudorf"', '"Anlage";"NK"', '"Bearbeiter";"Test Person"']) assert.ok(csv.text.includes(line), line);
      await app.projectList();
      const file = await exported(app, '#overviewDetails [data-project-action="export"]'), data = JSON.parse(file.text);
      assert.equal(file.name, '2026-014 Umbau - NK.rohrrunner');
      assert.deepEqual([data.assignment.customer.name, data.assignment.project.number, 'projectId' in data], ['Musterkauf', '2026-014', false]);
      const load = text => app.page.evaluate(value => { const transfer = new DataTransfer(), input = document.getElementById('projectFile'); transfer.items.add(new File([value], 'a.rohrrunner', { type: 'application/json' })); input.files = transfer.files; input.dispatchEvent(new Event('change')); }, text);
      await load(JSON.stringify({ ...data, id: 'fremd', sourceId: 'fremd', name: 'TK' }));
      await app.page.waitForFunction(() => document.getElementById('projectName').value === 'TK' && document.getElementById('projectCrumb').textContent === 'Musterkauf / 2026-014 Umbau'); await saved(app);
      assert.deepEqual((await stock(app)).plants, [['Umbau', 'NK'], ['Umbau', 'TK']], 'vorhandener Kunde und vorhandenes Projekt werden wiederverwendet');
      await load(JSON.stringify({ ...data, id: 'fremd2', sourceId: 'fremd2', name: 'X', assignment: { customer: { name: 'Neuer Kunde' }, project: { name: 'Neubau' } } }));
      await app.page.waitForFunction(() => document.getElementById('projectCrumb').textContent === 'Neuer Kunde / Neubau');
    }),
    sub('Speicherkonflikt: ein anderes Projekt verdrängt die ungespeicherten Änderungen nicht', async app => {
      await app.sample(); await app.field('#projectName', 'Meins'); await saved(app);
      await app.page.evaluate(async () => { const store = RohrRunnerStore.create(), [record] = await store.list(); await store.save({ ...record, name: 'Fremder Stand' }); await store.save({ id: 'zwei', name: 'Zweites', nodes: [], edges: [], settings: {} }); });
      await app.tool('endpoint'); await app.plan(300, 700); await app.page.waitForSelector('#conflictNotice:not(.hidden)');
      await app.projectList();
      await app.click('#overviewNew'); await formOpen(app); await fill(app, { Customer: 'Musterkauf', Name: 'Neu' }); await app.click('#formSubmit');
      await app.page.waitForFunction(() => /in einem anderen Fenster geändert/.test(document.getElementById('formError').textContent));
      assert.deepEqual((await stock(app)).customers, [], 'nichts angelegt');
      await app.click('#projectForm [data-close]');
      await app.page.$$eval('.overview-table tr', rows => rows.find(row => row.textContent.includes('Zweites')).querySelector('.overview-plant').click());
      await app.page.waitForSelector('#toast.error:popover-open');
      assert.equal(await app.network(), '5 Knoten · 3 Leitungen');
    })
  ]);
});
