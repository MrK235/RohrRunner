import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import { createContext, runInContext } from 'node:vm';

const context = { console, crypto: webcrypto };
context.globalThis = context;
createContext(context);
for (const file of ['project-model', 'pdf-title-block']) runInContext(readFileSync(new URL(`../src/${file}.js`, import.meta.url), 'utf8'), context);
const { read, readFileName, decode, fromPdf } = context.RohrRunnerTitleBlock;

// Alle Schriftfelder sind erfunden. Ein Text ist [Text, x, y, Höhe]; die Breite folgt grob der Zeichenzahl.
const item = ([text, x, y, h = 8, angle = 0]) => ({ text, x, y, h, w: text.length * h * 0.5, angle });
const page = (texts, width = 1200, height = 850) => ({ items: texts.map(item), width, height });
const values = (texts, fileName = '') => Object.fromEntries(Object.entries(read(page(texts), fileName).fields).map(([key, field]) => [key, field.value]));

test('Werte rechts neben der Beschriftung, mit Anschrift in der zweiten Zeile', () => {
  const texts = [['Bauherr:', 900, 700], ['Musterkauf Handels KG, Frau Beispiel', 960, 700], ['Bauvorhaben:', 900, 720], ['Umbau Filiale Nord', 960, 720], ['Hafenstraße 12, 12345 Musterstadt', 960, 731], ['Projekt-Nr.:', 900, 750], ['2026-014', 960, 750], ['Datum:', 900, 770], ['01.12.2026', 960, 770], ['Maßstab:', 1040, 770], ['1:50', 1090, 770]];
  assert.deepEqual(values(texts), { customer: 'Musterkauf Handels KG', number: '2026-014', city: 'Hafenstraße 12, 12345 Musterstadt', name: 'Umbau Filiale Nord' });
  const { fields, found, region } = read(page(texts));
  assert.equal(fields.customer.source, 'Aus dem Schriftfeld, Feld „Bauherr“');
  assert.equal(found, true);
  assert.ok(region.x0 > 850 && region.y0 > 650 && region.x1 <= 1200, 'der Ausschnitt umfasst nur das Schriftfeld');
  assert.ok(fields.city.boxes[0].x0 >= 960 && fields.city.boxes[0].y1 <= 735, 'die Fundstelle ist bekannt');
});

test('Werte unter der Beschriftung, Kunde und Projekt nebeneinander mit eigener Straße', () => {
  const texts = [['MUSTERBÜRO GMBH', 900, 640, 14], ['Büroweg 1', 900, 650, 6], ['99999 Bürostadt', 900, 657, 6],
    ['Kunde:', 900, 680, 6], ['Bäckerei Beispiel GmbH', 908, 689], ['Projekt:', 1040, 680, 6], ['Filiale', 1048, 689],
    ['Straße:', 900, 704, 6], ['Kundenweg 5', 908, 713], ['Straße:', 1040, 704, 6], ['Marktplatz 7', 1048, 713],
    ['PLZ/Ort:', 900, 728, 6], ['11111 Kundenort', 908, 737], ['PLZ/Ort:', 1040, 728, 6], ['22222 Neudorf', 1048, 737], ['Projektnummer:', 1040, 760, 6], ['40300777', 1044, 772, 12]];
  assert.deepEqual(values(texts), { customer: 'Bäckerei Beispiel GmbH', number: '40300777', city: 'Marktplatz 7, 22222 Neudorf', name: 'Filiale Neudorf, Marktplatz 7' });
  assert.equal(read(page(texts)).fields.city.source, 'Aus dem Schriftfeld, Feld „Straße“ und „PLZ/Ort“');
});

test('Adressblöcke ohne Projektnamen: Der Standort ergibt den Namen, das Planungsbüro bleibt außen vor', () => {
  const texts = [['Büro Beispiel', 800, 640, 24], ['Büroring 15; D-99999 Bürostadt', 1000, 630], ['KUNDENADRESSE:', 860, 700], ['Metzgerei', 940, 700], ['Muster GmbH', 860, 711], ['Dorfaue 2', 860, 723], ['55555 Musterdorf', 860, 735], ['PROJEKTADRESSE:', 1020, 700], ['Beispiel-Str. 3', 1020, 723], ['66666 Musterstadt', 1020, 735], ['NUMMER', 780, 736], ['31/207b', 820, 736]];
  assert.deepEqual(values(texts), { customer: 'Metzgerei Muster GmbH', number: '31/207b', city: 'Beispiel-Str. 3, 66666 Musterstadt', name: 'Musterstadt, Beispiel-Str. 3' });
});

test('Beschriftung und Wert in einem Text, geteilte Texte und gedrehtes Schriftfeld', () => {
  const inline = [['Auftraggeber: Musterkauf KG', 900, 700], ['Projekt: Neubau Halle 3', 900, 712], ['Auftrags-Nr. 4711-26', 900, 724], ['Bauort: Neudorf', 900, 736]];
  const expected = { customer: 'Musterkauf KG', number: '4711-26', city: 'Neudorf', name: 'Neubau Halle 3' };
  assert.deepEqual(values(inline), expected);
  const split = [['Auftrag', 900, 700], ['geber:', 928, 700], ['Muster', 980, 700], ['kauf KG', 1004, 700], ['Projekt:', 900, 712], ['Neubau', 980, 712], ['Halle 3', 1007, 712]];
  assert.deepEqual(values(split), { customer: 'Musterkauf KG', name: 'Neubau Halle 3' });
  // Dieselben Angaben, das Blatt um 90 Grad gedreht: gelesen wird von unten nach oben.
  const turned = inline.map(([text, x, y, h = 8]) => [text, y, 2000 - x, h, -90]);
  assert.deepEqual(values(turned), expected);
  assert.ok(read(page(turned)).fields.customer.boxes[0].y0 < 1100, 'Fundstelle in Seitenkoordinaten');
});

test('Ohne Schriftfeld entsteht kein Vorschlag aus Texten der Zeichnung', () => {
  assert.deepEqual(values([['Kunde', 100, 100], ['Kühlraum 1', 100, 112], ['Lager', 300, 400], ['Roste kundenseitig', 500, 200]]), {}, 'ein einzelnes „Kunde“ genügt nicht');
  assert.deepEqual(values([['Kunde:', 900, 700], ['Projekt:', 900, 712], ['Datum:', 900, 724]]), {}, 'leere Felder bleiben leer');
  const long = values([['Bauherr:', 900, 700], ['Datum:', 1100, 700], ['Alle Maße sind vor Ort zu prüfen, Abweichungen sind dem Planer sofort schriftlich mitzuteilen.', 900, 712], ['Projekt:', 900, 740], ['www.beispiel.de', 940, 740]]);
  assert.deepEqual(long, {}, 'Hinweistexte und Adressen im Netz sind keine Namen');
  const empty = read(page([]), '');
  assert.deepEqual([empty.readable, empty.found, Object.keys(empty.fields).length], [false, false, 0]);
  assert.ok(empty.region.x0 > 800 && empty.region.y0 > 600, 'gezeigt wird die Ecke unten rechts');
});

test('Datum, Maßstab und Plannummer sind keine Projektnummer', () => {
  assert.equal(values([['Projekt-Nr.:', 900, 700], ['01.12.2026', 960, 700], ['Bauherr:', 900, 712], ['Muster AG', 960, 712]]).number, undefined);
  assert.equal(values([['Plan-Nr.:', 900, 700], ['A-101', 960, 700], ['Bauherr:', 900, 712], ['Muster AG', 960, 712]]).number, undefined);
  assert.equal(values([['Nummer', 900, 700], ['12', 960, 700], ['Bauherr:', 900, 712], ['Muster AG', 960, 712]]).number, undefined, 'eine kurze Nummer ohne Zusatz ist zu unsicher');
});

test('Glyphnummern werden zurückübersetzt, sonstige Zeichenreste verworfen', () => {
  assert.equal(decode('<ƵŶĚĞ͗'), 'Kunde:');
  assert.equal(decode('Kühlraum Łódź'), 'Kühlraum Łódź', 'echte Sonderzeichen bleiben');
  assert.equal(decode('\ue001\ue002'), '');
  assert.equal(decode('ĂĂĂ\u0fff'), '', 'teilweise lesbar gilt als unlesbar');
  assert.deepEqual(values([['ĂƵŚĞƌƌ͗', 100, 100], ['Kunde:', 900, 700], ['DƵƐƚĞƌ', 960, 700], ['Projekt:', 900, 712], ['Halle 3', 960, 712]]), { customer: 'Muster', name: 'Halle 3' });
});

test('Dateiname: Nummer, Ort und Name ohne Datum, Maßstab und Fachwörter', () => {
  const name = file => { const { number, street, city, name: rest } = readFileName(file); return [number, street, city, rest]; };
  assert.deepEqual(name('Muster_Marktplatz 7_22222 Neudorf_40300777_A_2025-04-02_A_XY-Grundriss_1-20.pdf'), ['40300777', 'Marktplatz 7', '22222 Neudorf', 'Muster']);
  assert.deepEqual(name('25-03-07_Kälte_Schloss_Beispiel.pdf'), ['', '', '', 'Schloss Beispiel']);
  assert.deepEqual(name('2026-014 Umbau Filiale Nord EG.pdf'), ['2026-014', '', '', 'Umbau Filiale Nord']);
  assert.deepEqual(name('Umbau Filiale Süd.PDF'.normalize('NFD')), ['', '', '', 'Umbau Filiale Süd']);
  assert.deepEqual(name('Grundriss EG 1-50.pdf'), ['', '', '', '']);
  assert.deepEqual(name(''), ['', '', '', '']);
});

test('Dateiname ergänzt das Schriftfeld und zeigt abweichende Schreibweisen des Orts', () => {
  const texts = [['Kunde:', 900, 700], ['Bäckerei Beispiel GmbH', 960, 700], ['Projekt:', 900, 712], ['Filiale', 960, 712], ['Marktplatz 7', 960, 723], ['22222 Neudrof', 960, 734]];
  const { fields } = read(page(texts), 'Beispiel_Marktplatz 7_22222 Neudorf_40300777.pdf');
  assert.equal(fields.city.value, 'Marktplatz 7, 22222 Neudrof');
  assert.deepEqual(JSON.parse(JSON.stringify(fields.city.other)), { value: 'Marktplatz 7, 22222 Neudorf', source: 'Aus dem Dateinamen', name: 'Filiale Neudorf, Marktplatz 7' });
  assert.deepEqual([fields.number.value, fields.number.source], ['40300777', 'Aus dem Dateinamen']);
  assert.equal(read(page(texts), 'x_33333 Anderswo.pdf').fields.city.other, undefined, 'ein anderer Ort ist kein Tippfehler');
  const same = read(page([...texts, ['Projekt-Nr.:', 900, 760], ['40 300 777', 960, 760]]), 'a_40300777.pdf').fields.number;
  assert.equal(same.source, 'Aus dem Schriftfeld, Feld „Projekt-Nr.“ und aus dem Dateinamen');
});

test('Textlage aus PDF.js berücksichtigt Maßstab und gedrehte Seiten', () => {
  const content = { items: [{ str: 'Kunde', transform: [10, 0, 0, 10, 100, 700], width: 30 }, { str: ' ', transform: [1, 0, 0, 1, 0, 0], width: 1 }] };
  const [upright] = fromPdf(content, { transform: [1, 0, 0, -1, 0, 800] }), [turned] = fromPdf(content, { transform: [0, 1, 1, 0, 0, 0] });
  assert.deepEqual([upright.x, upright.y, upright.h, upright.w, upright.angle], [100, 100, 10, 30, 0]);
  assert.deepEqual([turned.x, turned.y, Math.round(turned.angle)], [700, 100, 90]);
  assert.equal(fromPdf(content, { transform: [1, 0, 0, -1, 0, 800] }).length, 1, 'Leerzeichen zählen nicht');
});
