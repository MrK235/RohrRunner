import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';

const context = { console, crypto: webcrypto };
context.globalThis = context;
runInContext(readFileSync(new URL('../src/project-model.js', import.meta.url), 'utf8'), createContext(context));
const model = context.RohrRunnerModel;
// Objekte aus dem VM-Kontext haben andere Prototypen als die des Tests.
const plain = value => JSON.parse(JSON.stringify(value));
const profile = (...names) => names.reduce((value, name) => model.withPerson(value, { name }), model.cleanProfile(null));

test('Kürzel entsteht aus dem Namen und weicht belegten Kürzeln aus', () => {
  assert.equal(model.suggestKuerzel('Lena Brandt'), 'LB');
  assert.equal(model.suggestKuerzel('  lena   maria brandt '), 'LB');
  assert.equal(model.suggestKuerzel('Özlem Ünal'), 'ÖÜ');
  assert.equal(model.suggestKuerzel('Lena'), 'LE');
  assert.equal(model.suggestKuerzel('Lukas Braun', ['lb']), 'LBR');
  assert.equal(model.suggestKuerzel('Li Bo', ['LB', 'LBO']), 'LB2');
  assert.equal(model.suggestKuerzel('  '), '');
});

test('Bearbeiter: anlegen, umbenennen mit gleicher ID, wechseln und zurückwechseln', () => {
  const first = profile('Lena Brandt'), lena = model.currentPerson(first);
  assert.equal(lena.kuerzel, 'LB');
  const renamed = model.withPerson(first, { name: 'Lena Brandt-Vogt', kuerzel: 'LBV' }, { rename: true });
  assert.deepEqual(plain(model.currentPerson(renamed)), { id: lena.id, name: 'Lena Brandt-Vogt', kuerzel: 'LBV' });
  assert.equal(renamed.known.length, 1);
  const switched = model.withPerson(first, { name: 'Lukas Braun' });
  assert.notEqual(model.currentPerson(switched).id, lena.id);
  assert.equal(model.currentPerson(switched).kuerzel, 'LBR', 'vorgeschlagenes Kürzel weicht aus');
  const back = model.withPerson(switched, { name: 'lena  BRANDT' });
  assert.equal(model.currentPerson(back).id, lena.id, 'bekannter Name behält seine ID');
  assert.equal(back.known.length, 2);
  assert.equal(first.known.length, 1, 'das übergebene Profil bleibt unverändert');
});

test('Bearbeiter: leere Namen, belegte Kürzel und fremde Namen werden abgewiesen', () => {
  const both = profile('Jonas Sommer', 'Lena Brandt');
  assert.throws(() => model.withPerson(both, { name: '  ' }), /Bitte einen Namen eingeben/);
  assert.throws(() => model.withPerson(both, { name: 'Lena Brandt', kuerzel: 'js' }, { rename: true }), /JS gehört schon Jonas Sommer/);
  assert.throws(() => model.withPerson(both, { name: 'jonas sommer' }, { rename: true }), /Jonas Sommer ist schon erfasst/);
});

test('Gespeicherte Bearbeiter werden geprüft; Unbrauchbares fällt weg', () => {
  for (const value of [null, 'x', 5, [], {}, { current: 'a', known: 'x' }]) assert.deepEqual(plain(model.cleanProfile(value)), { current: null, known: [] });
  const cleaned = model.cleanProfile({ current: 'weg', known: [{ id: 'a', name: ' Mira   Keller ' }, { id: 'a', name: 'Doppelt' }, { name: 'ohne ID' }, null] });
  assert.deepEqual(plain(cleaned), { current: null, known: [{ id: 'a', name: 'Mira Keller', kuerzel: 'MK' }] });
  assert.equal(model.cleanPerson({ id: 'a', name: { toString: () => 'x' } }), null);
  assert.equal(model.cleanPerson({ id: 'a', name: 'n'.repeat(500) }).name.length, 120);
});

test('Kunde und Projekt verlangen ihre Pflichtangaben, unbekannter Status wird ersetzt', () => {
  assert.throws(() => model.cleanCustomer({ name: ' ' }), /Kunde braucht einen Namen/);
  assert.throws(() => model.cleanProject({ customerId: 'k' }), /Projekt braucht einen Namen/);
  assert.throws(() => model.cleanProject({ name: 'Umbau' }), /Projekt braucht einen Kunden/);
  const project = model.cleanProject({ name: 'Umbau', customerId: 'k', status: 'Freigegeben', fremd: 1 });
  assert.equal(project.status, 'In Bearbeitung');
  assert.equal(project.bearbeiter, null);
  assert.ok(project.id.startsWith('p-') && !('fremd' in project));
});

test('Bestand wird nach Kunde und Projekt geordnet, ohne dass ein Rohrnetz verloren geht', () => {
  const customers = [{ id: 'k2', name: 'Musterkauf' }, { id: 'k1', name: 'Bäckerei Musterkorn' }],
    projects = [{ id: 'p10', name: 'Halle 10', customerId: 'k2' }, { id: 'p2', name: 'Halle 2', customerId: 'k2' }, { id: 'px', name: 'Verwaist', customerId: 'fehlt' }],
    plants = [
      { id: 'nk', name: 'NK', projectId: 'p2' }, { id: 'tk', name: 'TK', projectId: 'p2' },
      { id: 'alt', name: 'Altes Netz' }, { id: 'lose', name: 'Zuordnung fehlt', projectId: 'weg' },
      { id: 's1', name: 'NK · Stand', snapshotOf: 'nk', projectId: 'p2' }, { id: 's2', name: 'Stand ohne Original', snapshotOf: 'gelöscht' }
    ];
  const { groups, snapshots } = model.tree({ customers, projects, plants });
  assert.deepEqual(plain(groups.map(group => [group.name, group.projects.map(entry => [entry.name, entry.plants.map(plant => plant.id)])])), [
    ['Bäckerei Musterkorn', []],
    ['Musterkauf', [['Halle 2', ['nk', 'tk']], ['Halle 10', []]]],
    ['Ohne Kunde', [['Altes Netz', ['alt']], ['Stand ohne Original', ['s2']], ['Verwaist', []], ['Zuordnung fehlt', ['lose']]]]
  ]);
  assert.deepEqual(plain(snapshots.get('nk').map(item => item.id)), ['s1']);
  assert.deepEqual(plain(model.tree({}).groups), [], 'leerer Bestand zeigt keine Gruppe');
});

test('Vorhandene Kunden werden trotz Rechtsform und Schreibweise erkannt', () => {
  const customers = [{ name: 'Müller & Söhne GmbH', number: 'K-7' }, { name: 'Kühlhaus Beispiel AG', number: 'K-8' }, { name: 'Musterkauf Handels KG', number: '' }], names = (value, limit) => plain(model.similarEntries(customers, value, limit).map(item => item.name));
  assert.equal(model.companyKey('Müller GmbH & Co. KG'), model.companyKey('mueller'));
  assert.equal(model.companyKey('Bäcker e.K.'), 'baecker');
  assert.equal(model.companyKey('GmbH'), 'gmbh', 'nur eine Rechtsform bleibt stehen');
  assert.equal(model.findEntry(customers, ' musterkauf  handels kg ').name, 'Musterkauf Handels KG');
  assert.equal(model.findEntry(customers, 'k-8').name, 'Kühlhaus Beispiel AG', 'auch über die Nummer');
  assert.equal(model.findEntry(customers, 'Müller'), null, 'Ähnliches wird nur vorgeschlagen');
  assert.equal(model.findEntry(customers, ''), null);
  assert.deepEqual(names('Mueller und Söhne'), ['Müller & Söhne GmbH']);
  assert.deepEqual(names('kuhl'), ['Kühlhaus Beispiel AG']);
  assert.deepEqual(names('x'), [], 'ein einzelner Buchstabe schlägt nichts vor');
});

test('Tippfehler und Wortvarianten werden vorgeschlagen, andere Firmen und Nummern nicht', () => {
  const offers = (value, ...names) => plain(model.similarEntries(names.map(name => ({ name, number: '' })), value, 9).map(item => item.name));
  const plan = 'Bäckerei Muster GmbH';
  for (const name of ['Bäcker Muster GmbH', 'Bäckerei Mustre GmbH', 'Bäckrei Muster', 'Bäckereien Muster', 'Baecker Musster KG']) assert.deepEqual(offers(plan, name), [name], name);
  assert.deepEqual(offers(plan, 'Bäckerei Meier', 'Metzgerei Muster', 'Bäckerei Musterkauf', 'Muskat Bäckerei', 'Kühlhaus Beispiel'), []);
  assert.deepEqual(offers('Filiale Neudrof', 'Filiale Neudorf'), ['Filiale Neudorf'], 'Buchstabendreher zählt als ein Fehler');
  assert.deepEqual(offers('Halle 3', 'Halle 4', 'Umbau 2025'), []);
  assert.deepEqual(offers('Umbau 2026', 'Umbau 2025'), [], 'Zahlen müssen stimmen');
  assert.deepEqual(offers('Haus Ost', 'Haus Ist'), [], 'kurze Wörter müssen stimmen');
  assert.deepEqual(offers(plan, 'Bäcker Muster', 'Muster', 'Bäckerei Muster AG'), ['Bäckerei Muster AG', 'Muster', 'Bäcker Muster'], 'je sicherer, desto weiter vorn');
});

test('Anlagen ohne Angabe erhalten den nächsten freien Namen', () => {
  assert.equal(model.nextPlantName([]), 'Anlage 1');
  assert.equal(model.nextPlantName(['anlage 1', 'NK', 'Anlage 3']), 'Anlage 2');
  assert.equal(model.projectTitle({ number: '2026-014', name: 'Umbau' }), '2026-014 Umbau');
  assert.equal(model.projectTitle({ number: '', name: 'Umbau' }), 'Umbau');
});

test('Zuordnung in Projektdateien enthält weder IDs noch Kontakt und wird beim Lesen geprüft', () => {
  const customer = { id: 'k', name: 'Musterkauf', number: 'K-1', city: 'Musterstadt', contact: 'Frau Beispiel', revision: 3 }, project = { id: 'p', customerId: 'k', name: 'Umbau', number: '14', city: 'Neudorf', status: 'Zur Prüfung', bearbeiter: { id: 'b', name: 'Lena' }, revision: 2 };
  const written = plain(model.exportAssignment({ customer, project }));
  assert.deepEqual(written, { customer: { name: 'Musterkauf', number: 'K-1', city: 'Musterstadt' }, project: { name: 'Umbau', number: '14', city: 'Neudorf', status: 'Zur Prüfung' } });
  assert.deepEqual(plain(model.readAssignment(written)), written);
  for (const broken of [null, 'x', {}, { customer: { name: 'A' } }, { customer: { name: '' }, project: { name: 'B' } }, { customer: { name: {} }, project: { name: 'B' } }]) assert.equal(model.readAssignment(broken), null);
  assert.ok(!('contact' in model.readAssignment({ ...written, customer: { ...written.customer, contact: 'x', id: 'fremd' } }).customer));
});
