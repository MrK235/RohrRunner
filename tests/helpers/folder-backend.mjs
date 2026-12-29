// Bildet die Dateibefehle der Desktop-App (src-tauri/src/folder.rs) in Node nach, damit sich der Ordnerspeicher
// ohne gebaute App prüfen lässt. delay verzögert jeden Zugriff wie ein Netzlaufwerk.
import { copyFile, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const HEADERS = ['kunde.json', 'projekt.json', 'anlage.json'];
export const temporaryFolder = () => mkdtemp(join(tmpdir(), 'rohrrunner-ordner-'));
export const removeFolder = path => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });

export function folderBackend({ delay = 0 } = {}) {
  let root = null, counter = 0;
  const calls = {};
  const resolve = path => {
    if (!root) throw 'Kein Projektordner verbunden.';
    if (!path || path.split('/').some(part => !part || part === '.' || part === '..' || /[\\:\0]/.test(part))) throw 'Ungültiger Pfad im Projektordner.';
    return join(root, ...path.split('/'));
  };
  const temporary = target => join(dirname(target), `.${process.pid}-${counter++}-${Math.random().toString(36).slice(2)}.tmp`);
  // Wie in folder.rs: Unter Windows scheitert das Ersetzen kurzzeitig, solange jemand die Datei gerade liest.
  const replace = async (from, to) => { for (let attempt = 1; ; attempt++) try { return await rename(from, to); } catch (error) { if (attempt > 6 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error; await new Promise(done => setTimeout(done, 40 * attempt)); } };
  // Windows meldet eine Datei, die gerade gelöscht wird, als gesperrt.
  const exists = error => error.code === 'EEXIST' || (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code));
  const write = async (path, data) => { const target = resolve(path), draft = temporary(target); await writeFile(draft, data, { flag: 'wx' }); await replace(draft, target); };
  const scanDirectory = async (relative, depth, result) => {
    for (const entry of await readdir(resolve(relative), { withFileTypes: true })) {
      const path = `${relative}/${entry.name}`;
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) { if (depth < 4) await scanDirectory(path, depth + 1, result); continue; }
      const header = HEADERS.includes(entry.name);
      if (!(header || /\.(rohrrunner|pdf)$/i.test(entry.name) || entry.name === 'sperre.json')) continue;
      const data = await stat(resolve(path)).catch(() => null);
      if (data) result.entries.push({ path, modified: data.mtimeMs, size: data.size, text: header || entry.name === 'sperre.json' ? await readFile(resolve(path), 'utf8').catch(() => null) : null });
    }
  };
  const commands = {
    async inspect(path) {
      const names = await readdir(path).catch(() => null), text = name => readFile(join(path, name), 'utf8').catch(() => null);
      return names ? { exists: true, empty: names.every(name => name.startsWith('.')), marker: await text('rohrrunner-ordner.json'), people: await text('bearbeiter.json'), writable: true, exclusive: true, replaceable: true, message: '' }
        : { exists: false, empty: false, marker: null, people: null, writable: false, exclusive: false, replaceable: false, message: 'Datei oder Ordner wurde nicht gefunden.' };
    },
    async open(path, create) { if (create && !existsSync(path)) await mkdir(path); await readdir(path).catch(() => { throw 'Datei oder Ordner wurde nicht gefunden.'; }); root = path; },
    async close() { root = null; },
    async scan() {
      const result = { entries: [], problems: [] };
      if (!root) throw 'Kein Projektordner verbunden.';
      for (const entry of await readdir(root, { withFileTypes: true })) if (entry.isDirectory() && entry.name !== '_Papierkorb' && !entry.name.startsWith('.')) await scanDirectory(entry.name, 1, result).catch(() => result.problems.push(entry.name));
      result.now = Date.now();
      result.entries.sort((a, b) => (a.path < b.path ? -1 : 1));
      return result;
    },
    async read(path) { return new Uint8Array(await readFile(resolve(path)).catch(() => { throw 'Datei oder Ordner wurde nicht gefunden.'; })); },
    write,
    async createNew(path, text) { try { const file = await open(resolve(path), 'wx'); await file.writeFile(text); await file.close(); return true; } catch (error) { if (exists(error)) return false; throw String(error); } },
    async makeDirectory(path) { try { await mkdir(resolve(path)); return true; } catch (error) { if (error.code === 'EEXIST') return false; throw String(error); } },
    async rename(from, to) { if (existsSync(resolve(to))) throw 'Am Ziel gibt es bereits einen Eintrag mit diesem Namen.'; await rename(resolve(from), resolve(to)).catch(error => { throw String(error); }); },
    async copy(from, to) { const draft = temporary(resolve(to)); await copyFile(resolve(from), draft); await replace(draft, resolve(to)); },
    async discard(path) { if (!(path.endsWith('sperre.json') || (path.includes('/Staende/') && path.endsWith('_auto.rohrrunner')))) throw 'Nur Sperren und automatische Sicherungsstände werden endgültig gelöscht.'; await rm(resolve(path), { force: true, maxRetries: 5, retryDelay: 40 }); },
    async lockAge(path) { const data = await stat(resolve(path)).catch(() => null); return data ? Math.max(0, (Date.now() - data.mtimeMs) / 1000) : null; },
    async trash(path, label) {
      await mkdir(resolve('_Papierkorb'), { recursive: true });
      for (let number = 1; ; number++) { const target = `_Papierkorb/${number === 1 ? label : `${label} (${number})`}`; if (!existsSync(resolve(target))) { await rename(resolve(path), resolve(target)); return target; } }
    }
  };
  const backend = Object.fromEntries(Object.entries(commands).map(([name, run]) => [name, async (...args) => {
    calls[name] = (calls[name] || 0) + 1;
    if (delay) await new Promise(done => setTimeout(done, delay * Math.random() * 2));
    return run(...args);
  }]));
  return Object.assign(backend, { calls });
}
