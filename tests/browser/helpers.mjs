// Startet den lokalen Server und einen installierten Browser. ROHRRUNNER_BROWSER wählt chrome oder firefox.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { availableParallelism } from 'node:os';
import assert from 'node:assert/strict';
import { after } from 'node:test';
import puppeteer from 'puppeteer-core';

const root = new URL('../../', import.meta.url);
const candidates = {
  chrome: [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  firefox: [process.env.FIREFOX_PATH, '/usr/bin/firefox', 'C:\\Program Files\\Mozilla Firefox\\firefox.exe', '/Applications/Firefox.app/Contents/MacOS/firefox']
};
const find = name => candidates[name].find(path => path && existsSync(path));
const browserName = process.env.ROHRRUNNER_BROWSER || (find('chrome') ? 'chrome' : 'firefox');
const executablePath = find(browserName);
if (!executablePath) throw new Error('Kein Chrome oder Firefox gefunden. Pfad über CHROME_PATH oder FIREFOX_PATH angeben.');

// Gleichzeitige Browser je Testdatei. Kleine Rechner wie die von GitHub Actions rechnen sonst zu lange.
export const parallel = most => Math.max(1, Math.min(most, Math.floor(availableParallelism() / 4)));

const freePort = () => new Promise(resolve => {
  const probe = createServer();
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => resolve(port)); });
});

export async function start() {
  const port = await freePort();
  const server = spawn(process.execPath, ['scripts/serve.mjs'], { cwd: root, env: { ...process.env, ROHRRUNNER_PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => { server.stdout.once('data', resolve); server.once('exit', () => reject(new Error('Server konnte nicht starten.'))); });
  return { url: `http://127.0.0.1:${port}/`, name: browserName, stop: () => server.kill() };
}

// Offene Browser dieser Testdatei. Ein Start kostet mehr Zeit als mancher Ablauf, deshalb werden sie wiederverwendet.
const running = new Set(), idle = [];
async function borrow() {
  const free = idle.pop();
  if (free?.connected) return free;
  const browser = await puppeteer.launch({ browser: browserName, executablePath, headless: true, args: browserName === 'chrome' ? ['--no-sandbox'] : [] });
  running.add(browser);
  return browser;
}
const discard = async browser => { running.delete(browser); await browser.close().catch(() => {}); };
after(() => Promise.all([...running].map(discard)));

// Führt einen Ablauf mit eigenem, leerem Browserspeicher aus. Jeder Browser bedient immer nur einen Ablauf zugleich:
// Mehrere Fenster eines Prozesses nehmen sich gegenseitig den Fokus. Konsolenfehler lassen den Test scheitern; nach
// einem Fehlschlag beginnt der nächste Ablauf mit einem neuen Browser.
export const flow = (session, t, name, body, options) => t.test(name, { timeout: 120000 }, async () => {
  const browser = await borrow();
  try {
    const context = await browser.createBrowserContext(), app = await openApp({ ...session, browser: context }, options);
    await body(app);
    assert.deepEqual(app.errors, []);
    await context.close();
    idle.push(browser);
  } catch (error) { await discard(browser); throw error; }
});

// Bedient die Oberfläche wie eine Person: Klicks auf Planpunkte, Tasten und Felder.
export async function openApp(session, { width = 1440, height = 900, person = { id: 'b-test', name: 'Test Person', kuerzel: 'TP' }, desktop = null } = {}) {
  const page = await session.browser.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  // Greift nur bei einem Fehler; auf ausgelasteten Rechnern dauert mancher Schritt länger als gewohnt.
  page.setDefaultTimeout(30000);
  // Testläufe sollen nicht bei GitHub nach Updates fragen.
  await page.evaluateOnNewDocument(() => { try { localStorage.setItem('rohrrunner.updateCheck.v1', '0'); } catch {} });
  // Ohne gespeicherten Namen fragt die App beim Start danach; person: null prüft genau das.
  if (person) await page.evaluateOnNewDocument(value => {
    try { if (!localStorage.getItem('rohrrunner.bearbeiter.v1')) localStorage.setItem('rohrrunner.bearbeiter.v1', JSON.stringify({ current: value.id, known: [value] })); } catch {}
  }, person);
  // Gibt die Seite als Desktop-App aus: desktop beantwortet deren Dateibefehle (siehe helpers/folder-backend.mjs).
  if (desktop) {
    await page.exposeFunction('testInvoke', async (command, args, path, bytes) => {
      const { files, ...own } = desktop, name = command.replace(/^folder_/, '').replace(/_(\w)/g, (_, letter) => letter.toUpperCase());
      try {
        if (own[command]) return { value: await own[command](args) };
        if (command === 'folder_write') return { value: await files.write(path, new Uint8Array(bytes)) };
        if (command === 'folder_read') return { bytes: [...await files.read(args.path)] };
        const order = { rename: ['from', 'to'], copy: ['from', 'to'], createNew: ['path', 'text'], open: ['path', 'create'], trash: ['path', 'label'] }[name] || ['path'];
        return { value: await files[name](...order.map(key => args?.[key])) };
      } catch (error) { return { error: String(error?.message || error) }; }
    });
    // Regelmäßige Prüfungen des Projektordners laufen in Tests im Sekundentakt.
    if (desktop.hurry) await page.evaluateOnNewDocument(() => { const every = window.setInterval; window.setInterval = (run, ms, ...args) => every.call(window, run, { 15000: 700, 30000: 900 }[ms] || ms, ...args); });
    await page.evaluateOnNewDocument(() => {
      window.__TAURI__ = { core: { invoke: async (command, args, options) => {
        const raw = args instanceof Uint8Array, reply = await window.testInvoke(command, raw ? null : args || null, raw ? decodeURIComponent(options.headers['x-path'] || '') : '', raw ? [...args] : null);
        if (reply.error !== undefined) throw reply.error;
        return reply.bytes ? new Uint8Array(reply.bytes).buffer : reply.value ?? null;
      } } };
    });
  }
  await page.setViewport({ width, height });
  await page.goto(session.url, { waitUntil: 'load' });
  const app = {
    page, errors, browser: session.browser, url: session.url,
    text: selector => page.$eval(selector, element => element.textContent.trim()),
    count: selector => page.$$eval(selector, elements => elements.length),
    click: selector => page.click(selector),
    tool: name => page.click(`[data-tool="${name}"]`),
    // Planpunkt in Bildschirmkoordinaten, passend zum aktuellen Zoom.
    screen: (x, y) => page.evaluate((px, py) => {
      const network = document.getElementById('network'), point = network.createSVGPoint();
      point.x = px; point.y = py;
      const result = point.matrixTransform(network.getScreenCTM());
      return { x: result.x, y: result.y };
    }, x, y),
    async plan(x, y, options = {}) {
      const { dx = 0, dy = 0, ...click } = options, point = await app.screen(x, y);
      await page.mouse.move(point.x + dx, point.y + dy);
      await page.mouse.click(point.x + dx, point.y + dy, click);
    },
    async setting(key, value) {
      await app.click('#tabCalculation');
      const selector = `[data-setting="${key}"]`;
      if (await page.$eval(selector, element => element.tagName === 'SELECT')) await page.select(selector, value);
      else {
        await page.$eval(selector, element => { const group = element.closest('details'); if (group) group.open = true; element.focus(); element.select(); });
        await page.keyboard.press('Backspace');
        if (value !== '') await page.keyboard.type(String(value));
        await page.keyboard.press('Tab');
      }
    },
    value: selector => page.$eval(selector, element => element.value),
    network: () => app.text('#networkCount'),
    // Der Fokus wechselt kurz verzögert auf die Zeichenfläche; vorher getippter Text ginge dorthin.
    async newProject() {
      await app.click('#overviewNew');
      await page.waitForSelector('#projectForm[open]');
      await app.click('#formEmpty');
      await page.waitForFunction(() => document.querySelector('#overview[hidden]') && document.activeElement.id === 'stage');
    },
    async field(selector, value) {
      await page.$eval(selector, element => { element.focus(); element.select(); });
      await page.keyboard.type(String(value));
      await page.keyboard.press('Tab');
    },
    // Beim Öffnen wird der Bestand neu gelesen; das Speichern des geöffneten Projekts kann ihn noch einmal zeichnen.
    async projectList() {
      await page.evaluate(() => document.getElementById('overviewList').replaceChildren());
      await app.click('#projectsButton');
      await page.waitForSelector('.overview-project');
    },
    // Öffnet ein Projekt aus der Übersicht beim Start. Sie kann währenddessen neu gezeichnet werden; Suchen und
    // Klicken müssen deshalb in einem Schritt geschehen.
    async openProject(name = '') {
      await page.waitForSelector('.overview-project');
      const found = await page.evaluate(title => {
        const row = [...document.querySelectorAll('.overview-project')].find(item => item.querySelector('b').textContent.startsWith(title));
        row?.click();
        if (row) document.querySelector('#overviewDetails [data-project-action="open"]').click();
        return Boolean(row);
      }, name);
      assert.ok(found, `Projekt ${name} fehlt in der Liste`);
      await page.waitForFunction(() => document.getElementById('overview').hidden).catch(async error => {
        throw new Error(`Projekt ${name} wurde nicht geöffnet: ${await app.text('#toastText')} ${errors.join(' | ')}`, { cause: error });
      });
    },
    // Stamm mit zwei Kühlstellen, 0,05 m je Planpunkt.
    async sample() {
      await app.newProject();
      await app.tool('start'); await app.plan(200, 400);
      await app.plan(1000, 200); await app.plan(1000, 600);
      await app.tool('pipe'); await app.plan(200, 400); await app.plan(700, 400); await app.plan(700, 200); await app.plan(1000, 200);
      await app.plan(700, 400); await app.plan(700, 600); await app.plan(1000, 600);
      await app.tool('select');
      await app.field('#scaleInput', '0,05');
      await app.click('#tabTerminals');
      const loads = await page.$$('.terminal-load input');
      for (const [index, load] of loads.entries()) { await load.click(); await load.type(String(8 + index * 4)); await page.keyboard.press('Tab'); }
    },
    async calculate() {
      await app.click('#tabCalculation');
      await app.click('#calculate');
      await page.waitForFunction(() => !document.getElementById('calcBadge').classList.contains('running') && document.getElementById('results').dataset.hasResult === '1', { timeout: 60000 });
    }
  };
  return app;
}
