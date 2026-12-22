/* Lokaler Projektspeicher (IndexedDB). Projekte und Grundrisse liegen getrennt, damit Speichern und
   Projektliste keine PDF-Daten lesen. Jeder Datensatz trägt eine Revision: Hat ein anderes Fenster
   inzwischen gespeichert, wird nichts überschrieben, sondern ein Konflikt gemeldet. */
(function (root) {
  'use strict';
  const NAME = 'rohrrunner.projects.v1',
    VERSION = 2,
    SNAPSHOT_INTERVAL_MS = 15 * 60 * 1000,
    SNAPSHOT_LIMIT = 5;
  const result = request =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  const finished = tx =>
    new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Speichervorgang abgebrochen.'));
    });
  class ConflictError extends Error {
    constructor() {
      super('Das Projekt wurde in einem anderen Fenster geändert.');
      this.name = 'ConflictError';
    }
  }
  const content = record =>
    JSON.stringify([record.nodes, record.edges, record.settings, record.calibration, record.name]);
  const stamp = time => new Date(time).toLocaleString('de-DE', {dateStyle: 'short', timeStyle: 'short'});

  // Version 1 hielt die PDF im Projektdatensatz; sie wandert innerhalb des Upgrades in den eigenen Speicher.
  function upgrade(request, oldVersion) {
    const db = request.result,
      tx = request.transaction;
    const projects = oldVersion < 1 ? db.createObjectStore('projects', {keyPath: 'id'}) : tx.objectStore('projects');
    if (oldVersion >= 2) return;
    projects.createIndex('snapshotOf', 'snapshotOf');
    const pdfs = db.createObjectStore('pdfs');
    projects.openCursor().onsuccess = event => {
      const cursor = event.target.result;
      if (!cursor) return;
      const {pdfBytes, ...record} = cursor.value;
      record.pdfKey = pdfBytes ? `pdf-${record.id}` : null;
      record.revision = record.revision || 1;
      if (pdfBytes) pdfs.put(pdfBytes, record.pdfKey);
      cursor.update(record);
      cursor.continue();
    };
  }

  function create(factory = root.indexedDB, now = () => Date.now(), uuid = () => root.crypto.randomUUID()) {
    let ready = null;
    function open() {
      if (ready) return ready;
      ready = new Promise((resolve, reject) => {
        if (!factory) {
          reject(new Error('IndexedDB ist nicht verfügbar.'));
          return;
        }
        const request = factory.open(NAME, VERSION);
        request.onupgradeneeded = event => upgrade(request, event.oldVersion);
        request.onblocked = () => reject(new Error('Bitte andere RohrRunner-Fenster schließen und neu laden.'));
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => {
            db.close();
            ready = null;
          };
          resolve(db);
        };
      });
      ready.catch(() => {
        ready = null;
      });
      return ready;
    }
    async function write(action) {
      const tx = (await open()).transaction(['projects', 'pdfs'], 'readwrite'),
        done = finished(tx);
      done.catch(() => {});
      let value;
      try {
        value = await action(tx.objectStore('projects'), tx.objectStore('pdfs'));
      } catch (error) {
        try {
          tx.abort();
        } catch {}
        throw error;
      }
      await done;
      return value;
    }
    // Entfernt Pläne, auf die kein Projekt und kein Sicherungsstand mehr verweist.
    async function removeUnusedPdfs(projects, pdfs) {
      const used = new Set((await result(projects.getAll())).map(record => record.pdfKey));
      for (const key of await result(pdfs.getAllKeys())) if (!used.has(key)) pdfs.delete(key);
    }
    async function keepPrevious(projects, previous, record) {
      if (previous.snapshotOf || content(previous) === content(record)) return;
      const snapshots = (await result(projects.index('snapshotOf').getAll(record.id)))
        .filter(item => item.automaticSnapshotAt)
        .sort((a, b) => a.automaticSnapshotAt - b.automaticSnapshotAt);
      const time = now();
      if (time - (snapshots.at(-1)?.automaticSnapshotAt || previous.updatedAt) < SNAPSHOT_INTERVAL_MS) return;
      projects.put({
        ...previous,
        id: 'rr-' + uuid(),
        name: `${previous.name || 'Projekt'} · Automatisch ${stamp(time)}`,
        snapshotOf: record.id,
        automaticSnapshotAt: time,
        updatedAt: time
      });
      for (const stale of snapshots.slice(0, Math.max(0, snapshots.length + 1 - SNAPSHOT_LIMIT)))
        projects.delete(stale.id);
    }
    return {
      list: async () => result((await open()).transaction('projects').objectStore('projects').getAll()),
      async get(id) {
        const tx = (await open()).transaction(['projects', 'pdfs']),
          record = await result(tx.objectStore('projects').get(id));
        if (!record) return null;
        return {
          ...record,
          pdfBytes: record.pdfKey ? (await result(tx.objectStore('pdfs').get(record.pdfKey))) || null : null
        };
      },
      hasPdf: async key =>
        Boolean(key) && (await result((await open()).transaction('pdfs').objectStore('pdfs').count(key))) > 0,
      // revision: zuletzt bekannter Stand; undefined überschreibt ohne Prüfung.
      save: (record, {pdfBytes = null, revision} = {}) =>
        write(async (projects, pdfs) => {
          const previous = await result(projects.get(record.id));
          if (previous && revision !== undefined && previous.revision !== revision) throw new ConflictError();
          if (previous) await keepPrevious(projects, previous, record);
          const next = (previous?.revision || 0) + 1;
          if (record.pdfKey && pdfBytes) pdfs.put(pdfBytes, record.pdfKey);
          projects.put({...record, revision: next, updatedAt: now()});
          if (previous?.pdfKey && previous.pdfKey !== record.pdfKey) await removeUnusedPdfs(projects, pdfs);
          return next;
        }),
      rename: (id, name) =>
        write(async projects => {
          const record = await result(projects.get(id));
          if (!record) throw new Error('Projekt wurde nicht gefunden.');
          const revision = (record.revision || 0) + 1;
          projects.put({...record, name, revision, updatedAt: now()});
          return revision;
        }),
      snapshot: id =>
        write(async projects => {
          const record = await result(projects.get(id));
          if (!record) throw new Error('Projekt wurde nicht gefunden.');
          const {automaticSnapshotAt, ...copy} = record;
          projects.put({
            ...copy,
            id: 'rr-' + uuid(),
            name: `${record.name || 'Projekt'} · Stand ${stamp(now())}`,
            snapshotOf: id,
            updatedAt: now()
          });
        }),
      // Automatische Stände gehören zum Projekt; selbst gesicherte Stände bleiben erhalten.
      remove: id =>
        write(async (projects, pdfs) => {
          for (const item of await result(projects.index('snapshotOf').getAll(id)))
            if (item.automaticSnapshotAt) projects.delete(item.id);
          projects.delete(id);
          await removeUnusedPdfs(projects, pdfs);
        })
    };
  }
  root.RohrRunnerStore = {create, ConflictError};
})(typeof window !== 'undefined' ? window : globalThis);
