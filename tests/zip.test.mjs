import test from 'node:test';
import assert from 'node:assert/strict';
import { compactSource } from './helpers/source.mjs';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { deflateRawSync } from 'node:zlib';

const context = { window: {}, TextEncoder, TextDecoder, Uint8Array, Uint32Array, DataView, Error, TypeError, Blob, DecompressionStream };
runInNewContext(readFileSync(new URL('../src/zip.js', import.meta.url), 'utf8'), context);
const { create, isArchive, extract } = context.window.RohrRunnerZip;

function unzipStored(archive) {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  let end = archive.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  assert.ok(end >= 0, 'ZIP-Endverzeichnis vorhanden');
  const count = view.getUint16(end + 10, true), directoryOffset = view.getUint32(end + 16, true), files = new Map();
  let cursor = directoryOffset;
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(cursor, true), 0x02014b50);
    const crc = view.getUint32(cursor + 16, true), size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true), name = decoder.decode(archive.subarray(cursor + 46, cursor + 46 + nameLength));
    assert.equal(view.getUint32(localOffset, true), 0x04034b50);
    const localNameLength = view.getUint16(localOffset + 26, true), localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    assert.equal(view.getUint32(localOffset + 14, true), crc);
    files.set(name, archive.slice(dataStart, dataStart + size));
    cursor += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

test('ZIP-Archiv enthält UTF-8-Dateinamen und exakte Text- und Binärdaten', () => {
  const binary = Uint8Array.from([0, 1, 2, 127, 255]);
  const archive = create([{ name: 'Projekt.rohrrunner', data: '{"version":1}' }, { name: 'Grundriss ä.pdf', data: binary }]);
  const files = unzipStored(archive);
  assert.equal(new TextDecoder().decode(files.get('Projekt.rohrrunner')), '{"version":1}');
  assert.deepEqual([...files.get('Grundriss ä.pdf')], [...binary]);
  const crcFixture = create([{ name: 'crc.txt', data: '123456789' }]), crcView = new DataView(crcFixture.buffer);
  let end = crcFixture.length - 22;
  while (crcView.getUint32(end, true) !== 0x06054b50) end--;
  assert.equal(crcView.getUint32(crcView.getUint32(end + 16, true) + 16, true), 0xcbf43926);
});

test('ZIP-Einträge tragen das Erstellungsdatum statt 1980', () => {
  const archive = create([{ name: 'a.txt', data: 'x' }], new Date(2026, 10, 24, 21, 45, 30));
  const view = new DataView(archive.buffer);
  const expectedTime = (21 << 11) | (45 << 5) | 15, expectedDate = ((2026 - 1980) << 9) | (11 << 5) | 24;
  assert.equal(view.getUint16(10, true), expectedTime);
  assert.equal(view.getUint16(12, true), expectedDate);
  let end = archive.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) end--;
  const central = view.getUint32(end + 16, true);
  assert.equal(view.getUint16(central + 12, true), expectedTime);
  assert.equal(view.getUint16(central + 14, true), expectedDate);
});

test('ZIP-Archiv unterstützt eine leere Dateiliste und begrenzt unzulässige Einträge', () => {
  assert.equal(unzipStored(create([])).size, 0);
  assert.throws(() => create([{ name: '', data: '' }]), /Dateiname darf nicht leer sein/);
});

test('Projektpaket enthält die vollständige Projektdatei und beide PDF', async () => {
  const app = compactSource('src/app.js');
  const exportFunction = app.match(/  async function projectPackage\(\)\{[^\n]*\}/)?.[0];
  assert.ok(exportFunction, 'ZIP-Exportfunktion vorhanden');
  for (const withPdf of [false, true]) {
    const savedProject = { version: 1, name: 'Testnetz', nodes: [], edges: [], lastResult: { valid: true }, pdfBase64: withPdf ? 'JVBERi0=' : null };
    const sandbox = {
      project: { name: 'Testnetz' },
      $: () => ({ value: 'Testnetz' }),
      safeName: name => name,
      fileBase: name => name,
      assignment: null,
      projectFile: async () => JSON.stringify(savedProject),
      calculationCsv: () => 'Berechnung',
      materialCsv: () => 'Material',
      pdfBytes: withPdf ? new Uint8Array([1]).buffer : null,
      pdfDocument: async part => Uint8Array.from([part === 'plan' ? 7 : 8]),
      RohrRunnerZip: { create }
    };
    runInNewContext(`${exportFunction}\nglobalThis.runExport=projectPackage`, sandbox);
    const archive = await sandbox.runExport();
    const files = unzipStored(archive);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(files.get('Testnetz.rohrrunner'))), savedProject);
    assert.ok(files.has('Testnetz-berechnung.csv'));
    assert.ok(files.has('Testnetz-materialliste.csv'));
    assert.ok(files.has('Testnetz-rohrnetz.pdf'));
    assert.equal([...files.keys()].filter(name => name.endsWith('.pdf')).length, 2, 'Rohrnetz und Berechnung getrennt');
    assert.equal([...files.get('Testnetz-rohrnetz.pdf')][0], 7);
    assert.equal([...files.get('Testnetz-berechnung.pdf')][0], 8);
  }
});

// Packt den ersten Eintrag eines gespeicherten Archivs um, wie es ein Dateimanager täte.
function deflated(name, text, declared = null) {
  const packed = deflateRawSync(Buffer.from(text)), archive = create([{ name, data: packed }]), view = new DataView(archive.buffer);
  let end = archive.length - 22;
  while (view.getUint32(end, true) !== 0x06054b50) end--;
  const central = view.getUint32(end + 16, true), plain = new DataView(create([{ name, data: text }]).buffer);
  view.setUint16(8, 8, true); view.setUint16(central + 10, 8, true);
  view.setUint32(central + 16, plain.getUint32(14, true), true);
  view.setUint32(central + 24, declared ?? Buffer.byteLength(text), true);
  return archive;
}

test('Projektdatei lässt sich aus einem gespeicherten oder komprimierten Projektpaket lesen', async () => {
  const text = `{"name":"Kühlraum","fill":"${'x'.repeat(5000)}"}`, read = async (archive, limit = 1e6) => new TextDecoder().decode(await extract(archive, '.rohrrunner', limit));
  const stored = create([{ name: 'a-rohrnetz.pdf', data: 'PDF' }, { name: 'a.rohrrunner', data: text }]);
  assert.ok(isArchive(stored)); assert.ok(!isArchive(new TextEncoder().encode(text)));
  assert.equal(await read(stored), text);
  assert.equal(await read(deflated('a.rohrrunner', text)), text);
  assert.equal(await read(create([{ name: '__MACOSX/._a.rohrrunner', data: 'x' }, { name: 'a.rohrrunner', data: text }])), text);
  await assert.rejects(read(create([{ name: 'a.pdf', data: 'x' }])), /enthält keine \.rohrrunner-Datei/);
  await assert.rejects(read(create([{ name: 'a.rohrrunner', data: 'x' }, { name: 'b.rohrrunner', data: 'y' }])), /mehrere/);
  await assert.rejects(read(stored, 100), /zu groß/);
  await assert.rejects(read(deflated('a.rohrrunner', text, 10), 100), /zu groß/, 'falsche Größenangabe umgeht die Grenze nicht');
  await assert.rejects(read(stored.slice(0, -30)), /beschädigt/);
  const damaged = stored.slice(); damaged[damaged.length - 400] ^= 1;
  await assert.rejects(read(damaged), /beschädigt/);
  const broken = deflated('a.rohrrunner', text); broken[45] ^= 255; broken[46] ^= 255;
  await assert.rejects(read(broken), /beschädigt/);
});
