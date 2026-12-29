/* Gemeinsamer Projektspeicher in einem Ordner, meist auf einem Netzlaufwerk. Er bietet dieselben Funktionen wie
   project-store.js, legt aber lesbare Dateien ab:

     Kunde/kunde.json
     Kunde/Projekt/projekt.json
     Kunde/Projekt/Grundrisse/Plan.pdf
     Kunde/Projekt/Anlage/Anlage.rohrrunner   maßgeblich: Netz, Vorgaben, Ergebnis, Revision, eingebetteter Grundriss
     Kunde/Projekt/Anlage/anlage.json         Kopfdaten für die Übersicht, daraus jederzeit neu erzeugbar
     Kunde/Projekt/Anlage/sperre.json         nur solange jemand die Anlage geöffnet hat
     Kunde/Projekt/Anlage/Staende/…           Sicherungsstände

   Der Grundriss steckt in jeder .rohrrunner-Datei, auch in den Sicherungsständen, damit sie für sich allein
   vollständig ist. Die PDF unter „Grundrisse“ liegt zusätzlich da; gelesen wird sie nur, wo die Einbettung fehlt.

   Rohrnetze ohne Projekt liegen unter „_Ohne Kunde“. Zugeordnet wird über IDs und die Lage im Ordner; umbenannte
   oder verschobene Verzeichnisse werden deshalb wiedergefunden. Jeder Schreibvorgang hält eine kurze Sperre und
   prüft die Revision, damit zwei Arbeitsplätze sich nie überschreiben. Die Bearbeitungssperre „sperre.json“ zeigt
   zusätzlich, wer eine Anlage geöffnet hat; sie braucht regelmäßige Lebenszeichen. */
(function (root) {
  'use strict';
  const Model = root.RohrRunnerModel,
    {ConflictError} = root.RohrRunnerStore;
  const LOOSE = '_Ohne Kunde',
    PLANS = 'Grundrisse',
    SNAPSHOTS = 'Staende',
    MARKER = 'rohrrunner-ordner.json',
    PEOPLE = 'bearbeiter.json',
    FORMAT = 1,
    EXTENSION = '.rohrrunner',
    LOCK_WAIT_MS = 60000,
    // Wer eine kurze Sperre hält, erneuert sie regelmäßig; bleibt das so lange aus, ist er abgestürzt.
    LOCK_STALE_S = 30,
    LOCK_RENEW_MS = 8000,
    EDIT_LOCK = 'sperre.json',
    // Meldet sich ein Arbeitsplatz so lange nicht, dürfen andere seine Anlage übernehmen.
    EDIT_STALE_S = 5 * 60,
    // Ein weggebrochenes Netzlaufwerk antwortet oft gar nicht, statt einen Fehler zu melden.
    LIMIT_MS = {scan: 60000, read: 120000, write: 120000, copy: 120000},
    LIMIT_DEFAULT_MS = 20000,
    SNAPSHOT_INTERVAL_MS = 15 * 60 * 1000,
    SNAPSHOT_LIMIT = 5;

  class LockedError extends Error {
    constructor(holder) {
      super(
        holder.me
          ? 'Sie haben diese Anlage an anderer Stelle geöffnet.'
          : `${holder.name || 'Ein anderer Arbeitsplatz'} bearbeitet diese Anlage gerade.`
      );
      this.name = 'LockedError';
      this.holder = holder;
    }
  }

  // Verbindet den Speicher mit den Befehlen der Desktop-App.
  function desktopBackend(invoke) {
    const bytes = data => (data instanceof ArrayBuffer ? new Uint8Array(data) : Uint8Array.from(data));
    return {
      inspect: path => invoke('folder_inspect', {path}),
      open: (path, create) => invoke('folder_open', {path, create}),
      close: () => invoke('folder_close'),
      scan: () => invoke('folder_scan'),
      read: async path => bytes(await invoke('folder_read', {path})),
      write: (path, data) => invoke('folder_write', data, {headers: {'x-path': encodeURIComponent(path)}}),
      createNew: (path, text) => invoke('folder_create_new', {path, text}),
      makeDirectory: path => invoke('folder_make_directory', {path}),
      rename: (from, to) => invoke('folder_rename', {from, to}),
      copy: (from, to) => invoke('folder_copy', {from, to}),
      discard: path => invoke('folder_discard', {path}),
      lockAge: path => invoke('folder_lock_age', {path}),
      trash: (path, label) => invoke('folder_trash', {path, label})
    };
  }

  // Name für Dateien und Verzeichnisse, der auch unter Windows gültig und kurz genug ist.
  function safeName(name, fallback) {
    const clean = value => value.replace(/^[\s._]+/, '').replace(/[\s.]+$/, '');
    const short = [
      ...clean(
        String(name || '')
          .normalize('NFC')
          .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
          .replace(/\s+/g, ' ')
      )
    ]
      .slice(0, 60)
      .join('');
    const result = clean(short) || fallback;
    return /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(result) ? `${result}_` : result;
  }
  const parentOf = path => path.split('/').slice(0, -1).join('/'),
    lastOf = path => path.split('/').at(-1),
    inside = (directory, name) => (directory ? `${directory}/${name}` : name);
  const two = value => String(value).padStart(2, '0'),
    dayOf = date => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
    fileTime = time => {
      const date = new Date(time);
      return `${dayOf(date)}_${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;
    };
  const AUTOMATIC = 'auto',
    SNAPSHOT_FILE = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})(\d{2})_([^_]*)(?:_(.+))?\.rohrrunner$/i;
  const stamp = time => new Date(time).toLocaleString('de-DE', {dateStyle: 'short', timeStyle: 'short'});
  // Grundrisse stehen als Base64-Text in den Dateien, wie in exportierten Projektdateien.
  const planText = data => {
      const bytes = new Uint8Array(data);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return root.btoa(binary);
    },
    planBytes = text => Uint8Array.from(root.atob(text), char => char.charCodeAt(0)).buffer;
  /* Eingebetteter Grundriss einer gelesenen Datei. pdfEingebettet nennt den Plan, zu dem er gehört: Ältere Versionen
     übernehmen beide Felder unverändert, auch wenn dort inzwischen ein anderer Plan geladen wurde. */
  const embeddedIn = record =>
    typeof record?.pdfBase64 === 'string' &&
    record.pdfBase64 &&
    (!record.pdfEingebettet || record.pdfEingebettet === record.pdfKey)
      ? record.pdfBase64
      : null;
  function withPlan({pdfBase64, pdfEingebettet, ...record}, text) {
    return text ? {...record, pdfEingebettet: record.pdfKey, pdfBase64: text} : record;
  }
  const content = record =>
    JSON.stringify([record.nodes, record.edges, record.settings, record.calibration, record.name]);

  /* backend: Dateizugriff (siehe desktopBackend), summarize: Kopfdaten eines Rohrnetzes für die Übersicht,
     person: Bearbeiter dieser Installation für Sperren und Sicherungsstände, session: Kennung dieses Fensters. */
  function create(
    files,
    {
      summarize = () => null,
      person = () => null,
      now = () => Date.now(),
      uuid = () => root.crypto.randomUUID(),
      session = uuid(),
      limit = name => LIMIT_MS[name] || LIMIT_DEFAULT_MS,
      wait = ms => new Promise(resolve => root.setTimeout(resolve, ms))
    } = {}
  ) {
    // Die Desktop-App meldet Fehler als Text; der Rest der Anwendung erwartet Error-Objekte.
    const backend = Object.fromEntries(
      Object.entries(files)
        .filter(([, run]) => typeof run === 'function')
        .map(([name, run]) => [
          name,
          async (...values) => {
            let timer = 0;
            try {
              return await Promise.race([
                run(...values),
                new Promise((resolve, reject) => {
                  timer = root.setTimeout(() => reject(new Error('Der Projektordner antwortet nicht.')), limit(name));
                })
              ]);
            } catch (error) {
              throw error instanceof Error ? error : new Error(String(error));
            } finally {
              root.clearTimeout(timer);
            }
          }
        ])
    );
    let index = null,
      // Zählt Änderungen am Aufbau des Ordners; ein älteres Verzeichnis wird vor der nächsten Nutzung neu gelesen.
      layout = 0,
      indexed = -1;
    const outdated = () => {
      layout++;
    };
    // Begonnene Anlagen und Grundrisse; ein neuer Versuch nach einem Abbruch verwendet denselben Namen.
    const started = new Map();
    // Zuletzt gelesener oder geschriebener Inhalt je Rohrnetz; erspart beim Speichern das erneute Lesen.
    const contents = new Map();
    // Zuletzt verwendete Grundrisse als Text; mehr als zwei zu halten, würde nur Speicher kosten.
    const planTexts = new Map();
    function keepPlanText(key, text) {
      if (!key || !text) return;
      planTexts.delete(key);
      planTexts.set(key, text);
      if (planTexts.size > 2) planTexts.delete(planTexts.keys().next().value);
    }
    /* Text des Grundrisses zum Einbetten. stored ist eine schon gelesene Datei, file die bisherige Datei der Anlage.
       Ist er nirgends lesbar, wird ohne ihn gespeichert: Das Rohrnetz geht vor, der nächste Speichervorgang holt es nach. */
    async function planFor(key, {pdfBytes = null, stored = null, file = ''} = {}) {
      if (!key) return null;
      let text = pdfBytes ? planText(pdfBytes) : planTexts.get(key) || (stored?.pdfKey === key && embeddedIn(stored));
      if (!text && index.plans.has(key))
        text = await backend.read(index.plans.get(key)).then(
          data => (data.length ? planText(data) : null),
          () => null
        );
      if (!text && file) {
        const previous = await readJson(file).catch(() => null);
        text = previous?.pdfKey === key ? embeddedIn(previous) : null;
      }
      if (!text) console.warn('Der Grundriss ließ sich nicht einbetten.', key);
      keepPlanText(key, text);
      return text || null;
    }
    const encode = value => new TextEncoder().encode(JSON.stringify(value, null, 2)),
      readText = async path => new TextDecoder().decode(await backend.read(path)),
      readJson = async path => {
        let text = await readText(path);
        // Eine gerade erst angelegte Datei ist für einen Moment leer.
        for (let attempt = 0; !text.trim() && attempt < 5; attempt++) {
          await wait(60);
          text = await readText(path);
        }
        try {
          return JSON.parse(text);
        } catch {
          throw new Error(`Die Datei „${lastOf(path)}“ ist beschädigt.`);
        }
      },
      writeJson = (path, value) => backend.write(path, encode(value));

    async function breakLock(path, seen) {
      // Erst beiseitelegen, dann vergleichen: So entfernt niemand die eben erneuerte Sperre eines anderen.
      const aside = inside(parentOf(path), `${uuid()}.sperre.json`);
      try {
        await backend.rename(path, aside);
      } catch {
        return;
      }
      const found = await readText(aside);
      if (found !== seen) await backend.createNew(path, found);
      await backend.discard(aside);
    }
    async function withLock(path, action) {
      const started = now(),
        text = JSON.stringify({kennung: uuid(), wer: person()?.name || '', seit: new Date(started).toISOString()});
      while (!(await backend.createNew(path, text))) {
        const age = await backend.lockAge(path);
        if (age !== null && age > LOCK_STALE_S) {
          let seen = '';
          try {
            seen = await readText(path);
          } catch {}
          await breakLock(path, seen);
          continue;
        }
        if (now() - started > LOCK_WAIT_MS)
          throw new Error('Ein anderer Arbeitsplatz speichert gerade. Bitte gleich noch einmal versuchen.');
        await wait(40 + Math.random() * 120);
      }
      const lock = {path};
      // Mit eingebettetem Grundriss kann das Schreiben über eine langsame Verbindung länger dauern, als eine
      // verlassene Sperre gilt. Erneuert wird nur die eigene.
      let renewal = null;
      const timer = root.setInterval(() => {
        renewal ??= readText(lock.path)
          .then(found => found === text && backend.write(lock.path, new TextEncoder().encode(text)))
          .catch(() => {})
          .finally(() => {
            renewal = null;
          });
      }, LOCK_RENEW_MS);
      try {
        return await action(lock);
      } finally {
        root.clearInterval(timer);
        // Eine noch laufende Erneuerung würde die Sperre nach dem Entfernen wieder anlegen.
        await renewal;
        try {
          await backend.discard(lock.path);
        } catch {}
      }
    }

    // Legt ein Verzeichnis mit freiem Namen an; Groß- und Kleinschreibung entscheidet der Server.
    async function newDirectory(parent, name) {
      for (let number = 1; number < 1000; number++) {
        const path = inside(parent, number === 1 ? name : `${name} (${number})`);
        if (await backend.makeDirectory(path)) return path;
      }
      throw new Error('Im Projektordner ist kein freier Name mehr verfügbar.');
    }
    // Verschiebt ein Verzeichnis unter den gewünschten oder den nächsten freien Namen.
    async function moveDirectory(from, parent, name) {
      if (from === inside(parent, name)) return from;
      const taken = new Set(directories().map(path => path.toLowerCase()));
      for (let number = 1; number < 1000; number++) {
        const path = inside(parent, number === 1 ? name : `${name} (${number})`);
        if (path === from) return from;
        // Nur andere Schreibweise desselben Namens: unter Windows derselbe Eintrag.
        if (taken.has(path.toLowerCase()) && path.toLowerCase() !== from.toLowerCase()) continue;
        await backend.rename(from, path);
        return path;
      }
      throw new Error('Im Projektordner ist kein freier Name mehr verfügbar.');
    }
    // Der sprechende Name ist nur eine Hilfe im Explorer; ist das Verzeichnis gerade in Benutzung, bleibt der alte.
    async function renameDirectory(from, name) {
      try {
        return await moveDirectory(from, parentOf(from), name);
      } catch {
        return from;
      }
    }
    const directories = () =>
      [...index.customers.values(), ...index.projects.values(), ...index.plants.values()].map(item => item.dir);

    /* Baut das Verzeichnis des Bestands neu auf. Maßgeblich für die Zuordnung ist die Lage im Ordner, damit auch im
       Explorer verschobene Projekte richtig erscheinen. */
    async function scan() {
      const seen = layout;
      await assertFolder();
      const {entries, problems, now: serverTime} = await backend.scan(),
        next = {
          customers: new Map(),
          projects: new Map(),
          plants: new Map(),
          snapshots: new Map(),
          plans: new Map(),
          problems: [...problems]
        },
        byDirectory = new Map(),
        files = new Set(entries.map(entry => entry.path)),
        parsed = new Map(),
        locks = new Map();
      for (const entry of entries)
        if (lastOf(entry.path) === EDIT_LOCK)
          locks.set(
            parentOf(entry.path),
            holderFrom(entry.text, ((serverTime ?? entry.modified) - entry.modified) / 1000)
          );
        else if (typeof entry.text === 'string')
          try {
            const value = JSON.parse(entry.text);
            if (typeof value?.id !== 'string' || !value.id) throw new Error('ID fehlt');
            parsed.set(entry.path, value);
          } catch {
            next.problems.push(entry.path);
          }
      const add = (map, path, extra) => {
        const value = parsed.get(path),
          dir = parentOf(path);
        // Eine im Explorer kopierte Anlage trägt dieselbe ID; das Original bleibt gültig.
        if (map.has(value.id)) {
          next.problems.push(path);
          return;
        }
        const item = {value, dir, ...extra};
        map.set(value.id, item);
        byDirectory.set(dir, item);
      };
      const named = (name, depth) =>
        [...parsed.keys()].filter(path => lastOf(path) === name && path.split('/').length === depth);
      for (const path of named('kunde.json', 2)) add(next.customers, path, {});
      for (const path of named('projekt.json', 3))
        add(next.projects, path, {customerId: byDirectory.get(parentOf(parentOf(path)))?.value.id || null});
      const plantPaths = [
        ...named('anlage.json', 4),
        ...named('anlage.json', 3).filter(path => path.startsWith(`${LOOSE}/`))
      ];
      // Rohrnetze ohne lesbare Kopfdaten: aus der maßgeblichen Datei neu erzeugen.
      for (const {path} of entries) {
        const parts = path.split('/'),
          dir = parentOf(path),
          isPlant = parts.length === (parts[0] === LOOSE ? 3 : 4) && ![SNAPSHOTS, PLANS].includes(lastOf(dir));
        if (!isPlant || !path.toLowerCase().endsWith(EXTENSION) || plantPaths.includes(`${dir}/anlage.json`)) continue;
        try {
          const record = await readJson(path);
          if (typeof record.id !== 'string' || !Array.isArray(record.nodes)) throw new Error('Kein Rohrnetz');
          const header = headerOf(record, lastOf(path));
          await writeJson(`${dir}/anlage.json`, header);
          parsed.set(`${dir}/anlage.json`, header);
          plantPaths.push(`${dir}/anlage.json`);
          next.problems = next.problems.filter(item => item !== `${dir}/anlage.json`);
        } catch {
          next.problems.push(path);
        }
      }
      for (const path of plantPaths)
        add(next.plants, path, {
          projectId: byDirectory.get(parentOf(parentOf(path)))?.value.id || null,
          lock: locks.get(parentOf(path)) || null
        });
      for (const item of next.plants.values()) {
        const {value, dir} = item;
        if (!files.has(`${dir}/${value.datei}`))
          value.datei =
            [...files]
              .find(path => parentOf(path) === dir && path.toLowerCase().endsWith(EXTENSION))
              ?.slice(dir.length + 1) || value.datei;
        const plan = value.pdfFile && `${parentOf(dir)}/${PLANS}/${value.pdfFile}`;
        if (value.pdfKey && files.has(plan)) next.plans.set(value.pdfKey, plan);
      }
      for (const path of files) {
        if (lastOf(parentOf(path)) !== SNAPSHOTS) continue;
        const plant = byDirectory.get(parentOf(parentOf(path))),
          found = lastOf(path).match(SNAPSHOT_FILE);
        if (!plant || !next.plants.has(plant.value.id)) continue;
        const time = found ? new Date(found[1], found[2] - 1, found[3], found[4], found[5], found[6]).getTime() : 0,
          label = found ? found[8] || '' : lastOf(path).slice(0, -EXTENSION.length),
          automatic = label === AUTOMATIC,
          id = `stand/${plant.value.id}/${lastOf(path)}`;
        next.snapshots.set(id, {
          id,
          path,
          plantId: plant.value.id,
          automatic,
          time,
          name:
            label && !automatic
              ? label
              : `${plant.value.name || 'Projekt'} · ${automatic ? 'Automatisch' : 'Stand'} ${stamp(time)}`
        });
      }
      index = next;
      indexed = seen;
      return next;
    }
    const known = async () => (index && indexed === layout ? index : scan());
    async function assertVersion() {
      if (!((await readJson(MARKER)).version <= FORMAT))
        throw new Error(
          'Der Projektordner stammt aus einer neueren RohrRunner-Version. Bitte RohrRunner aktualisieren.'
        );
    }
    // Unterscheidet einen leeren Bestand von einem Ordner, der gerade nicht erreichbar ist.
    async function assertFolder() {
      try {
        await readText(MARKER);
      } catch (error) {
        throw new Error(
          /nicht gefunden/.test(error.message) ? 'Der Projektordner ist nicht erreichbar.' : error.message
        );
      }
    }
    // Findet einen Eintrag auch dann, wenn sein Verzeichnis seit dem letzten Lesen umbenannt wurde.
    async function locate(kind, file, id) {
      const item = (await known())[kind].get(id);
      if (item)
        try {
          const value = await readJson(`${item.dir}/${file}`);
          if (value.id === id) return Object.assign(item, {value});
        } catch {}
      return (await scan())[kind].get(id) || null;
    }
    const findCustomer = id => locate('customers', 'kunde.json', id),
      findProject = id => locate('projects', 'projekt.json', id),
      findPlant = id => locate('plants', 'anlage.json', id);

    const customerOf = ({value}) => ({...value}),
      projectOf = ({value, customerId}) => ({...value, customerId: customerId || value.customerId}),
      plantOf = ({value, projectId, lock}) => ({...value, projectId, ...(lock && {lock})});
    const snapshotOf = ({id, name, plantId, automatic, time}) => ({
      id,
      name,
      snapshotOf: plantId,
      ...(automatic && {automaticSnapshotAt: time}),
      updatedAt: time
    });
    function headerOf(record, datei) {
      const {id, sourceId, name, bearbeiter, changedBy, pdfName, pdfKey, pdfFile, revision, updatedAt} = record;
      return {
        version: FORMAT,
        id,
        sourceId,
        name,
        datei,
        bearbeiter: bearbeiter || null,
        changedBy: changedBy || null,
        pdfName: pdfName || '',
        pdfKey: pdfKey || null,
        pdfFile: pdfFile || null,
        pdfEingebettet: Boolean(embeddedIn(record)),
        revision: revision || 1,
        updatedAt: updatedAt || 0,
        // Kennzeichnet den Speichervorgang, aus dem dieser Stand stammt.
        vorgang: record.vorgang || null,
        summary: record.nodes ? summarize(record) : record.summary || null
      };
    }

    // Legt den Grundriss einmal je Projekt ab; mehrere Anlagen verweisen über denselben Schlüssel darauf.
    async function placePlan(record, directory, pdfBytes) {
      if (!record.pdfKey) return null;
      const plans = `${directory}/${PLANS}`,
        source = index.plans.get(record.pdfKey);
      if (source && parentOf(source) === plans) return lastOf(source);
      if (!pdfBytes && !source) return null;
      await backend.makeDirectory(plans);
      const place = `${plans} ${record.pdfKey}`,
        base = safeName(String(record.pdfName || '').replace(/\.pdf$/i, ''), 'Grundriss');
      for (let number = 1; number < 1000; number++) {
        const path = `${plans}/${number === 1 ? base : `${base} (${number})`}.pdf`;
        // Der leere Platzhalter reserviert den Namen, bevor der Inhalt folgt.
        if (started.get(place) !== path && !(await backend.createNew(path, ''))) continue;
        started.set(place, path);
        if (pdfBytes) await backend.write(path, new Uint8Array(pdfBytes));
        else await backend.copy(source, path);
        index.plans.set(record.pdfKey, path);
        return lastOf(path);
      }
      throw new Error('Für den Grundriss ist kein freier Name mehr verfügbar.');
    }
    async function plantDirectory(projectId) {
      if (projectId) {
        const project = await findProject(projectId);
        if (!project)
          throw Object.assign(new ConflictError(), {
            removed: true,
            message: 'Das Projekt wurde im Projektordner nicht gefunden.'
          });
        return project.dir;
      }
      await backend.makeDirectory(LOOSE);
      return LOOSE;
    }
    const lockOf = plant => `${plant.dir}/anlage.sperre.json`,
      editLock = plant => `${plant.dir}/${EDIT_LOCK}`;

    // Angaben einer Bearbeitungssperre. Eine unlesbare gilt bis zu ihrem Ablauf als fremde Sperre.
    function holderFrom(text, age) {
      let value = null;
      try {
        value = JSON.parse(text);
      } catch {}
      const own = value?.kennung === session;
      return {
        id: value?.wer?.id || null,
        name: value?.wer?.name || '',
        kuerzel: value?.wer?.kuerzel || '',
        since: Date.parse(value?.seit) || 0,
        own,
        me: !own && Boolean(value?.wer?.id) && value.wer.id === person()?.id,
        stale: age > EDIT_STALE_S
      };
    }
    // Wer die Anlage geöffnet hat; null, wenn sie frei ist. Das Alter gilt nach der Uhr des Servers.
    async function holderOf(plant) {
      const path = editLock(plant),
        age = await backend.lockAge(path);
      if (age === null) return null;
      try {
        return holderFrom(await readText(path), age);
      } catch (error) {
        if ((await backend.lockAge(path)) === null) return null;
        throw error;
      }
    }
    const writeHolder = (plant, since = now()) => {
      const {id, name, kuerzel} = person() || {};
      return writeJson(editLock(plant), {
        kennung: session,
        wer: {id, name, kuerzel},
        seit: new Date(since).toISOString()
      });
    };
    // Lässt eine Änderung nur zu, wenn niemand anderes die Anlage geöffnet hat; läuft unter der kurzen Sperre.
    async function assertFree(plant) {
      const holder = await holderOf(plant);
      if (holder && !holder.own && !holder.stale) throw new LockedError(holder);
      return holder;
    }

    // Hält vor einer Änderung den bisherigen Stand fest, höchstens alle 15 Minuten.
    async function keepPrevious(plant, header) {
      const automatic = [...index.snapshots.values()]
          .filter(item => item.plantId === header.id && item.automatic)
          .sort((a, b) => a.time - b.time),
        time = now();
      if (time - (automatic.at(-1)?.time || header.updatedAt || 0) < SNAPSHOT_INTERVAL_MS) return;
      const item = await writeSnapshot(plant, header, time, AUTOMATIC, path => copyState(plant, header, path));
      automatic.push(item);
      for (const stale of automatic.slice(0, Math.max(0, automatic.length - SNAPSHOT_LIMIT))) {
        index.snapshots.delete(stale.id);
        await backend.discard(stale.path);
      }
    }
    // Kopiert den gespeicherten Stand; fehlt darin der Grundriss noch, wird er dabei eingebettet.
    async function copyState(plant, header, path) {
      const file = `${plant.dir}/${header.datei}`,
        text = header.pdfKey && !header.pdfEingebettet ? await planFor(header.pdfKey) : null;
      if (text) await writeJson(path, withPlan(await readJson(file), text));
      else await backend.copy(file, path);
    }
    async function writeSnapshot(plant, header, time, label, write) {
      const directory = `${plant.dir}/${SNAPSHOTS}`;
      await backend.makeDirectory(directory);
      const name = `${fileTime(time)}_${safeName(person()?.kuerzel, '')}${label ? `_${label}` : ''}${EXTENSION}`,
        path = `${directory}/${name}`,
        id = `stand/${header.id}/${name}`,
        item = {id, path, plantId: header.id, automatic: label === AUTOMATIC, time, name: label || ''};
      await write(path);
      index.snapshots.set(id, item);
      return item;
    }
    async function previousContent(plant, header) {
      const cached = contents.get(header.id);
      if (cached?.revision === header.revision) return cached;
      const record = await readJson(`${plant.dir}/${header.datei}`),
        entry = {revision: header.revision, text: content(record)};
      contents.set(header.id, entry);
      return entry;
    }
    async function writePlant(plant, record, datei) {
      const {pdfBytes, projectId, ...saved} = record,
        header = headerOf(record, datei);
      await writeJson(`${plant.dir}/${datei}`, {...saved, version: 1});
      await writeJson(`${plant.dir}/anlage.json`, header);
      plant.value = header;
      contents.set(header.id, {revision: header.revision, text: content(saved)});
    }

    /* revision: zuletzt bekannter Stand; undefined überschreibt ohne Prüfung. attempt kennzeichnet alle Versuche, eine
       Änderung auf diesen Stand zu speichern: Bricht die Verbindung nach dem Schreiben ab, erkennt der nächste
       Versuch den eigenen Stand wieder. hold setzt die Bearbeitungssperre, falls sie fehlt. */
    async function save(record, {pdfBytes = null, revision, changedBy = null, attempt = null, hold = false} = {}) {
      if (record.id.startsWith('stand/')) return saveSnapshot(record, revision, pdfBytes);
      let plant = await findPlant(record.id);
      const fresh = !plant;
      if (fresh && revision !== undefined) throw Object.assign(new ConflictError(), {removed: true});
      if (fresh) {
        plant = started.get(record.id);
        // Ein abgebrochener erster Versuch hat das Verzeichnis schon angelegt.
        if (plant)
          try {
            await backend.makeDirectory(plant.dir);
          } catch {
            plant = null;
          }
        if (!plant) {
          const parent = await plantDirectory(record.projectId),
            name = safeName(record.name, 'Rohrnetz'),
            dir = await newDirectory(parent, name);
          plant = {
            dir,
            projectId: record.projectId || null,
            value: {id: record.id, datei: `${name}${EXTENSION}`, revision: 0}
          };
          started.set(record.id, plant);
        }
      }
      // Große Pläne außerhalb der Sperre schreiben und umwandeln, damit sie kurz bleibt.
      const pdfFile = await placePlan(record, parentOf(plant.dir), pdfBytes),
        text =
          pdfFile && (await planFor(record.pdfKey, {pdfBytes, file: fresh ? '' : `${plant.dir}/${plant.value.datei}`}));
      return withLock(lockOf(plant), async () => {
        const header = fresh ? plant.value : await readJson(`${plant.dir}/anlage.json`),
          holder = await assertFree(plant),
          ownAttempt = Boolean(attempt) && header.vorgang === attempt;
        if (!fresh && revision !== undefined && header.revision !== revision && !ownAttempt) throw new ConflictError();
        const previous = fresh ? null : await previousContent(plant, header),
          sameContent = previous?.text === content(record),
          same = sameContent && (header.pdfKey || null) === (record.pdfKey || null);
        if (previous && !sameContent) await keepPrevious(plant, header);
        const next = withPlan(
          {
            ...record,
            pdfFile,
            pdfKey: pdfFile ? record.pdfKey : null,
            changedBy: same ? header.changedBy || null : changedBy,
            vorgang: attempt,
            revision: header.revision + 1,
            updatedAt: now()
          },
          text
        );
        if (hold && !holder?.own) await writeHolder(plant);
        await writePlant(plant, next, header.datei);
        index.plants.set(record.id, plant);
        started.delete(record.id);
        // Die eigene Sperre aus einem abgestürzten Fenster hat ausgedient, sobald dessen Änderungen übertragen sind.
        if (!hold && holder?.me) await backend.discard(editLock(plant)).catch(() => {});
        return next.revision;
      });
    }
    async function saveSnapshot(record, revision, pdfBytes) {
      const item = (await known()).snapshots.get(record.id),
        plant = item && (await findPlant(item.plantId));
      if (!plant) throw new Error('Der Sicherungsstand wurde nicht gefunden.');
      return withLock(lockOf(plant), async () => {
        const path = `${plant.dir}/${SNAPSHOTS}/${lastOf(item.path)}`,
          previous = await readJson(path);
        if (revision !== undefined && (previous.revision || 1) !== revision) throw new ConflictError();
        const next = (previous.revision || 1) + 1,
          {pdfBytes: skipped, projectId, snapshotOf: original, automaticSnapshotAt, ...saved} = record;
        await writeJson(
          path,
          withPlan(
            {...saved, id: item.plantId, pdfFile: previous.pdfFile, revision: next, updatedAt: now()},
            await planFor(record.pdfKey, {pdfBytes, stored: previous})
          )
        );
        return next;
      });
    }

    async function get(id) {
      const snapshot = (await known()).snapshots.get(id),
        plant = await findPlant(snapshot ? snapshot.plantId : id);
      if (!plant) return null;
      const header = plant.value,
        path = snapshot ? `${plant.dir}/${SNAPSHOTS}/${lastOf(snapshot.path)}` : `${plant.dir}/${header.datei}`,
        record = await readJson(path);
      if (!snapshot) {
        // Nach einem Abbruch zwischen beiden Dateien gilt das Rohrnetz; die Kopfdaten ziehen nach.
        if (record.revision !== header.revision) {
          const repaired = headerOf(record, header.datei);
          await writeJson(`${plant.dir}/anlage.json`, repaired);
          plant.value = repaired;
        }
        contents.set(id, {revision: record.revision, text: content(record)});
      }
      const {vorgang, pdfBase64, pdfEingebettet, ...saved} = record;
      let pdfBytes = null;
      const embedded = embeddedIn(record);
      if (embedded)
        try {
          pdfBytes = planBytes(embedded);
          keepPlanText(record.pdfKey, embedded);
        } catch (error) {
          console.warn('Der eingebettete Grundriss ist beschädigt.', error);
        }
      const plan =
        !pdfBytes &&
        record.pdfKey &&
        (index.plans.get(record.pdfKey) || (record.pdfFile && `${parentOf(plant.dir)}/${PLANS}/${record.pdfFile}`));
      if (plan)
        try {
          pdfBytes = (await backend.read(plan)).slice().buffer;
        } catch {
          throw new Error(`Der Grundriss „${lastOf(plan)}“ fehlt im Projektordner.`);
        }
      return {
        ...saved,
        ...(snapshot && {...snapshotOf(snapshot), revision: record.revision || 1}),
        projectId: plant.projectId,
        pdfBytes
      };
    }

    // Ändert ein Rohrnetz unter Sperre, etwa Name oder Projekt; change erhält das vollständige Rohrnetz.
    async function modify(id, change) {
      const plant = await findPlant(id);
      if (!plant) throw new Error('Rohrnetz wurde nicht gefunden.');
      return withLock(lockOf(plant), async lock => {
        await assertFree(plant);
        const header = await readJson(`${plant.dir}/anlage.json`),
          record = await readJson(`${plant.dir}/${header.datei}`),
          // Eine von Hand abgelegte Projektdatei nennt keinen Planschlüssel und behält ihren Grundriss trotzdem.
          text = record.pdfKey ? await planFor(record.pdfKey, {stored: record}) : embeddedIn(record),
          next = withPlan(
            {
              ...(await change(record, plant, lock)),
              vorgang: null,
              revision: header.revision + 1,
              updatedAt: now()
            },
            text
          );
        await writePlant(plant, next, header.datei);
        return next.revision;
      });
    }

    return {
      shared: true,
      // Über das Netz lohnt es sich, schnelle Folgen von Änderungen zusammenzufassen.
      saveDelay: 1200,
      // Mit Grundriss geht bei jedem Speichern auch der Plan über das Netz. Lokal gesichert ist die Änderung sofort.
      planSaveDelay: 4000,
      async connect(path, {create: fresh = false} = {}) {
        await backend.open(path, fresh);
        index = null;
        contents.clear();
        started.clear();
        // Ist ein Netzlaufwerk nicht eingehängt, liegt dort oft ein leerer Ordner. In ihm darf kein neuer Bestand
        // entstehen.
        if (!fresh) {
          await assertFolder();
          await assertVersion();
        }
        const text = JSON.stringify(
          {art: 'rohrrunner-projektordner', version: FORMAT, erstellt: new Date(now()).toISOString()},
          null,
          2
        );
        // Danach gilt: Fehlt die Bearbeiterliste oder ist sie nicht lesbar, liegt ein Fehler vor. Sie wird nie aus
        // einem gescheiterten Lesevorgang heraus neu angelegt.
        await backend.createNew(PEOPLE, JSON.stringify({version: FORMAT, bearbeiter: []}, null, 2));
        if (!(await backend.createNew(MARKER, text))) await assertVersion();
      },
      disconnect: () => backend.close(),
      async list() {
        const {plants, snapshots} = await scan();
        return [...[...plants.values()].map(plantOf), ...[...snapshots.values()].map(snapshotOf)];
      },
      async inventory() {
        const {customers, projects, plants, snapshots, problems} = await scan();
        return {
          customers: [...customers.values()].map(customerOf),
          projects: [...projects.values()].map(projectOf),
          plants: [...[...plants.values()].map(plantOf), ...[...snapshots.values()].map(snapshotOf)],
          problems
        };
      },
      async assignment(projectId) {
        const project = await findProject(projectId),
          customer = project && (await findCustomer(project.customerId || project.value.customerId));
        return customer ? {project: projectOf(project), customer: customerOf(customer)} : null;
      },
      // Zwei Arbeitsplätze, die denselben Kunden zugleich anlegen, erhalten denselben Eintrag.
      async saveCustomer(value, {revision} = {}) {
        const customer = Model.cleanCustomer(value),
          previous = value.id && (await findCustomer(value.id));
        if (!previous)
          return withLock('kunden.sperre.json', async () => {
            const twin = [...(await scan()).customers.values()].find(
              item => Model.nameKey(item.value.name) === Model.nameKey(customer.name)
            );
            if (twin) return customerOf(twin);
            const dir = await newDirectory('', safeName(customer.name, 'Kunde')),
              saved = {version: FORMAT, ...customer, revision: 1, updatedAt: now()};
            await writeJson(`${dir}/kunde.json`, saved);
            index.customers.set(customer.id, {value: saved, dir});
            return {...saved};
          });
        return withLock(`${previous.dir}/kunde.sperre.json`, async lock => {
          const current = await readJson(`${previous.dir}/kunde.json`);
          if (revision !== undefined && current.revision !== revision) throw new ConflictError();
          const saved = {version: FORMAT, ...customer, revision: current.revision + 1, updatedAt: now()};
          await writeJson(`${previous.dir}/kunde.json`, saved);
          if (current.name !== saved.name) {
            const dir = await renameDirectory(previous.dir, safeName(saved.name, 'Kunde'));
            lock.path = `${dir}/kunde.sperre.json`;
          }
          outdated();
          return saved;
        });
      },
      async saveProject(value, {revision} = {}) {
        const project = Model.cleanProject(value),
          customer = await findCustomer(project.customerId);
        if (!customer) throw new Error('Kunde wurde nicht gefunden.');
        const previous = value.id && (await findProject(value.id)),
          name = safeName(Model.projectTitle(project), 'Projekt');
        if (!previous)
          return withLock(`${customer.dir}/kunde.sperre.json`, async () => {
            const twin = [...(await scan()).projects.values()].find(
              item =>
                item.customerId === project.customerId &&
                Model.nameKey(Model.projectTitle(item.value)) === Model.nameKey(Model.projectTitle(project))
            );
            if (twin) return projectOf(twin);
            const dir = await newDirectory(customer.dir, name),
              saved = {version: FORMAT, ...project, revision: 1, updatedAt: now()};
            await writeJson(`${dir}/projekt.json`, saved);
            index.projects.set(project.id, {value: saved, dir, customerId: project.customerId});
            return {...saved};
          });
        return withLock(`${previous.dir}/projekt.sperre.json`, async lock => {
          const current = await readJson(`${previous.dir}/projekt.json`);
          if (revision !== undefined && current.revision !== revision) throw new ConflictError();
          const saved = {version: FORMAT, ...project, revision: current.revision + 1, updatedAt: now()};
          await writeJson(`${previous.dir}/projekt.json`, saved);
          let dir = previous.dir;
          // Der Wechsel des Kunden muss gelingen; ein neuer Name im Explorer ist nur eine Hilfe.
          if (previous.customerId !== project.customerId) dir = await moveDirectory(dir, customer.dir, name);
          else if (Model.projectTitle(current) !== Model.projectTitle(saved)) dir = await renameDirectory(dir, name);
          lock.path = `${dir}/projekt.sperre.json`;
          outdated();
          return saved;
        });
      },
      async removeProject(id) {
        const {plants, projects} = await scan(),
          project = projects.get(id);
        if ([...plants.values()].some(plant => plant.projectId === id))
          throw new Error('Das Projekt enthält noch Anlagen.');
        if (project) await backend.trash(project.dir, `${dayOf(new Date(now()))} ${lastOf(project.dir)}`);
        outdated();
      },
      async removeCustomer(id) {
        const {customers, projects} = await scan(),
          customer = customers.get(id);
        if ([...projects.values()].some(project => project.customerId === id))
          throw new Error('Der Kunde hat noch Projekte.');
        if (customer) await backend.trash(customer.dir, `${dayOf(new Date(now()))} ${lastOf(customer.dir)}`);
        outdated();
      },
      get,
      save,
      /* Bearbeitungssperre: lock liefert null, wenn dieses Fenster die Anlage bearbeiten darf, sonst den Inhaber. Erneutes
         Aufrufen ist das Lebenszeichen. take übernimmt eine Anlage, deren Inhaber sich nicht mehr meldet oder die
         dieselbe Person an anderer Stelle geöffnet hat. */
      async lock(id, {take = false} = {}) {
        if (id.startsWith('stand/')) return null;
        const plant = await findPlant(id);
        if (!plant) return null;
        return withLock(lockOf(plant), async () => {
          const holder = await holderOf(plant);
          if (holder && !holder.own && !(take && (holder.stale || holder.me))) return holder;
          await writeHolder(plant, holder?.own ? holder.since : now());
          return null;
        });
      },
      async unlock(id) {
        const plant = id.startsWith('stand/') ? null : await findPlant(id);
        if (plant)
          await withLock(lockOf(plant), async () => {
            if ((await holderOf(plant))?.own) await backend.discard(editLock(plant));
          });
      },
      // Stand und Inhaber einer Anlage, die hier nur gelesen wird; null, wenn es sie nicht mehr gibt.
      async status(id) {
        const plant = await findPlant(id);
        return plant && {revision: plant.value.revision, holder: await holderOf(plant)};
      },
      hasPdf: async key => Boolean(key) && (await known()).plans.has(key),
      async rename(id, name, changedBy = null) {
        const snapshot = (await known()).snapshots.get(id);
        if (snapshot) {
          const label = safeName(name, 'Stand'),
            file = lastOf(snapshot.path).replace(/^(\d{4}-\d{2}-\d{2}_\d{6}_[^_]*).*$/, '$1');
          await backend.rename(snapshot.path, `${parentOf(snapshot.path)}/${file}_${label}${EXTENSION}`);
          outdated();
          return 1;
        }
        const revision = await modify(id, record => ({...record, name, changedBy})),
          plant = index.plants.get(id);
        await renameDirectory(plant.dir, safeName(name, 'Rohrnetz'));
        outdated();
        return revision;
      },
      async assign(id, projectId, {name = '', changedBy = null} = {}) {
        const target = await plantDirectory(projectId),
          revision = await modify(id, async (record, plant, lock) => {
            const next = {...record, name: name || record.name},
              // Wurde die abgelegte PDF gelöscht, entsteht sie aus dem eingebetteten Plan neu.
              text = index.plans.has(record.pdfKey) ? null : embeddedIn(record),
              pdfFile = await placePlan(record, target, text && planBytes(text));
            plant.dir = await moveDirectory(plant.dir, target, safeName(next.name, 'Rohrnetz'));
            plant.projectId = projectId;
            lock.path = lockOf(plant);
            return {...next, pdfFile, changedBy: next.name === record.name ? record.changedBy || null : changedBy};
          });
        outdated();
        return revision;
      },
      async snapshot(id) {
        const plant = await findPlant(id);
        if (!plant) throw new Error('Projekt wurde nicht gefunden.');
        await withLock(lockOf(plant), () =>
          writeSnapshot(plant, plant.value, now(), '', path => copyState(plant, plant.value, path))
        );
        outdated();
      },
      // Gelöschtes bleibt im Papierkorb des Projektordners erhalten, samt allen Sicherungsständen.
      async remove(id) {
        const snapshot = (await known()).snapshots.get(id),
          plant = snapshot ? null : await findPlant(id),
          day = dayOf(new Date(now()));
        if (snapshot) await backend.trash(snapshot.path, `${day} ${lastOf(snapshot.path)}`);
        else if (plant) {
          await withLock(lockOf(plant), async () => {
            if (await assertFree(plant)) await backend.discard(editLock(plant));
          });
          await backend.trash(plant.dir, `${day} ${lastOf(plant.dir)}`);
        }
        contents.delete(id);
        outdated();
      },

      // Bearbeiter
      async people() {
        const list = await readPeople();
        return list.map(entry => ({...Model.cleanPerson(entry), aktiv: entry.aktiv !== false}));
      },
      // Trägt den Bearbeiter dieser Installation ein, falls er fehlt, und liefert den gültigen Eintrag.
      ensurePerson: own =>
        changePeople(list => {
          const found =
            list.find(item => item.id === own.id) ||
            list.find(item => Model.nameKey(item.name) === Model.nameKey(own.name));
          if (found) return {entry: found};
          const taken = list.map(item => item.kuerzel),
            kuerzel = taken.includes(own.kuerzel) ? Model.suggestKuerzel(own.name, taken) : own.kuerzel,
            entry = {id: own.id, name: own.name, kuerzel, aktiv: true};
          return {entry, list: [...list, entry]};
        }),
      updatePerson: (id, changes) =>
        changePeople(list => {
          const current = list.find(item => item.id === id),
            entry = {...current, ...changes, id},
            clash = list.find(item => item.id !== id && item.kuerzel === entry.kuerzel),
            twin = list.find(item => item.id !== id && Model.nameKey(item.name) === Model.nameKey(entry.name));
          if (twin) throw new Error(`${twin.name} ist im Projektordner schon erfasst.`);
          if (clash) throw new Error(`Das Kürzel ${entry.kuerzel} gehört schon ${clash.name}.`);
          return {
            entry,
            list: current ? list.map(item => (item === current ? entry : item)) : [...list, {aktiv: true, ...entry}]
          };
        }),

      /* Kopiert den lokalen Bestand in den Ordner. Bereits vorhandene Kunden und Projekte werden verwendet, bereits
         kopierte Rohrnetze übersprungen; der lokale Bestand bleibt unverändert. */
      async importFrom(local, progress = () => {}) {
        const source = await local.inventory(),
          people = await readPeople(),
          staff = value =>
            (value && people.find(item => Model.nameKey(item.name) === Model.nameKey(value.name))) || value || null,
          strip = value => value && {id: value.id, name: value.name, kuerzel: value.kuerzel},
          customerIds = new Map(),
          projectIds = new Map(),
          originals = new Set(source.plants.filter(plant => !plant.snapshotOf).map(plant => plant.id)),
          own = source.plants.filter(plant => !originals.has(plant.snapshotOf)),
          result = {copied: 0, skipped: 0};
        await scan();
        for (const customer of source.customers) {
          const twin = [...index.customers.values()].find(
            item =>
              item.value.id === customer.id || Model.companyKey(item.value.name) === Model.companyKey(customer.name)
          );
          customerIds.set(customer.id, twin ? twin.value.id : (await this.saveCustomer(customer)).id);
        }
        for (const project of source.projects) {
          const customerId = customerIds.get(project.customerId);
          if (!customerId) continue;
          const saved = (await known()).projects.get(project.id);
          projectIds.set(
            project.id,
            saved
              ? project.id
              : (await this.saveProject({...project, customerId, bearbeiter: strip(staff(project.bearbeiter))})).id
          );
        }
        for (const [at, plant] of own.entries()) {
          progress(at, own.length);
          if ((await known()).plants.has(plant.id)) {
            result.skipped++;
            continue;
          }
          const {pdfBytes, revision, snapshotOf: original, automaticSnapshotAt, ...record} = await local.get(plant.id);
          await save(
            {
              ...record,
              projectId: projectIds.get(record.projectId) || null,
              bearbeiter: strip(staff(record.bearbeiter))
            },
            {pdfBytes, changedBy: strip(staff(record.changedBy))}
          );
          const placed = await findPlant(plant.id);
          for (const item of source.plants.filter(entry => entry.snapshotOf === plant.id)) {
            const {
              pdfBytes: ownPlan,
              snapshotOf: from,
              automaticSnapshotAt: at,
              projectId,
              ...stand
            } = await local.get(item.id);
            await writeSnapshot(placed, placed.value, item.updatedAt || now(), at ? AUTOMATIC : '', path =>
              writeJson(
                path,
                withPlan(
                  {...stand, id: plant.id, pdfFile: placed.value.pdfFile, revision: 1},
                  ownPlan && planText(ownPlan)
                )
              )
            );
          }
          result.copied++;
        }
        outdated();
        return result;
      }
    };

    async function readPeople() {
      const data = await readJson(PEOPLE).catch(error => {
        throw new Error(`${error.message} Die Bearbeiterliste „${PEOPLE}“ wurde nicht verändert.`);
      });
      if (!Array.isArray(data?.bearbeiter))
        throw new Error(`Die Bearbeiterliste „${PEOPLE}“ ist beschädigt und wurde nicht verändert.`);
      return data.bearbeiter.filter(entry => Model.cleanPerson(entry));
    }
    // Kurze Sperre, neu einlesen, nur den eigenen Eintrag ändern, in einem Schritt ersetzen.
    async function changePeople(change) {
      return withLock('bearbeiter.sperre.json', async () => {
        const {entry, list} = change(await readPeople());
        if (list) await writeJson(PEOPLE, {version: FORMAT, bearbeiter: list});
        return {...Model.cleanPerson(entry), aktiv: entry.aktiv !== false};
      });
    }
  }
  root.RohrRunnerFolderStore = {create, desktopBackend, safeName, MARKER, LockedError};
})(typeof window !== 'undefined' ? window : globalThis);
