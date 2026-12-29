import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, cpSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { folderBackend, removeFolder, temporaryFolder } from './helpers/folder-backend.mjs';

const context = { console, crypto: webcrypto, setTimeout, clearTimeout, setInterval, clearInterval, btoa, atob, TextEncoder, TextDecoder, Error };
context.globalThis = context;
createContext(context);
for (const file of ['project-model', 'project-store', 'folder-store', 'folder-buffer']) runInContext(readFileSync(new URL(`../src/${file}.js`, import.meta.url), 'utf8'), context);
const { RohrRunnerFolderStore: Folder, RohrRunnerFolderBuffer: Buffer, RohrRunnerModel: Model } = context;
const plain = value => JSON.parse(JSON.stringify(value));

const summarize = record => ({ terminals: record.nodes.length });
const net = (id, name, extra = {}) => ({ id, name, nodes: [{ id: 's', type: 'start', x: 1, y: 1 }], edges: [], settings: { fluid: 'R448A' }, calibration: 0.05, ...extra });
const names = path => readdirSync(path).sort();
// Ein Arbeitsplatz: eigener Speicher und eigene Verbindung zum gemeinsamen Ordner.
async function station(path, { delay = 0, name = 'Lena Brandt', kuerzel = 'LB', now, wrap = backend => backend } = {}) {
  const backend = wrap(folderBackend({ delay })), person = { id: `b-${kuerzel}`, name, kuerzel }, store = Folder.create(backend, { summarize, person: () => person, ...(now && { now }) });
  await store.connect(path, { create: true });
  return { store, backend, person };
}
const within = (name, run) => test(name, async t => { const path = await temporaryFolder(); try { await run(path, t); } finally { await removeFolder(path); } });
const sample = async store => {
  const customer = await store.saveCustomer({ name: 'Musterkauf Handels KG', number: 'K-1', contact: 'Frau Beispiel' }), project = await store.saveProject({ name: 'Umbau Filiale Nord', number: '2026-014', customerId: customer.id });
  await store.save(net('nk', 'NK-Verbund', { projectId: project.id, pdfName: 'Erdgeschoss.pdf', pdfKey: 'pdf-1' }), { pdfBytes: new Uint8Array([1, 2, 3]).buffer });
  return { customer, project };
};

test('Datei- und Verzeichnisnamen sind auch unter Windows gültig', () => {
  const cases = { 'Müller & Söhne GmbH': 'Müller & Söhne GmbH', 'A/B\\C:D*?"<>|': 'A-B-C-D-', '  ..Halle 3. ': 'Halle 3', _Papierkorb: 'Papierkorb', 'con': 'con_', 'NUL.txt': 'NUL.txt_', '': 'Projekt', '...': 'Projekt' };
  for (const [name, expected] of Object.entries(cases)) assert.equal(Folder.safeName(name, 'Projekt'), expected);
  assert.equal([...Folder.safeName('ä'.repeat(200), 'x')].length, 60);
});

within('Kunde, Projekt und Anlage liegen lesbar im Ordner und erscheinen am zweiten Arbeitsplatz', async path => {
  const a = await station(path), b = await station(path, { name: 'Jonas Sommer', kuerzel: 'JS' });
  await sample(a.store);
  const project = join(path, 'Musterkauf Handels KG', '2026-014 Umbau Filiale Nord');
  assert.deepEqual(names(path), ['Musterkauf Handels KG', 'bearbeiter.json', 'rohrrunner-ordner.json']);
  assert.deepEqual(names(project), ['Grundrisse', 'NK-Verbund', 'projekt.json']);
  assert.deepEqual(names(join(project, 'NK-Verbund')), ['NK-Verbund.rohrrunner', 'anlage.json'], 'keine Sperren und temporären Dateien bleiben zurück');
  assert.deepEqual(names(join(project, 'Grundrisse')), ['Erdgeschoss.pdf']);
  const stock = await b.store.inventory();
  assert.deepEqual(plain([stock.customers[0].name, stock.projects[0].name, stock.plants[0].name, stock.plants[0].summary]), ['Musterkauf Handels KG', 'Umbau Filiale Nord', 'NK-Verbund', { terminals: 1 }]);
  assert.ok(!('nodes' in stock.plants[0]), 'die Übersicht liest keine Rohrnetze');
  const [group] = Model.tree(stock).groups;
  assert.deepEqual([group.name, group.projects[0].name, group.projects[0].plants.length], ['Musterkauf Handels KG', 'Umbau Filiale Nord', 1]);
  const record = await b.store.get('nk');
  assert.deepEqual([record.nodes.length, [...new Uint8Array(record.pdfBytes)], record.revision], [1, [1, 2, 3], 1]);
  assert.equal((await b.store.assignment(record.projectId)).customer.contact, 'Frau Beispiel');
});

within('Ein fremder Stand wird nie überschrieben, auch wenn beide im selben Moment speichern', async path => {
  const a = await station(path, { delay: 2 }), b = await station(path, { delay: 2, name: 'Jonas Sommer', kuerzel: 'JS' });
  await a.store.save(net('n', 'Netz'));
  for (let round = 1; round <= 12; round++) {
    const [first, second] = await Promise.allSettled([a, b].map(({ store }, i) => store.save(net('n', 'Netz', { calibration: round + i / 10 }), { revision: round })));
    const won = [first, second].filter(result => result.status === 'fulfilled'), lost = [first, second].filter(result => result.status === 'rejected');
    assert.deepEqual([won.length, lost.length], [1, 1], `Runde ${round}`);
    assert.equal(lost[0].reason.name, 'ConflictError', String(lost[0].reason));
    assert.equal(won[0].value, round + 1);
    assert.equal((await b.store.get('n')).calibration, round + (first.status === 'fulfilled' ? 0 : 0.1));
  }
});

within('Gleichzeitiges Eintragen verliert keinen Bearbeiter', async path => {
  const people = Array.from({ length: 12 }, (_, i) => ({ id: `b-${i}`, name: `Person ${String.fromCharCode(65 + i)}${'xyz'[i % 3]}`, kuerzel: 'PX' }));
  const stations = await Promise.all(people.map(() => station(path, { delay: 1 })));
  const entries = await Promise.all(people.map((person, i) => stations[i].store.ensurePerson(person)));
  const list = plain(await stations[0].store.people());
  assert.deepEqual(list.map(item => item.id).sort(), people.map(item => item.id).sort());
  assert.equal(new Set(list.map(item => item.kuerzel)).size, 12, 'Kürzel sind eindeutig');
  assert.deepEqual(plain(entries.map(entry => entry.kuerzel)).sort(), list.map(item => item.kuerzel).sort(), 'jeder erfährt sein Kürzel');
  assert.deepEqual(names(path), ['bearbeiter.json', 'rohrrunner-ordner.json']);
});

within('Bearbeiter: bekannter Name wird übernommen, Umbenennen und Ausblenden gelten für alle', async path => {
  const a = await station(path), b = await station(path);
  await a.store.ensurePerson({ id: 'b-1', name: 'Lena Brandt', kuerzel: 'LB' });
  await a.store.ensurePerson({ id: 'b-2', name: 'Jonas Sommer', kuerzel: 'JS' });
  assert.equal((await b.store.ensurePerson({ id: 'neuer-rechner', name: 'lena  brandt', kuerzel: 'LX' })).id, 'b-1', 'nach einem Rechnerwechsel kein zweiter Eintrag');
  await b.store.updatePerson('b-1', { name: 'Lena Brandt-Vogt', kuerzel: 'LBV' });
  await b.store.updatePerson('b-2', { aktiv: false });
  assert.deepEqual(plain(await a.store.people()), [{ id: 'b-1', name: 'Lena Brandt-Vogt', kuerzel: 'LBV', aktiv: true }, { id: 'b-2', name: 'Jonas Sommer', kuerzel: 'JS', aktiv: false }]);
  await assert.rejects(b.store.updatePerson('b-1', { kuerzel: 'JS' }), /JS gehört schon Jonas Sommer/);
  await assert.rejects(b.store.updatePerson('b-1', { name: 'Jonas Sommer' }), /schon erfasst/);
});

within('Eine beschädigte oder unlesbare Bearbeiterliste wird gemeldet, nicht ersetzt', async path => {
  const { store, backend } = await station(path), file = join(path, 'bearbeiter.json');
  await store.ensurePerson({ id: 'b-1', name: 'Lena Brandt', kuerzel: 'LB' });
  const good = readFileSync(file, 'utf8');
  writeFileSync(file, good.slice(0, 40));
  await assert.rejects(store.ensurePerson({ id: 'b-2', name: 'Neu', kuerzel: 'NE' }), /nicht verändert/);
  assert.equal(readFileSync(file, 'utf8'), good.slice(0, 40));
  writeFileSync(file, good);
  const flaky = Folder.create({ ...backend, read: async name => { if (name === 'bearbeiter.json') throw 'Netzwerkfehler'; return backend.read(name); } }, {});
  await flaky.connect(path);
  await assert.rejects(flaky.ensurePerson({ id: 'b-2', name: 'Neu', kuerzel: 'NE' }), /Netzwerkfehler/);
  assert.equal(readFileSync(file, 'utf8'), good, 'ein Netzfehler gilt nicht als leere Liste');
});

within('Derselbe neue Kunde an zwei Arbeitsplätzen ergibt einen Eintrag', async path => {
  const stations = await Promise.all([1, 2, 3].map(() => station(path, { delay: 2 })));
  const customers = await Promise.all(stations.map(({ store }) => store.saveCustomer({ name: 'Musterkauf' })));
  assert.equal(new Set(customers.map(item => item.id)).size, 1);
  const projects = await Promise.all(stations.map(({ store }) => store.saveProject({ name: 'Umbau', number: '1', customerId: customers[0].id })));
  assert.equal(new Set(projects.map(item => item.id)).size, 1);
  assert.deepEqual(names(join(path, 'Musterkauf')), ['1 Umbau', 'kunde.json']);
});

within('Umbenennen und Verschieben im Explorer trennt nichts', async path => {
  const a = await station(path), b = await station(path);
  await sample(a.store);
  await b.store.inventory();
  renameSync(join(path, 'Musterkauf Handels KG'), join(path, 'Musterkauf (neu)'));
  renameSync(join(path, 'Musterkauf (neu)', '2026-014 Umbau Filiale Nord', 'NK-Verbund'), join(path, 'Musterkauf (neu)', '2026-014 Umbau Filiale Nord', 'Normalkühlung'));
  assert.equal(await b.store.save(net('nk', 'NK-Verbund', { calibration: 2, pdfName: 'Erdgeschoss.pdf', pdfKey: 'pdf-1' }), { revision: 1 }), 2);
  assert.equal((await a.store.get('nk')).calibration, 2);
  assert.deepEqual(names(path).filter(name => !name.endsWith('.json')), ['Musterkauf (neu)'], 'das alte Verzeichnis entsteht nicht neu');
  const other = await a.store.saveCustomer({ name: 'Kühlhaus Beispiel' });
  renameSync(join(path, 'Musterkauf (neu)', '2026-014 Umbau Filiale Nord'), join(path, 'Kühlhaus Beispiel', 'Umbau'));
  assert.equal((await b.store.inventory()).projects[0].customerId, other.id, 'die Lage im Ordner bestimmt den Kunden');
});

within('Neue Namen aus der App ändern auch die Verzeichnisse, Kundenwechsel verschiebt das Projekt', async path => {
  const { store } = await station(path), { customer, project } = await sample(store);
  const renamed = await store.saveCustomer({ ...customer, name: 'Musterkauf GmbH' }, { revision: customer.revision });
  await assert.rejects(store.saveCustomer({ ...customer, name: 'X' }, { revision: customer.revision }), error => error.name === 'ConflictError');
  const other = await store.saveCustomer({ name: 'Kühlhaus Beispiel' });
  await store.saveProject({ ...project, name: 'Umbau Süd', customerId: other.id }, { revision: project.revision });
  await store.rename('nk', 'Verbund 1');
  assert.deepEqual([names(join(path, 'Musterkauf GmbH')), names(join(path, 'Kühlhaus Beispiel')), names(join(path, 'Kühlhaus Beispiel', '2026-014 Umbau Süd'))], [['kunde.json'], ['2026-014 Umbau Süd', 'kunde.json'], ['Grundrisse', 'Verbund 1', 'projekt.json']]);
  const record = await store.get('nk');
  assert.deepEqual([record.name, record.projectId, record.pdfBytes.byteLength, renamed.revision], ['Verbund 1', project.id, 3, 2]);
});

within('Zuordnen verschiebt ein loses Rohrnetz samt Plan, zwei Anlagen teilen sich einen Grundriss', async path => {
  const { store } = await station(path), { project } = await sample(store);
  await store.save(net('alt', 'Altes Netz', { pdfName: 'Alt.pdf', pdfKey: 'pdf-9' }), { pdfBytes: new Uint8Array([9]).buffer });
  assert.deepEqual(names(join(path, '_Ohne Kunde')), ['Altes Netz', 'Grundrisse']);
  assert.equal((await store.inventory()).plants.find(plant => plant.id === 'alt').projectId, null);
  assert.equal(await store.assign('alt', project.id, { name: 'TK', changedBy: { id: 'b', name: 'X', kuerzel: 'X' } }), 2);
  const record = await store.get('alt');
  assert.deepEqual([record.name, record.projectId, [...new Uint8Array(record.pdfBytes)], record.changedBy.name], ['TK', project.id, [9], 'X']);
  assert.equal(await store.hasPdf('pdf-1'), true);
  await store.save(net('dritte', 'Dritte', { projectId: project.id, pdfName: 'Erdgeschoss.pdf', pdfKey: 'pdf-1' }));
  await store.save(net('vierte', 'NK-Verbund', { projectId: project.id, pdfName: 'Erdgeschoss.pdf', pdfKey: 'pdf-neu' }), { pdfBytes: new Uint8Array([7, 7]).buffer });
  const dir = join(path, 'Musterkauf Handels KG', '2026-014 Umbau Filiale Nord');
  assert.deepEqual(names(join(dir, 'Grundrisse')), ['Alt.pdf', 'Erdgeschoss (2).pdf', 'Erdgeschoss.pdf'], 'gleicher Name, anderer Plan: nichts wird überschrieben');
  assert.deepEqual(names(dir), ['Dritte', 'Grundrisse', 'NK-Verbund', 'NK-Verbund (2)', 'TK', 'projekt.json']);
  assert.deepEqual([(await store.get('dritte')).pdfBytes.byteLength, (await store.get('vierte')).pdfBytes.byteLength], [3, 2]);
});

// Inhalt des eingebetteten Grundrisses einer Datei im Ordner; null, wenn keiner darin steckt.
const embedded = (...parts) => { const { pdfBase64 } = JSON.parse(readFileSync(join(...parts), 'utf8')); return pdfBase64 ? [...globalThis.Buffer.from(pdfBase64, 'base64')] : null; };

within('Der Grundriss steckt in jeder Projektdatei und liegt zusätzlich als PDF daneben', async path => {
  const { store } = await station(path), { project } = await sample(store), other = await station(path, { name: 'Jonas Sommer', kuerzel: 'JS' });
  const root = join(path, 'Musterkauf Handels KG', '2026-014 Umbau Filiale Nord'), dir = join(root, 'NK-Verbund'), pdf = join(root, 'Grundrisse', 'Erdgeschoss.pdf');
  assert.deepEqual([embedded(dir, 'NK-Verbund.rohrrunner'), [...readFileSync(pdf)]], [[1, 2, 3], [1, 2, 3]]);
  assert.ok(statSync(join(dir, 'anlage.json')).size < 2000, 'die Kopfdaten bleiben klein');
  // Die Anwendung erhält den Plan wie bisher als Datei, nicht als Text im Rohrnetz.
  const record = await other.store.get('nk');
  assert.deepEqual(['pdfBase64' in record, 'pdfEingebettet' in record, [...new Uint8Array(record.pdfBytes)]], [false, false, [1, 2, 3]]);
  // Speichern ohne erneute Übergabe, Umbenennen, Zuordnen und beide Arten von Sicherungsständen behalten ihn.
  const change = calibration => net('nk', 'NK-Verbund', { projectId: project.id, pdfName: 'Erdgeschoss.pdf', pdfKey: 'pdf-1', calibration });
  await other.store.save(change(7), { revision: 1 });
  await store.snapshot('nk'); await store.rename('nk', 'NK');
  assert.deepEqual(embedded(root, 'NK', 'NK-Verbund.rohrrunner'), [1, 2, 3]);
  for (const name of names(join(root, 'NK', 'Staende'))) assert.deepEqual(embedded(root, 'NK', 'Staende', name), [1, 2, 3], name);
  // Fehlt die PDF, öffnet die Anlage trotzdem; der nächste Speichervorgang legt sie wieder ab.
  unlinkSync(pdf);
  const third = await station(path);
  assert.equal(await third.store.hasPdf('pdf-1'), false);
  const alone = await third.store.get('nk');
  assert.equal(alone.pdfBytes.byteLength, 3);
  await third.store.save(change(8), { revision: alone.revision, pdfBytes: alone.pdfBytes });
  assert.deepEqual([[...readFileSync(pdf)], embedded(root, 'NK', 'NK-Verbund.rohrrunner')], [[1, 2, 3], [1, 2, 3]]);
  // Ein anderer Plan ersetzt auch den eingebetteten.
  await third.store.save({ ...change(9), pdfName: 'OG.pdf', pdfKey: 'pdf-2' }, { revision: alone.revision + 1, pdfBytes: new Uint8Array([8, 8]).buffer });
  assert.deepEqual(embedded(root, 'NK', 'NK-Verbund.rohrrunner'), [8, 8]);
  await third.store.save({ ...change(9), pdfName: '', pdfKey: null }, { revision: alone.revision + 2 });
  assert.equal(embedded(root, 'NK', 'NK-Verbund.rohrrunner'), null, 'ohne Plan auch nichts eingebettet');
});

within('Dateien älterer Versionen: Der Grundriss wird beim nächsten Speichern eingebettet, ein fremder nie gezeigt', async path => {
  let time = Date.now();
  const first = await station(path, { now: () => time }), { project } = await sample(first.store);
  const root = join(path, 'Musterkauf Handels KG', '2026-014 Umbau Filiale Nord'), dir = join(root, 'NK-Verbund'), file = join(dir, 'NK-Verbund.rohrrunner');
  const rewrite = (name, change) => { const value = JSON.parse(readFileSync(name, 'utf8')); change(value); writeFileSync(name, JSON.stringify(value)); };
  const outdated = () => { rewrite(file, value => { delete value.pdfBase64; delete value.pdfEingebettet; }); rewrite(join(dir, 'anlage.json'), value => { delete value.pdfEingebettet; }); };
  const change = calibration => net('nk', 'NK-Verbund', { projectId: project.id, pdfName: 'Erdgeschoss.pdf', pdfKey: 'pdf-1', calibration });
  outdated();
  const { store } = await station(path, { now: () => time });
  assert.equal((await store.get('nk')).pdfBytes.byteLength, 3, 'gelesen wird dann die abgelegte PDF');
  assert.equal(embedded(file), null, 'Öffnen ändert nichts');
  await store.snapshot('nk');
  time += 16 * 60 * 1000;
  await store.save(change(2), { revision: 1 });
  assert.deepEqual(embedded(file), [1, 2, 3]);
  const stands = names(join(dir, 'Staende'));
  assert.deepEqual([stands.length, ...stands.map(name => embedded(dir, 'Staende', name).length)], [2, 3, 3], 'auch der Stand vor der Änderung');
  // Eine ältere Version hat den Plan gewechselt und den alten Text stehen lassen.
  await store.save({ ...change(3), pdfName: 'OG.pdf', pdfKey: 'pdf-2' }, { revision: 2, pdfBytes: new Uint8Array([8, 8]).buffer });
  rewrite(file, value => { value.pdfBase64 = 'AQID'; value.pdfEingebettet = 'pdf-1'; });
  assert.deepEqual([...new Uint8Array((await (await station(path)).store.get('nk')).pdfBytes)], [8, 8]);
  // Ist der Plan nirgends lesbar, geht das Speichern vor.
  outdated();
  const blind = await station(path, { wrap: backend => ({ ...backend, read: async name => { if (name.endsWith('.pdf')) throw 'nicht verfügbar'; return backend.read(name); } }) });
  assert.equal(await blind.store.save({ ...change(4), pdfName: 'OG.pdf', pdfKey: 'pdf-2' }, { revision: 3 }), 4);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).calibration, 4);
  // Von Hand abgelegte Projektdatei ohne Planschlüssel
  mkdirSync(join(root, 'Abgelegt')); writeFileSync(join(root, 'Abgelegt', 'Abgelegt.rohrrunner'), JSON.stringify({ ...net('hand', 'Abgelegt'), pdfBase64: 'BQU=' }));
  const last = await station(path); await last.store.rename('hand', 'Umbenannt');
  assert.deepEqual([...new Uint8Array((await last.store.get('hand')).pdfBytes)], [5, 5]);
});

within('Eine kurze Sperre bleibt frisch, solange der Speichervorgang dauert', async path => {
  const slow = await station(path, { wrap: backend => ({ ...backend, write: async (name, data) => { if (name.endsWith('.rohrrunner')) await new Promise(done => setTimeout(done, 700)); return backend.write(name, data); } }) });
  await slow.store.save(net('n', 'Netz'));
  const lock = join(path, '_Ohne Kunde', 'Netz', 'anlage.sperre.json'), regular = context.setInterval;
  context.setInterval = (run, ms) => regular(run, ms / 100);
  try {
    const saving = slow.store.save(net('n', 'Netz', { calibration: 2 }), { revision: 1 });
    while (!existsSync(lock)) await new Promise(done => setTimeout(done, 5));
    const before = readFileSync(lock, 'utf8');
    utimesSync(lock, new Date(Date.now() - 120000), new Date(Date.now() - 120000));
    await new Promise(done => setTimeout(done, 300));
    assert.ok(Date.now() - statSync(lock).mtimeMs < 5000, 'erneuert');
    assert.equal(readFileSync(lock, 'utf8'), before);
    assert.equal(await saving, 2);
    await new Promise(done => setTimeout(done, 200));
    assert.deepEqual(names(join(path, '_Ohne Kunde', 'Netz')), ['Netz.rohrrunner', 'anlage.json'], 'nach dem Speichern ist sie weg');
  } finally { context.setInterval = regular; }
});

within('Sicherungsstände: von Hand, automatisch alle 15 Minuten, höchstens fünf, wieder zu öffnen', async path => {
  let time = new Date(2026, 11, 29, 8, 0, 0).getTime();
  const { store } = await station(path, { now: () => time });
  let revision = await store.save(net('n', 'Netz'));
  await store.snapshot('n');
  for (let i = 1; i <= 8; i++) { time += 16 * 60 * 1000; revision = await store.save(net('n', 'Netz', { calibration: i }), { revision }); }
  time += 60 * 1000; revision = await store.save(net('n', 'Netz', { calibration: 99 }), { revision });
  const stands = (await store.list()).filter(item => item.snapshotOf === 'n');
  assert.deepEqual([stands.length, stands.filter(item => item.automaticSnapshotAt).length], [6, 5]);
  const manual = stands.find(item => !item.automaticSnapshotAt), latest = stands.filter(item => item.automaticSnapshotAt).at(-1);
  assert.match(manual.name, /^Netz · Stand 29\.12\.26, 08:00/);
  assert.equal((await store.get(manual.id)).calibration, 0.05);
  assert.equal((await store.get(latest.id)).calibration, 7, 'gesichert wird der Stand vor der Änderung');
  await store.rename(manual.id, 'Vor dem Umbau');
  assert.ok((await store.list()).some(item => item.name === 'Vor dem Umbau'));
  await store.remove('n');
  assert.equal((await store.list()).length, 0);
  const [kept] = names(join(path, '_Papierkorb'));
  assert.match(kept, /^2026-12-29 Netz$/);
  assert.equal(names(join(path, '_Papierkorb', kept, 'Staende')).length, 6, 'im Papierkorb bleibt alles erhalten');
});

within('Verwaiste Sperren werden nach der Serverzeit gebrochen, lebende nicht', async path => {
  const { store } = await station(path), lock = join(path, 'bearbeiter.sperre.json');
  writeFileSync(lock, '{"kennung":"tot"}'); utimesSync(lock, new Date(Date.now() - 120000), new Date(Date.now() - 120000));
  await store.ensurePerson({ id: 'b-1', name: 'Lena Brandt', kuerzel: 'LB' });
  assert.equal(existsSync(lock), false);
  writeFileSync(lock, '{"kennung":"lebt"}');
  const waiting = store.ensurePerson({ id: 'b-2', name: 'Jonas Sommer', kuerzel: 'JS' });
  await new Promise(done => setTimeout(done, 400));
  assert.equal(readFileSync(lock, 'utf8'), '{"kennung":"lebt"}', 'wartet, solange die Sperre frisch ist');
  unlinkSync(lock); await waiting;
  assert.equal((await store.people()).length, 2);
});

within('Fehlende Kopfdaten entstehen neu, Beschädigtes und Kopien werden gemeldet statt verschluckt', async path => {
  const { store } = await station(path); await sample(store);
  const dir = join(path, 'Musterkauf Handels KG', '2026-014 Umbau Filiale Nord');
  unlinkSync(join(dir, 'NK-Verbund', 'anlage.json'));
  const repaired = await store.inventory();
  assert.deepEqual([repaired.plants[0].name, repaired.problems.length], ['NK-Verbund', 0]);
  assert.ok(existsSync(join(dir, 'NK-Verbund', 'anlage.json')));
  cpSync(join(dir, 'NK-Verbund'), join(dir, 'Kopie'), { recursive: true });
  writeFileSync(join(dir, 'projekt.json'), '{"id":');
  const broken = await store.inventory();
  assert.equal(broken.plants.length, 1, 'das Rohrnetz bleibt sichtbar, auch wenn sein Projekt unlesbar ist');
  assert.deepEqual(plain(broken.problems).map(item => item.split('/').slice(-2).join('/')).sort(), ['2026-014 Umbau Filiale Nord/projekt.json', 'NK-Verbund/anlage.json'].sort());
});

within('Abbruch zwischen Rohrnetz und Kopfdaten: Das Rohrnetz gilt, nichts geht verloren', async path => {
  const { store, backend } = await station(path);
  await store.save(net('n', 'Netz'));
  const failing = Folder.create({ ...backend, write: async (name, data) => { if (name.endsWith('anlage.json')) throw 'Verbindung verloren'; return backend.write(name, data); } }, { summarize });
  await failing.connect(path);
  await assert.rejects(failing.save(net('n', 'Netz', { calibration: 5 }), { revision: 1 }), /Verbindung verloren/);
  const record = await store.get('n');
  assert.deepEqual([record.calibration, record.revision], [5, 2]);
  assert.equal(await store.save(net('n', 'Netz', { calibration: 6 }), { revision: record.revision }), 3);
});

within('Lokaler Bestand wird kopiert, vorhandene Kunden werden wiederverwendet, ein zweiter Lauf ändert nichts', async path => {
  const { store } = await station(path);
  await store.ensurePerson({ id: 'b-team', name: 'Lena Brandt', kuerzel: 'LB' });
  const existing = await store.saveCustomer({ name: 'Musterkauf GmbH' });
  const lena = { id: 'b-lokal', name: 'Lena Brandt', kuerzel: 'LB' }, records = {
    a: net('a', 'NK', { projectId: 'p', bearbeiter: lena, changedBy: lena, pdfName: 'EG.pdf', pdfKey: 'pdf-a', pdfBytes: new Uint8Array([4]).buffer, revision: 9 }),
    stand: net('stand', 'NK · Stand', { projectId: 'p', snapshotOf: 'a', updatedAt: 1e12, calibration: 3 }), lose: net('lose', 'Entwurf')
  };
  const local = { inventory: async () => ({ customers: [{ id: 'k', name: 'Musterkauf' }], projects: [{ id: 'p', customerId: 'k', name: 'Umbau', status: 'Zur Prüfung', bearbeiter: lena }], plants: Object.values(records).map(({ pdfBytes, ...record }) => record) }), get: async id => ({ pdfBytes: null, ...records[id] }) };
  assert.deepEqual(plain(await store.importFrom(local)), { copied: 2, skipped: 0 });
  const stock = await store.inventory();
  assert.deepEqual([stock.customers.length, stock.projects[0].customerId, stock.projects[0].status, stock.projects[0].bearbeiter.id], [1, existing.id, 'Zur Prüfung', 'b-team']);
  assert.deepEqual(plain(stock.plants.map(plant => plant.name)).sort(), ['Entwurf', 'NK', `NK · Stand ${new Date(1e12).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`]);
  assert.equal((await store.get('a')).pdfBytes.byteLength, 1);
  assert.equal((await store.get(stock.plants.find(plant => plant.snapshotOf).id)).calibration, 3);
  assert.deepEqual(plain(await store.importFrom(local)), { copied: 0, skipped: 2 });
  assert.equal((await store.inventory()).plants.length, 3);
});

within('Ein Ordner aus einer neueren Version wird nicht angefasst', async path => {
  writeFileSync(join(path, 'rohrrunner-ordner.json'), '{"version":2}');
  await assert.rejects(Folder.create(folderBackend(), {}).connect(path), /neueren RohrRunner-Version/);
  await assert.rejects(Folder.create(folderBackend(), {}).connect(join(path, 'fehlt')), /nicht gefunden/);
});

// Bearbeitungssperren
const jonas = { name: 'Jonas Sommer', kuerzel: 'JS' }, age = (file, seconds) => utimesSync(file, new Date(Date.now() - seconds * 1000), new Date(Date.now() - seconds * 1000));
const locked = (promise, pattern = /Lena Brandt bearbeitet diese Anlage gerade/) => assert.rejects(promise, error => error.name === 'LockedError' && pattern.test(error.message));

within('Bearbeitungssperre: Einer bearbeitet, alle anderen sehen ihn und ändern nichts', async path => {
  const a = await station(path), b = await station(path, jonas); const { project } = await sample(a.store);
  const lock = join(path, 'Musterkauf Handels KG', '2026-014 Umbau Filiale Nord', 'NK-Verbund', 'sperre.json');
  assert.equal(await a.store.lock('nk'), null);
  const holder = plain(await b.store.lock('nk'));
  assert.deepEqual([holder.name, holder.kuerzel, holder.own, holder.me, holder.stale], ['Lena Brandt', 'LB', false, false, false]);
  assert.ok(Math.abs(holder.since - Date.now()) < 5000);
  assert.deepEqual(plain(await b.store.lock('nk', { take: true })).name, 'Lena Brandt', 'eine lebende Sperre lässt sich nicht übernehmen');
  await locked(b.store.save(net('nk', 'NK-Verbund', { calibration: 9 }), { revision: 1 }));
  await locked(b.store.save(net('nk', 'NK-Verbund', { calibration: 9 })));
  await locked(b.store.rename('nk', 'Anders')); await locked(b.store.assign('nk', project.id, { name: 'Anders' })); await locked(b.store.remove('nk'));
  await b.store.snapshot('nk');
  const stock = await b.store.inventory();
  assert.deepEqual([stock.plants[0].lock.name, stock.plants[0].lock.own, stock.problems.length], ['Lena Brandt', false, 0]);
  assert.equal((await a.store.inventory()).plants[0].lock.own, true);
  assert.equal((await b.store.get('nk')).calibration, 0.05, 'lesen geht immer');
  assert.equal(await a.store.save(net('nk', 'NK-Verbund', { calibration: 2 }), { revision: 1 }), 2);
  assert.deepEqual([(await b.store.status('nk')).revision, (await b.store.status('nk')).holder.name], [2, 'Lena Brandt']);
  await a.store.rename('nk', 'NK 1');
  assert.equal(existsSync(lock), false); assert.equal((await b.store.status('nk')).holder.name, 'Lena Brandt', 'die Sperre zieht beim Umbenennen mit um');
  await b.store.unlock('nk'); assert.equal((await b.store.status('nk')).holder.name, 'Lena Brandt', 'eine fremde Sperre bleibt');
  await a.store.unlock('nk');
  assert.equal((await b.store.status('nk')).holder, null);
  assert.equal(await b.store.lock('nk'), null);
  await b.store.remove('nk');
  assert.equal(await a.store.status('nk'), null);
  assert.ok(!names(join(path, '_Papierkorb', names(join(path, '_Papierkorb'))[0])).includes('sperre.json'));
});

within('Beim gleichzeitigen Öffnen erhält genau einer die Anlage', async path => {
  const stations = await Promise.all(Array.from({ length: 6 }, (_, i) => station(path, { delay: 2, name: `Person ${i}`, kuerzel: `P${i}` })));
  await stations[0].store.save(net('n', 'Netz'));
  for (let round = 0; round < 6; round++) {
    const results = await Promise.all(stations.map(({ store }) => store.lock('n'))), winner = results.indexOf(null);
    assert.equal(results.filter(result => result === null).length, 1, `Runde ${round}`);
    for (const [i, result] of results.entries()) if (i !== winner) assert.equal(result.name, `Person ${winner}`);
    await stations[winner].store.unlock('n');
  }
});

within('Ohne Lebenszeichen darf ein anderer übernehmen, der frühere Inhaber merkt es', async path => {
  const a = await station(path), b = await station(path, jonas), lock = join(path, '_Ohne Kunde', 'Netz', 'sperre.json');
  await a.store.save(net('n', 'Netz'), { hold: true });
  assert.ok(existsSync(lock), 'ein neues Rohrnetz ist von Anfang an gesperrt');
  const since = JSON.parse(readFileSync(lock, 'utf8')).seit;
  age(lock, 280); assert.equal((await b.store.lock('n', { take: true })).stale, false, 'vor Ablauf von fünf Minuten nicht');
  assert.equal(await a.store.lock('n'), null);
  assert.ok(Date.now() - statSync(lock).mtimeMs < 5000, 'das Lebenszeichen erneuert die Sperre');
  assert.equal(JSON.parse(readFileSync(lock, 'utf8')).seit, since, 'der Beginn bleibt stehen');
  age(lock, 320);
  assert.equal((await b.store.lock('n')).stale, true, 'übernommen wird nur auf Wunsch');
  assert.equal((await b.store.inventory()).plants[0].lock.stale, true);
  assert.equal(await b.store.lock('n', { take: true }), null);
  assert.equal((await a.store.lock('n')).name, 'Jonas Sommer');
  await locked(a.store.save(net('n', 'Netz', { calibration: 7 }), { revision: 1, hold: true }), /Jonas Sommer bearbeitet/);
  await a.store.unlock('n');
  assert.equal((await b.store.status('n')).holder.own, true);
});

within('Dieselbe Person kann an anderer Stelle sofort weiterarbeiten; unlesbare Sperren laufen ab', async path => {
  const a = await station(path), again = await station(path), lock = join(path, '_Ohne Kunde', 'Netz', 'sperre.json');
  await a.store.save(net('n', 'Netz'), { hold: true });
  assert.deepEqual([(await again.store.lock('n')).me, (await again.store.lock('n')).own], [true, false]);
  await locked(again.store.save(net('n', 'Netz', { calibration: 3 }), { revision: 1 }), /an anderer Stelle geöffnet/);
  assert.equal(await again.store.lock('n', { take: true }), null);
  assert.equal((await a.store.lock('n')).me, true);
  writeFileSync(lock, '{"kenn');
  assert.deepEqual([(await a.store.lock('n', { take: true })).name, (await a.store.inventory()).problems.length], ['', 0]);
  age(lock, 400); assert.equal(await a.store.lock('n', { take: true }), null);
});

// Ausfall des Netzlaufwerks
const offline = 'Verbindung verloren';
// Lässt ab dem n-ten Zugriff alles scheitern. done: Der erste davon wird noch ausgeführt, nur die Antwort fehlt.
const breaker = () => {
  const control = { left: Infinity, done: false };
  return { control, wrap: backend => Object.fromEntries(Object.entries(backend).map(([name, run]) => [name, typeof run !== 'function' ? run : async (...args) => {
    if (control.left > 0) { control.left--; return run(...args); }
    if (control.done) { control.done = false; await run(...args); }
    throw offline;
  }])) };
};
// Ein Abbruch kann eine kurze Sperre hinterlassen; ihre Wartezeit wird hier übersprungen.
const expireLocks = path => { for (const file of readdirSync(path, { recursive: true })) if (String(file).endsWith('.sperre.json')) age(join(path, String(file)), 60); };

for (const done of [false, true]) within(`Abbruch an jeder Stelle${done ? ', auch wenn nur die Antwort fehlt' : ''}: Der nächste Versuch schließt ab, ohne Konflikt und ohne zweite Anlage`, async path => {
  const { control, wrap } = breaker(), a = await station(path, { wrap }), b = await station(path, jonas), customer = await b.store.saveCustomer({ name: 'Musterkauf' }), project = await b.store.saveProject({ name: 'Umbau', customerId: customer.id });
  const dir = join(path, 'Musterkauf', 'Umbau'); let failed = 0, step = 0, broken = true;
  // Speichert mit einem Abbruch nach step Zugriffen und wiederholt es wie die App mit derselben Kennung.
  const attempt = async (record, options) => {
    Object.assign(control, { left: step, done });
    const saved = await a.store.save(record, { ...options, hold: true }).then(() => true, error => { assert.equal(error.message, offline); return false; });
    if (!control.left) broken = true;
    Object.assign(control, { left: Infinity, done: false }); expireLocks(path);
    if (!saved) { failed++; await a.store.save(record, { ...options, hold: true }); }
    expireLocks(path);
  };
  for (; broken; step++) {
    broken = false;
    const id = `n${step}`, first = net(id, `Netz ${step}`, { projectId: project.id, pdfName: `Plan ${step}.pdf`, pdfKey: `pdf-${step}` });
    await attempt(first, { pdfBytes: new Uint8Array([step]).buffer, attempt: `neu-${step}` });
    const { revision } = await b.store.get(id);
    await attempt({ ...first, calibration: 100 + step }, { revision, attempt: `weiter-${step}` });
    const record = await b.store.get(id);
    assert.deepEqual([record.calibration, [...new Uint8Array(record.pdfBytes)]], [100 + step, [step]], `Abbruch nach ${step} Zugriffen`);
  }
  assert.ok(failed > 15, `${failed} Abbrüche geprüft`);
  const stock = await b.store.inventory();
  assert.deepEqual([stock.plants.length, stock.problems.length], [step, 0]);
  // Fehlt nur die Antwort auf das Anlegen eines Namens, bleibt höchstens dieser leere Eintrag zurück.
  const empty = readdirSync(dir).filter(name => !name.includes('.') && !names(join(dir, name)).length), blank = names(join(dir, 'Grundrisse')).filter(name => !statSync(join(dir, 'Grundrisse', name)).size);
  assert.deepEqual([empty.length, blank.length], done ? [1, 1] : [0, 0]);
  assert.deepEqual([names(dir).length - 2 - empty.length, names(join(dir, 'Grundrisse')).length - blank.length], [step, step], 'jede Anlage und jeder Grundriss liegt genau einmal im Ordner');
});

within('Ein fremder Stand nach dem Abbruch bleibt ein Konflikt, eine gelöschte Anlage entsteht nicht neu', async path => {
  const { control, wrap } = breaker(), a = await station(path, { wrap }), b = await station(path, jonas);
  await a.store.save(net('n', 'Netz'));
  assert.equal(await a.store.save(net('n', 'Netz', { calibration: 1 }), { revision: 1, attempt: 'v' }), 2);
  assert.equal(await a.store.save(net('n', 'Netz', { calibration: 2 }), { revision: 1, attempt: 'v' }), 3, 'der eigene, nicht bestätigte Stand ist kein Konflikt');
  assert.equal(await b.store.save(net('n', 'Netz', { calibration: 3 }), { revision: 3, attempt: 'w' }), 4);
  await assert.rejects(a.store.save(net('n', 'Netz', { calibration: 4 }), { revision: 1, attempt: 'v' }), error => error.name === 'ConflictError' && !error.removed);
  assert.equal((await a.store.get('n')).vorgang, undefined, 'die Kennung gehört nicht zum Rohrnetz');
  await b.store.remove('n');
  await assert.rejects(a.store.save(net('n', 'Netz'), { revision: 4 }), error => error.name === 'ConflictError' && error.removed);
  control.left = 0; await assert.rejects(a.store.save(net('n', 'Netz'), { revision: 4 }), new RegExp(offline));
});

within('Ein leerer Ordner an derselben Stelle gilt als nicht erreichbar, nicht als leerer Bestand', async path => {
  const { store } = await station(path); await sample(store); await store.inventory();
  renameSync(path, `${path}-weg`); mkdirSync(path);
  try {
    await assert.rejects(store.inventory(), /nicht erreichbar/);
    await assert.rejects(store.save(net('nk', 'NK-Verbund', { calibration: 2 }), { revision: 1 }), error => error.name !== 'ConflictError' && /nicht erreichbar/.test(error.message));
    await assert.rejects(store.save(net('neu', 'Neu')), /nicht erreichbar/);
    await assert.rejects(Folder.create(folderBackend(), {}).connect(path), /nicht erreichbar/);
    assert.deepEqual(names(path), [], 'es entsteht kein zweiter Bestand');
  } finally { await removeFolder(path); renameSync(`${path}-weg`, path); }
  assert.equal(await store.save(net('nk', 'NK-Verbund', { calibration: 2 }), { revision: 1 }), 2);
});

within('Ein Netzlaufwerk, das nicht antwortet, hält nichts auf', async path => {
  const backend = folderBackend(); let hangs = false;
  const store = Folder.create({ ...backend, read: (...args) => hangs ? new Promise(() => {}) : backend.read(...args) }, { summarize, limit: () => hangs ? 60 : 20000 });
  await store.connect(path, { create: true }); await store.save(net('n', 'Netz'));
  hangs = true; await assert.rejects(store.save(net('n', 'Netz', { calibration: 2 }), { revision: 1 }), /antwortet nicht/);
  hangs = false; assert.equal(await store.save(net('n', 'Netz', { calibration: 2 }), { revision: 1 }), 2);
});

// Zwischenspeicher mit einer einfachen Ablage anstelle von IndexedDB
function memoryBuffer() {
  const table = keyOf => { const data = new Map(), text = key => JSON.stringify(key); return { get: async key => data.get(text(key))?.[1], all: async () => [...data.values()].map(item => item[1]), keys: async () => [...data.values()].map(item => item[0]), has: async key => data.has(text(key)), put: async (value, key = keyOf(value)) => { data.set(text(key), [key, value]); }, delete: async key => { data.delete(text(key)); } }; };
  const entries = table(value => [value.folder, value.id]), plans = table();
  return { buffer: Buffer.create({ run: (mode, action) => action(entries, plans) }), plans };
}

within('Zwischenspeicher: Änderungen überstehen Ausfall und Neustart und werden danach übertragen', async path => {
  const { control, wrap } = breaker(), a = await station(path, { wrap }), { buffer, plans } = memoryBuffer();
  await a.store.save(net('n', 'Netz'));
  const change = { folder: path, record: net('n', 'Netz', { calibration: 5 }), revision: 1, attempt: 'v', changedBy: a.person };
  await buffer.put(change); await buffer.put({ folder: path, record: net('neu', 'Neu', { pdfName: 'EG.pdf', pdfKey: 'pdf-1' }), attempt: 'x' }, new Uint8Array([8]).buffer);
  control.left = 0; await assert.rejects(buffer.transfer(a.store, path, 'n'), new RegExp(offline));
  assert.equal((await buffer.list(path)).length, 2, 'ohne Verbindung bleibt alles gesichert');
  // Die Antwort auf den letzten Schreibvorgang geht verloren, danach startet RohrRunner neu.
  control.left = Infinity; await a.store.save(change.record, { revision: 1, attempt: 'v', changedBy: a.person });
  const next = await station(path);
  assert.deepEqual([await buffer.transfer(next.store, path, 'n'), await buffer.transfer(next.store, path, 'neu')], [null, null]);
  assert.deepEqual([(await next.store.get('n')).calibration, (await next.store.get('n')).changedBy.name, [...new Uint8Array((await next.store.get('neu')).pdfBytes)]], [5, 'Lena Brandt', [8]]);
  assert.deepEqual([(await buffer.list(path)).length, (await plans.keys()).length], [0, 0], 'danach ist der Zwischenspeicher leer');
});

within('Zwischenspeicher: Konflikte und Sperren bleiben zur Entscheidung liegen, Neueres wird nicht entfernt', async path => {
  const a = await station(path), b = await station(path, jonas), { buffer } = memoryBuffer();
  await a.store.save(net('n', 'Netz')); await b.store.save(net('n', 'Netz', { calibration: 2 }), { revision: 1 });
  const old = await buffer.put({ folder: path, record: net('n', 'Netz', { calibration: 5 }), revision: 1, attempt: 'v' });
  assert.equal((await buffer.transfer(a.store, path, 'n')).name, 'ConflictError');
  await b.store.lock('n'); assert.equal((await buffer.transfer(a.store, path, 'n')).holder.name, 'Jonas Sommer');
  await buffer.put({ folder: path, record: net('n', 'Netz', { calibration: 6 }), revision: 1, attempt: 'v' });
  assert.equal(await buffer.remove(path, 'n', old), false);
  assert.equal((await buffer.get(path, 'n')).record.calibration, 6);
  assert.deepEqual([(await buffer.list('/anderer Ordner')).length, (await b.store.get('n')).calibration], [0, 2]);
});
