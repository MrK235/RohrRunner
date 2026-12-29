import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, renameSync, cpSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { folderBackend, removeFolder, temporaryFolder } from './helpers/folder-backend.mjs';

const context = { console, crypto: webcrypto, setTimeout, TextEncoder, TextDecoder, Error };
context.globalThis = context;
createContext(context);
for (const file of ['project-model', 'project-store', 'folder-store']) runInContext(readFileSync(new URL(`../src/${file}.js`, import.meta.url), 'utf8'), context);
const { RohrRunnerFolderStore: Folder, RohrRunnerModel: Model } = context;
const plain = value => JSON.parse(JSON.stringify(value));

const summarize = record => ({ terminals: record.nodes.length });
const net = (id, name, extra = {}) => ({ id, name, nodes: [{ id: 's', type: 'start', x: 1, y: 1 }], edges: [], settings: { fluid: 'R448A' }, calibration: 0.05, ...extra });
const names = path => readdirSync(path).sort();
// Ein Arbeitsplatz: eigener Speicher und eigene Verbindung zum gemeinsamen Ordner.
async function station(path, { delay = 0, name = 'Lena Brandt', kuerzel = 'LB', now } = {}) {
  const backend = folderBackend({ delay }), person = { id: `b-${kuerzel}`, name, kuerzel }, store = Folder.create(backend, { summarize, person: () => person, ...(now && { now }) });
  await store.connect(path);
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
