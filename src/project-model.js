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
    cleanCustomer,
    cleanProject,
    tree
  };
})(typeof window !== 'undefined' ? window : globalThis);
