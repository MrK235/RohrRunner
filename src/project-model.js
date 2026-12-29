/* Datenmodell der Projektverwaltung: Kunde → Projekt → Anlage. Eine Anlage enthält genau ein Rohrnetz und ist
   der Datensatz, den der Editor öffnet. Das Modul prüft und ordnet nur; Speichern ist Sache von project-store.js. */
(function (root) {
  'use strict';
  const STATUS = ['In Bearbeitung', 'Zur Prüfung', 'Abgeschlossen'],
    MAX_TEXT = 120,
    MAX_KUERZEL = 4,
    WITHOUT_CUSTOMER = 'Ohne Kunde';
  const text = value => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT) : '');
  const kuerzelText = value => text(value).replace(/\s/g, '').toLocaleUpperCase('de-DE').slice(0, MAX_KUERZEL);
  const nameKey = value => text(value).normalize('NFC').toLocaleLowerCase('de-DE');
  // „kühl“, „kuehl“ und „kuhl“ sollen dasselbe finden; deshalb gibt es jede Angabe in zwei Schreibweisen.
  const UMLAUTS = {ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss'},
    plainChar = char => char.normalize('NFD').replace(/\p{M}/gu, ''),
    FOLDS = [char => UMLAUTS[char] ?? plainChar(char), plainChar],
    letters = value => [...String(value || '').normalize('NFC')],
    foldBoth = value =>
      FOLDS.map(how =>
        letters(value)
          .map(char => how(char.toLowerCase()))
          .join('')
      ),
    matches = (folded, word) => folded.some((value, i) => value.includes(word[i]));
  const byName = (a, b) => a.name.localeCompare(b.name, 'de', {numeric: true});

  // Schlägt aus dem Namen ein freies Kürzel vor: LB, bei Belegung LBR, LBRA, zuletzt mit Ziffer.
  function suggestKuerzel(name, taken = []) {
    const words = text(name).split(' ').filter(Boolean);
    if (!words.length) return '';
    const first = words.length > 1 ? [...words[0]][0] : '',
      last = [...words.at(-1)],
      used = new Set(taken.map(kuerzelText)),
      candidates = [];
    for (
      let length = first ? 1 : Math.min(2, last.length);
      length <= Math.min(last.length, MAX_KUERZEL - first.length);
      length++
    )
      candidates.push(kuerzelText(first + last.slice(0, length).join('')));
    for (let number = 2; number < 100; number++) candidates.push(kuerzelText(first + last[0]) + number);
    return candidates.find(candidate => !used.has(candidate)) || candidates[0];
  }

  // Angaben aus Dateien und Browserspeicher sind nicht vertrauenswürdig; Unbrauchbares wird zu null.
  function cleanPerson(value) {
    if (!value || typeof value !== 'object') return null;
    const id = text(value.id),
      name = text(value.name);
    return id && name ? {id, name, kuerzel: kuerzelText(value.kuerzel) || suggestKuerzel(name)} : null;
  }
  const newId = prefix => `${prefix}-${root.crypto.randomUUID()}`;

  /* Bearbeiter dieser Installation. known merkt sich alle hier verwendeten Namen, damit ein Wechsel zurück
     dieselbe ID ergibt. */
  function cleanProfile(value) {
    const known = [];
    for (const item of Array.isArray(value?.known) ? value.known : []) {
      const person = cleanPerson(item);
      if (person && !known.some(other => other.id === person.id)) known.push(person);
    }
    return {current: known.some(person => person.id === value.current) ? value.current : null, known};
  }
  const currentPerson = profile => profile.known.find(person => person.id === profile.current) || null;
  const personNamed = (profile, name) => profile.known.find(person => nameKey(person.name) === nameKey(name)) || null;

  // rename ändert den aktuellen Eintrag, sonst wird zum genannten Bearbeiter gewechselt oder er wird angelegt.
  function withPerson(profile, {name, kuerzel}, {rename = false} = {}) {
    const wanted = text(name),
      current = currentPerson(profile),
      same = personNamed(profile, wanted),
      target = rename && current ? current : same;
    if (!wanted) throw new Error('Bitte einen Namen eingeben.');
    if (target === current && same && same !== current)
      throw new Error(`${same.name} ist schon erfasst. Zum Wechseln „Bearbeiter wechseln“ wählen.`);
    const others = profile.known.filter(person => person !== target),
      short =
        kuerzelText(kuerzel) ||
        (same && target === same && same.kuerzel) ||
        suggestKuerzel(
          wanted,
          others.map(person => person.kuerzel)
        ),
      clash = others.find(person => person.kuerzel === short);
    if (clash) throw new Error(`Das Kürzel ${short} gehört schon ${clash.name}.`);
    const person = {id: target?.id || newId('b'), name: wanted, kuerzel: short};
    return {
      current: person.id,
      known: target ? profile.known.map(item => (item === target ? person : item)) : [...profile.known, person]
    };
  }

  // Übernimmt den Eintrag des Projektordners für den aktuellen Bearbeiter, auch mit anderer ID oder anderem Kürzel.
  function adoptPerson(profile, entry) {
    const person = cleanPerson(entry);
    if (!person) return profile;
    return {
      current: person.id,
      known: [
        ...profile.known.filter(
          item => item.id !== person.id && item.id !== profile.current && nameKey(item.name) !== nameKey(person.name)
        ),
        person
      ]
    };
  }

  function cleanCustomer(value) {
    const name = text(value?.name);
    if (!name) throw new Error('Der Kunde braucht einen Namen.');
    return {
      id: text(value.id) || newId('k'),
      name,
      number: text(value.number),
      city: text(value.city),
      contact: text(value.contact)
    };
  }
  function cleanProject(value) {
    const name = text(value?.name),
      customerId = text(value?.customerId);
    if (!name) throw new Error('Das Projekt braucht einen Namen.');
    if (!customerId) throw new Error('Das Projekt braucht einen Kunden.');
    return {
      id: text(value.id) || newId('p'),
      name,
      customerId,
      number: text(value.number),
      city: text(value.city),
      status: STATUS.includes(value.status) ? value.status : STATUS[0],
      bearbeiter: cleanPerson(value.bearbeiter)
    };
  }

  // Firmenname ohne Rechtsform, Satzzeichen und Schreibweise: „Müller GmbH & Co. KG“ und „Mueller“ sind gleich.
  const LEGAL_FORMS = new Set([
    'gmbh',
    'mbh',
    'ag',
    'kg',
    'kgaa',
    'ohg',
    'gbr',
    'ug',
    'se',
    'eg',
    'ek',
    'ev',
    'co',
    'und'
  ]);
  function companyKey(name) {
    const words = foldBoth(name)[0]
      .replace(/\./g, '')
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    return words.filter(word => !LEGAL_FORMS.has(word)).join(' ') || words.join(' ');
  }
  // Findet einen Eintrag über seinen Namen oder seine Nummer.
  const findEntry = (entries, value) =>
    text(value)
      ? entries.find(entry => nameKey(entry.name) === nameKey(value)) ||
        entries.find(entry => entry.number && nameKey(entry.number) === nameKey(value)) ||
        null
      : null;
  // Zahl der Einfügungen, Löschungen, Ersetzungen und Buchstabendreher zwischen zwei Wörtern.
  function typos(a, b) {
    const rows = [Array.from({length: b.length + 1}, (_, i) => i)];
    for (let i = 1; i <= a.length; i++) {
      rows.push([i]);
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
          rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
    return rows[a.length][b.length];
  }
  // Dasselbe Wort mit anderer Endung („Bäcker“, „Bäckerei“) oder mit Tippfehler. Kurze Wörter und Zahlen müssen
  // genau stimmen, sonst wären „Halle 3“ und „Halle 4“ ähnlich.
  function sameWord(a, b) {
    if (a === b) return true;
    const shorter = Math.min(a.length, b.length);
    if (shorter < 4 || /\d/.test(a + b)) return false;
    if ((a.startsWith(b) || b.startsWith(a)) && Math.abs(a.length - b.length) <= 3) return true;
    return typos(a, b) <= (shorter < 8 ? 1 : 2);
  }
  // Jedes Wort des kürzeren Namens findet im längeren ein eigenes Gegenstück.
  function sameCompany(a, b) {
    const [few, many] = [a.split(' '), b.split(' ')].sort((x, y) => x.length - y.length),
      rest = [...many];
    return few.every(word => {
      const at = rest.findIndex(other => sameWord(word, other));
      if (at < 0) return false;
      rest.splice(at, 1);
      return true;
    });
  }
  // Ähnliche Einträge für Vorschläge: gleicher Firmenname, dann alle eingegebenen Wörter im Namen, dann
  // abweichende Schreibweisen. Übernommen wird davon nichts von selbst.
  function similarEntries(entries, value, limit = 4) {
    const key = companyKey(value),
      words = text(value).split(' ').filter(Boolean).map(foldBoth);
    if (text(value).length < 2) return [];
    const rank = entry => {
      const own = companyKey(entry.name);
      if (own === key) return 0;
      // „Bäckerei Muster GmbH“ im Plan und „Muster“ im Bestand meinen vermutlich dieselbe Firma.
      if (own.length > 2 && own.split(' ').every(word => key.split(' ').includes(word))) return 1;
      const folded = foldBoth(`${entry.name}\n${entry.number || ''}`);
      if (words.every(word => matches(folded, word))) return 1;
      return key && own && sameCompany(key, own) ? 2 : 3;
    };
    return entries
      .map(entry => ({entry, rank: rank(entry)}))
      .filter(item => item.rank < 3)
      .sort((a, b) => a.rank - b.rank || byName(a.entry, b.entry))
      .slice(0, limit)
      .map(item => item.entry);
  }
  const projectTitle = project => [project.number, project.name].filter(Boolean).join(' ');
  // Name für eine Anlage ohne eigene Bezeichnung.
  function nextPlantName(names) {
    const used = new Set(names.map(nameKey));
    let number = 1;
    while (used.has(nameKey(`Anlage ${number}`))) number++;
    return `Anlage ${number}`;
  }
  // Bearbeiter dieser Installation und alle, die im Bestand vorkommen.
  function peopleOf({projects = [], plants = []}, known = []) {
    const people = new Map(known.map(person => [person.id, person]));
    for (const {bearbeiter} of [...projects, ...plants])
      if (bearbeiter && !people.has(bearbeiter.id)) people.set(bearbeiter.id, bearbeiter);
    return [...people.values()].sort(byName);
  }
  // Kunde und Projekt für Projektdateien. IDs gelten nur im eigenen Bestand, der Kontakt bleibt im Haus.
  const exportAssignment = ({customer, project}) => ({
    customer: {name: customer.name, number: customer.number, city: customer.city},
    project: {name: project.name, number: project.number, city: project.city, status: project.status}
  });
  function readAssignment(value) {
    if (!text(value?.customer?.name) || !text(value?.project?.name)) return null;
    const {id: customerId, contact, ...customer} = cleanCustomer({...value.customer, id: ''}),
      {id, customerId: own, bearbeiter, ...project} = cleanProject({...value.project, id: '', customerId: 'x'});
    return {customer, project};
  }

  /* Ordnet den Bestand nach Kunde und Projekt. Anlagen ohne Projekt stehen je für sich unter „Ohne Kunde“, so
     auch alle Projekte aus früheren Versionen. Fehlt ein Verweisziel, geht nichts verloren: Der Eintrag erscheint
     ebenfalls dort. */
  function tree({customers = [], projects = [], plants = []}) {
    const groups = new Map(customers.map(customer => [customer.id, {customer, name: customer.name, projects: []}])),
      loose = {customer: null, name: WITHOUT_CUSTOMER, projects: []},
      entries = new Map(),
      snapshots = new Map();
    for (const project of projects) {
      const entry = {project, name: project.name, bearbeiter: project.bearbeiter || null, plants: []};
      entries.set(project.id, entry);
      (groups.get(project.customerId) || loose).projects.push(entry);
    }
    const originals = new Set(plants.filter(plant => !plant.snapshotOf).map(plant => plant.id));
    for (const plant of plants) {
      // Sicherungsstände gehören zu ihrer Anlage; ohne diese stehen sie für sich.
      if (originals.has(plant.snapshotOf)) {
        snapshots.set(plant.snapshotOf, [...(snapshots.get(plant.snapshotOf) || []), plant]);
        continue;
      }
      const entry = entries.get(plant.projectId);
      if (entry) entry.plants.push(plant);
      else
        loose.projects.push({
          project: null,
          name: plant.name || 'Unbenanntes Projekt',
          bearbeiter: plant.bearbeiter || null,
          plants: [plant]
        });
    }
    const sorted = [...groups.values()].sort(byName);
    if (loose.projects.length) sorted.push(loose);
    for (const group of sorted) group.projects.sort(byName);
    return {groups: sorted, snapshots};
  }

  root.RohrRunnerModel = {
    STATUS,
    WITHOUT_CUSTOMER,
    suggestKuerzel,
    cleanPerson,
    cleanProfile,
    currentPerson,
    personNamed,
    withPerson,
    adoptPerson,
    cleanCustomer,
    cleanProject,
    FOLDS,
    letters,
    foldBoth,
    matches,
    nameKey,
    companyKey,
    findEntry,
    similarEntries,
    projectTitle,
    nextPlantName,
    peopleOf,
    exportAssignment,
    readAssignment,
    tree
  };
})(typeof window !== 'undefined' ? window : globalThis);
