import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow, parallel } from './helpers.mjs';

const session = await start();
test.after(() => session.stop());
const direct = { ...session, url: new URL('../../index.html', import.meta.url).href };
// 32 × 32 Bildpunkte, einfarbig rot, JPEG 2000: steht stellvertretend für gescannte Pläne.
const JPEG_2000 = 'AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAIAAAACAAAwcHAAAAAAAPY29scgEAAAAAABAAAACzanAyY/9P/1EALwAAAAAAIAAAACAAAAAAAAAAAAAAACAAAAAgAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAUEBAAB/1wAE0BASEhQSEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS4w/5AACgAAAAAALAAB/5PPtAgET8+0CAifz7QICJ+AgICAgICAgICAgICAgID/2Q==';

const loadPlan = (app, jp2) => app.page.evaluate(async image => {
  const { PDFDocument, StandardFonts, PDFName } = PDFLib, doc = await PDFDocument.create(), page = doc.addPage([800, 600]);
  page.drawText('Synthetischer Grundriss', { x: 60, y: 500, size: 40, font: await doc.embedFont(StandardFonts.Helvetica) });
  const stream = doc.context.stream(Uint8Array.from(atob(image), c => c.charCodeAt(0)), { Type: 'XObject', Subtype: 'Image', Width: 32, Height: 32, ColorSpace: 'DeviceRGB', BitsPerComponent: 8, Filter: 'JPXDecode' });
  page.node.setXObject(PDFName.of('Plan'), doc.context.register(stream));
  const content = doc.context.stream('q 300 0 0 200 250 100 cm /Plan Do Q');
  page.node.addContentStream(doc.context.register(content));
  const transfer = new DataTransfer(), input = document.getElementById('pdfFile');
  transfer.items.add(new File([await doc.save()], 'Plan.pdf', { type: 'application/pdf' }));
  input.files = transfer.files; input.dispatchEvent(new Event('change'));
}, jp2);
// Anteil roter und dunkler Bildpunkte in Bild- und Textbereich des gerenderten Plans.
const rendered = app => app.page.waitForFunction(() => {
  const canvas = document.getElementById('pdfCanvas');
  if (canvas.width < 100) return false;
  const count = (x, y, w, h, match) => {
    const { data } = canvas.getContext('2d').getImageData(canvas.width * x, canvas.height * y, canvas.width * w, canvas.height * h);
    let hits = 0;
    for (let i = 0; i < data.length; i += 4) if (match(data[i], data[i + 1], data[i + 2])) hits++;
    return hits / (data.length / 4);
  };
  return count(0.35, 0.55, 0.3, 0.2, (r, g, b) => r > 150 && g < 80 && b < 80) > 0.95 && count(0.07, 0.08, 0.6, 0.1, r => r < 90) > 0.02;
}, { timeout: 15000 });

test('PDF und Direktstart', { concurrency: parallel(3) }, async t => {
  await Promise.all([
    flow(session, t, 'Plan mit Text und JPEG-2000-Bild wird dargestellt, exportiert und wieder geladen', async app => {
      await app.newProject();
      await loadPlan(app, JPEG_2000);
      await rendered(app);
      await app.tool('start'); await app.plan(100, 300); await app.plan(600, 300);
      await app.tool('pipe'); await app.plan(100, 300); await app.plan(600, 300); await app.tool('select');
      const exported = await app.page.evaluate(async () => {
        const original = URL.createObjectURL, blobs = [];
        URL.createObjectURL = blob => { blobs.push(blob); return original.call(URL, blob); };
        HTMLAnchorElement.prototype.click = () => {};
        document.getElementById('exportPlanPdf').click();
        for (let i = 0; i < 80 && !blobs.length; i++) await new Promise(resolve => setTimeout(resolve, 50));
        URL.createObjectURL = original;
        const doc = await PDFLib.PDFDocument.load(await blobs[0].arrayBuffer());
        return { size: blobs[0].size, pages: doc.getPageCount() };
      });
      assert.equal(exported.pages, 2, 'Plan ohne und Plan mit Grundriss');
      assert.ok(exported.size > 2000);
      await app.page.waitForFunction(() => document.getElementById('saveState').textContent.trim() === 'Gespeichert');
      await app.page.reload({ waitUntil: 'load' });
      await app.openProject();
      await rendered(app);
    }),
    flow(session, t, 'beschädigte PDF wird abgewiesen, das Projekt bleibt', async app => {
      await app.sample();
      await app.page.evaluate(() => {
        const transfer = new DataTransfer(), input = document.getElementById('pdfFile');
        transfer.items.add(new File(['kein PDF'], 'defekt.pdf', { type: 'application/pdf' }));
        input.files = transfer.files; input.dispatchEvent(new Event('change'));
      });
      await app.page.waitForSelector('#toast.error:popover-open');
      assert.equal(await app.network(), '4 Knoten · 3 Leitungen');
    }),
    flow(session, t, 'PDF Rohrnetz zeigt nur den Plan, PDF Berechnung nur den Bericht', async app => {
      await app.sample();
      await app.click('.edge-card [data-edge-riser="enabled"]');
      await app.field('.edge-card [data-edge-riser="length"]', '4');
      await app.calculate();
      const exportedPages = button => app.page.evaluate(async id => {
        const original = URL.createObjectURL, blobs = [];
        URL.createObjectURL = blob => { blobs.push(blob); return original.call(URL, blob); };
        HTMLAnchorElement.prototype.click = () => {};
        document.getElementById(id).click();
        for (let i = 0; i < 200 && !blobs.length; i++) await new Promise(resolve => setTimeout(resolve, 50));
        URL.createObjectURL = original;
        if (!blobs.length) throw Error(document.getElementById('toastText').textContent || 'PDF fehlt');
        const pdf = await pdfjsLib.getDocument({data: new Uint8Array(await blobs[0].arrayBuffer())}).promise, text = [];
        for (let i = 1; i <= pdf.numPages; i++) text.push((await (await pdf.getPage(i)).getTextContent()).items.map(item => item.str).join(' '));
        return text;
      }, button);
      const plan = await exportedPages('exportPlanPdf'), pages = await exportedPages('exportReportPdf');
      assert.equal(plan.length, 1);
      assert.match(plan[0], /S = Steigleitung auf Strecke/);
      assert.doesNotMatch(plan[0], /Materialliste|Ergebnisübersicht/);
      const report = pages.join(' ');
      assert.doesNotMatch(report, /S = Steigleitung auf Strecke/);
      assert.match(report, /Berechnungsbericht/);
      assert.match(report, /Steigleitungen/);
      assert.match(report, /Ergebnisübersicht/);
      assert.match(report, /Materialliste/);
      assert.match(report, /Saugleitung \(SL\)/);
      assert.match(report, new RegExp(`Seite ${pages.length} von ${pages.length}`));
      // Eine bestätigte Steigleitung steht als geprüfter Hinweis im Bericht, nicht als offene Warnung.
      await app.setting('minPartLoadPercent', '100');
      await app.setting('minVelocityMS', '25');
      await app.calculate();
      assert.match((await exportedPages('exportPlanPdf'))[0], /Berechnung: Hinweise prüfen/);
      await app.click('.riser-result');
      await app.page.waitForFunction(() => !document.getElementById('riserConfirm').disabled);
      await app.click('#riserConfirm');
      assert.match((await exportedPages('exportPlanPdf'))[0], /Berechnung: geprüft und bestätigt/);
      const reviewed = (await exportedPages('exportReportPdf')).join(' ');
      assert.match(reviewed, /Geprüft\s+Steigleitung [^.]*unter 25 m\/s/);
      assert.doesNotMatch(reviewed, /Hinweise prüfen|Ölrückführung prüfen/);
      await app.setting('mode', 'secondary');
      await app.calculate();
      assert.doesNotMatch((await exportedPages('exportPlanPdf')).join(' '), /S = Steigleitung auf Strecke/);
      const secondary = (await exportedPages('exportReportPdf')).join(' ');
      assert.match(secondary, /Steigleitungen werden im Kälteträgerkreis nicht berücksichtigt/);
      assert.match(secondary, /Materialliste/);
    }),
    flow(direct, t, 'Direktstart über file:// rechnet und zeigt Pläne', async app => {
      await app.sample();
      await app.calculate();
      assert.equal(await app.count('.result-section'), 3);
      await loadPlan(app, JPEG_2000);
      await rendered(app);
      app.errors.length = 0; // Firefox meldet unter file:// nicht verfügbare Netz- und Manifestzugriffe.
    })
  ]);
});
