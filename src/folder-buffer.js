/* Zwischenspeicher für den gemeinsamen Projektordner (IndexedDB dieses Rechners). Jede Änderung wird zuerst hier
   gesichert und erst entfernt, wenn sie im Ordner steht. So übersteht sie einen Ausfall des Netzlaufwerks, einen
   Absturz und das Schließen des Fensters. Grundrisse liegen getrennt und nur, solange der Ordner sie nicht hat. */
(function (root) {
  'use strict';
  const NAME = 'rohrrunner.zwischenspeicher.v1',
    STORES = ['entries', 'plans'];
  const result = request =>
    new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });

  // Führt eine Aktion in einer Transaktion über beide Bereiche aus.
  function database(factory) {
    let ready = null;
    const open = () => {
      if (ready) return ready;
      ready = new Promise((resolve, reject) => {
        const request = factory.open(NAME, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore('entries', {keyPath: ['folder', 'id']});
          request.result.createObjectStore('plans');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            ready = null;
          };
          resolve(request.result);
        };
      });
      ready.catch(() => {
        ready = null;
      });
      return ready;
    };
    return async (mode, action) => {
      const tx = (await open()).transaction(STORES, mode),
        done = new Promise((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onerror = tx.onabort = () => reject(tx.error || new Error('Zwischenspeicher nicht verfügbar.'));
        });
      done.catch(() => {});
      const [entries, plans] = STORES.map(name => {
        const store = tx.objectStore(name);
        return {
          get: key => result(store.get(key)),
          all: () => result(store.getAll()),
          keys: () => result(store.getAllKeys()),
          has: async key => (await result(store.count(key))) > 0,
          put: (value, key) => result(key === undefined ? store.put(value) : store.put(value, key)),
          delete: key => result(store.delete(key))
        };
      });
      const value = await action(entries, plans);
      await done;
      return value;
    };
  }

  function create({
    run = database(root.indexedDB),
    now = () => Date.now(),
    uuid = () => root.crypto.randomUUID()
  } = {}) {
    const complete = async (entry, plans) =>
      entry && {...entry, pdfBytes: entry.record.pdfKey ? (await plans.get(entry.record.pdfKey)) || null : null};

    const buffer = {
      /* Sichert den Stand eines Rohrnetzes und liefert dessen Kennung. revision ist der Stand im Ordner, auf dem die
         Änderung beruht, attempt der Speichervorgang (siehe folder-store.js). */
      put: ({folder, record, revision, attempt = null, changedBy = null}, pdfBytes = null) =>
        run('readwrite', async (entries, plans) => {
          const stamp = uuid();
          if (record.pdfKey && pdfBytes && !(await plans.has(record.pdfKey))) await plans.put(pdfBytes, record.pdfKey);
          await entries.put({folder, id: record.id, record, revision, attempt, changedBy, stamp, savedAt: now()});
          return stamp;
        }),
      keepPlan: (key, pdfBytes) =>
        run('readwrite', async (entries, plans) => {
          if (!(await plans.has(key))) await plans.put(pdfBytes, key);
        }),
      get: (folder, id) => run('readonly', async (entries, plans) => complete(await entries.get([folder, id]), plans)),
      list: folder =>
        run('readonly', async entries =>
          (await entries.all()).filter(entry => entry.folder === folder).sort((a, b) => a.savedAt - b.savedAt)
        ),
      // stamp: nur entfernen, wenn seither nichts Neueres gesichert wurde.
      remove: (folder, id, stamp = null) =>
        run('readwrite', async (entries, plans) => {
          const entry = await entries.get([folder, id]);
          if (!entry || (stamp && entry.stamp !== stamp)) return false;
          await entries.delete([folder, id]);
          const used = new Set((await entries.all()).map(item => item.record.pdfKey));
          for (const key of await plans.keys()) if (!used.has(key)) await plans.delete(key);
          return true;
        }),
      /* Überträgt eine gesicherte Änderung in den Ordner. Liefert null bei Erfolg, sonst den Grund, aus dem jemand
         entscheiden muss: ConflictError oder LockedError. Andere Fehler gelten als unterbrochene Verbindung. */
      async transfer(store, folder, id) {
        const entry = await buffer.get(folder, id);
        if (!entry) return null;
        const {record, revision, attempt, changedBy, pdfBytes, stamp} = entry;
        try {
          const known = await store.hasPdf(record.pdfKey);
          if (record.pdfKey && !known && !pdfBytes) throw new Error('Der Grundriss fehlt im Projektordner.');
          await store.save(record, {pdfBytes: known ? null : pdfBytes, revision, changedBy, attempt});
        } catch (error) {
          if (['ConflictError', 'LockedError'].includes(error.name)) return error;
          throw error;
        }
        await buffer.remove(folder, id, stamp);
        return null;
      }
    };
    return buffer;
  }
  root.RohrRunnerFolderBuffer = {create};
})(typeof window !== 'undefined' ? window : globalThis);
