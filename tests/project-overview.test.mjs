import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';

const context = { console, crypto: webcrypto };
context.globalThis = context;
createContext(context);
for (const file of ['project-model', 'project-overview']) runInContext(readFileSync(new URL(`../src/${file}.js`, import.meta.url), 'utf8'), context);
const { index, view, mark, facts, changedText, queryWords } = context.RohrRunnerOverview;
const plain = value => JSON.parse(JSON.stringify(value));

const people = { LB: { id: 'b1', name: 'Lena Brandt', kuerzel: 'LB' }, JS: { id: 'b2', name: 'Jonas Sommer', kuerzel: 'JS' } };
const helpers = { mediumLabel: settings => settings.fluid || 'R513A', resultState: plant => ({ state: plant.lastResult ? 'current' : 'none', label: '' }), person: person => person };
const plant = (id, name, projectId, fluid, updatedAt, extra = {}) => ({ id, name, projectId, settings: { fluid }, nodes: [{ type: 'endpoint', coolingKW: 10 }, { type: 'endpoint', coolingKW: '2.5' }, { type: 'start' }], updatedAt, ...extra });
const inventory = {
  customers: [{ id: 'k1', name: 'Musterkauf Handels KG', number: 'K-1001', city: 'Musterstadt', contact: 'Frau Beispiel' }, { id: 'k2', name: 'Kühlhaus Beispiel AG', number: 'K-1004', city: 'Neudorf', contact: '' }],
  projects: [
    { id: 'p1', customerId: 'k1', name: 'Umbau Filiale Nord', number: '2026-014', city: 'Musterstadt', status: 'In Bearbeitung', bearbeiter: people.LB },
    { id: 'p2', customerId: 'k1', name: 'Neubau Filiale Hafen', number: '2026-021', city: 'Beispielhausen', status: 'Zur Prüfung', bearbeiter: people.JS },
    { id: 'p3', customerId: 'k2', name: 'Kälteraum Straße 7', number: '2025-067', city: 'Neudorf', status: 'Abgeschlossen', bearbeiter: people.LB }
  ],
  plants: [
    plant('a1', 'NK-Verbund', 'p1', 'R448A', 500, { pdfName: 'Erdgeschoss.pdf' }), plant('a2', 'TK-Verbund', 'p1', 'R744', 300), plant('a3', 'NK-Verbund', 'p2', 'R513A', 900), plant('a4', 'Raum 7', 'p3', 'R134a', 700),
    plant('a5', 'Rohrnetz Entwurf', null, 'R448A', 100, { bearbeiter: people.LB }), plant('s1', 'Entwurf · Stand 1', null, 'R448A', 50, { snapshotOf: 'a5' })
  ]
};
const entries = index(inventory, helpers);
const names = options => plain(view(entries, options).groups.map(group => [group.title, group.rows.map(row => row.entry.name)]));
const found = query => plain(view(entries, { query }).groups.flatMap(group => group.rows.map(row => row.entry.name))).sort();

test('Übersicht gruppiert nach Kunde, Bearbeiter und Status, neueste Projekte zuerst', () => {
  assert.deepEqual(names({ done: true }), [['Kühlhaus Beispiel AG', ['Kälteraum Straße 7']], ['Musterkauf Handels KG', ['Neubau Filiale Hafen', 'Umbau Filiale Nord']], ['Ohne Kunde', ['Rohrnetz Entwurf']]]);
  assert.deepEqual(names({ group: 'person' }), [['Jonas Sommer', ['Neubau Filiale Hafen']], ['Lena Brandt', ['Umbau Filiale Nord', 'Rohrnetz Entwurf']]]);
  assert.deepEqual(names({ group: 'status', done: true }).map(([title]) => title), ['In Bearbeitung', 'Zur Prüfung', 'Abgeschlossen', 'Nicht zugeordnet']);
  const all = view(entries, { done: true });
  assert.deepEqual([all.projects, all.customers], [4, 2]);
});

test('Filter grenzen ein; Abgeschlossenes ist ausgeblendet, die Suche findet es trotzdem', () => {
  assert.deepEqual(names({ filter: { type: 'mine' }, me: people.LB }).flatMap(([, list]) => list), ['Umbau Filiale Nord', 'Rohrnetz Entwurf']);
  assert.deepEqual(names({ filter: { type: 'mine' }, me: null }), []);
  assert.deepEqual(names({ filter: { type: 'loose' } }), [['Ohne Kunde', ['Rohrnetz Entwurf']]]);
  assert.deepEqual(names({ filter: { type: 'customer', id: 'k2' } }), []);
  assert.deepEqual(names({ filter: { type: 'customer', id: 'k2' }, query: 'raum' }), [['Kühlhaus Beispiel AG', ['Kälteraum Straße 7']]]);
  assert.deepEqual(names({ filter: { type: 'person', id: 'b2' } }), [['Musterkauf Handels KG', ['Neubau Filiale Hafen']]]);
});

test('Suche verbindet alle Ebenen und behandelt Umlaute und ß in jeder Schreibweise gleich', () => {
  assert.deepEqual(found('musterkauf hafen'), ['Neubau Filiale Hafen']);
  assert.deepEqual(found('NORD  filiale'), ['Umbau Filiale Nord'], 'Wortfolge und Großschreibung sind egal');
  for (const query of ['kühlhaus', 'kuehlhaus', 'kuhlhaus', 'Kälteraum', 'kaelteraum', 'strasse', 'straße']) assert.deepEqual(found(query), ['Kälteraum Straße 7'], query);
  assert.deepEqual(found('2026-014'), ['Umbau Filiale Nord']);
  assert.deepEqual(found('hafen nord'), [], 'jedes Wort muss vorkommen');
  assert.deepEqual(found('.*'), [], 'Eingaben sind kein Suchmuster');
  assert.equal(found('   ').length, 3, 'leere Suche zeigt alles Offene');
});

test('Treffer in nicht sichtbaren Angaben nennen ihren Grund', () => {
  const reasons = query => plain(view(entries, { query }).groups.flatMap(group => group.rows.map(row => [row.entry.name, row.reasons])));
  assert.deepEqual(reasons('r744'), [['Umbau Filiale Nord', ['R744 in TK-Verbund']]]);
  assert.deepEqual(reasons('erdgeschoss'), [['Umbau Filiale Nord', ['Grundriss Erdgeschoss.pdf']]]);
  assert.deepEqual(reasons('js'), [['Neubau Filiale Hafen', ['Bearbeiter Jonas Sommer']]]);
  assert.deepEqual(reasons('nord frau'), [['Umbau Filiale Nord', ['Kontakt Frau Beispiel']]]);
  assert.deepEqual(reasons('sicherungsstand'), [['Rohrnetz Entwurf', ['Sicherungsstand']]]);
  assert.deepEqual(reasons('filiale hafen'), [['Neubau Filiale Hafen', []]]);
});

test('Hervorhebung trifft die richtigen Zeichen, auch wenn Umlaute anders geschrieben sind', () => {
  const marked = (text, query) => mark(text, queryWords(query)).map(part => part.hit ? `[${part.text}]` : part.text).join('');
  assert.equal(marked('Kühlraum Süd', 'kuehl sud'), '[Kühl]raum [Süd]');
  assert.equal(marked('Straße 7', 'strasse'), '[Straße] 7');
  assert.equal(marked('Halle 3', 'xyz'), 'Halle 3');
  assert.equal(marked('<b>', 'b'), '<[b]>', 'Text bleibt Text');
  assert.equal(marked('', 'a'), '');
});

test('Kopfdaten kommen aus dem Rohrnetz, Datumsangaben sind kurz', () => {
  assert.equal(facts(inventory.plants[0], helpers).summary, 'R448A · 12,5 kW · 2 Kühlstellen');
  assert.equal(facts({ settings: {}, nodes: [{ type: 'start' }] }, helpers).summary, 'R513A · Noch keine Kühlstellen');
  const now = new Date(2026, 11, 29, 9, 0).getTime();
  assert.equal(changedText(new Date(2026, 11, 29, 8, 12).getTime(), now), 'heute 08:12');
  assert.equal(changedText(new Date(2026, 11, 28, 23, 59).getTime(), now), 'gestern');
  assert.equal(changedText(new Date(2026, 11, 3).getTime(), now), '03.12.2026');
  assert.equal(changedText(0, now), '');
});

test('500 Projekte: Aufbereiten und Suchen bleiben flüssig', () => {
  const big = { customers: [], projects: [], plants: [] };
  for (let k = 0; k < 40; k++) big.customers.push({ id: `k${k}`, name: `Kunde ${k} Kühlhaus`, number: `K-${k}`, city: 'Musterstadt', contact: '' });
  for (let p = 0; p < 500; p++) {
    big.projects.push({ id: `p${p}`, customerId: `k${p % 40}`, name: `Umbau Halle ${p}`, number: `2026-${p}`, city: 'Neudorf', status: 'In Bearbeitung', bearbeiter: people.LB });
    for (const kind of ['NK', 'TK']) big.plants.push(plant(`${kind}${p}`, `${kind}-Verbund`, `p${p}`, kind === 'NK' ? 'R448A' : 'R744', p));
  }
  let time = performance.now();
  const list = index(big, helpers), prepared = performance.now() - time;
  time = performance.now();
  for (const query of ['h', 'ha', 'halle 49', 'kuehlhaus r744', 'gibt es nicht']) view(list, { query });
  const searched = (performance.now() - time) / 5;
  assert.equal(list.length, 500);
  assert.equal(view(list, { query: 'halle 499' }).projects, 1);
  assert.equal(view(list, { query: 'kunde kuhlhaus' }).projects, 500);
  assert.ok(prepared < 1000 && searched < 50, `Aufbereiten ${prepared.toFixed(0)} ms, Suche ${searched.toFixed(1)} ms`);
});
