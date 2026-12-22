import test from 'node:test';
import assert from 'node:assert/strict';
import { start, flow, parallel } from './helpers.mjs';

test('Offline und Auslieferung', { concurrency: parallel(2) }, async t => {
  const session = await start(), other = await start();
  t.after(() => { session.stop(); other.stop(); });
  await Promise.all([
    flow(session, t, 'rechnet nach der Installation ohne Server weiter', async app => {
      await app.page.evaluate(() => navigator.serviceWorker.ready);
      await app.page.waitForFunction(async () => (await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).length))).some(count => count > 30), { timeout: 20000 });
      const megabytes = await app.page.evaluate(async () => {
        let size = 0;
        for (const key of await caches.keys()) { const cache = await caches.open(key); for (const request of await cache.keys()) size += (await (await cache.match(request)).blob()).size; }
        return size / 1e6;
      });
      assert.ok(megabytes < 17, `${megabytes.toFixed(1)} MB im Offline-Cache`);
      session.stop();
      app.errors.length = 0;
      await app.page.reload({ waitUntil: 'load' });
      await app.sample();
      await app.calculate();
      assert.equal(await app.count('.result-section'), 3);
      app.errors.length = 0; // Ohne Server scheitert nur die Suche nach einem neuen Service Worker.
    }),
    flow(other, t, 'lädt weder das eingebettete WASM noch das Direktstart-Bundle', async app => {
      const requests = [];
      app.page.on('request', request => requests.push(request.url()));
      await app.page.reload({ waitUntil: 'load' });
      await app.sample();
      await app.calculate();
      assert.ok(requests.length > 5);
      assert.deepEqual(requests.filter(url => /coolprop\.wasm|worker-bundle/.test(url)), []);
    }),
    flow(other, t, 'Ziehen zeichnet nur den Plan neu', async app => {
      await app.sample();
      await app.click('#tabTerminals');
      await app.page.evaluate(() => {
        window.listChanges = 0;
        new MutationObserver(() => { window.listChanges++; }).observe(document.getElementById('terminalList'), { childList: true });
      });
      const from = await app.screen(1000, 200), to = await app.screen(1050, 150);
      await app.page.mouse.move(from.x, from.y); await app.page.mouse.down();
      await app.page.mouse.move(to.x, to.y, { steps: 12 });
      const during = await app.page.evaluate(() => window.listChanges);
      await app.page.mouse.up();
      assert.ok(during <= 1, `${during} Neuaufbauten der Liste während des Ziehens`);
      const length = await app.text('.edge-card .terminal-card-length strong');
      assert.match(length, /^\d+,\d m$/);
      await app.click('#undo');
    })
  ]);
});
