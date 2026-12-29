/* Projektübersicht: Suche, Gruppierung und Anzeige des Bestands. Die Funktionen bis view() rechnen nur und sind
   ohne Browser prüfbar; create() zeichnet die Oberfläche. Speichern, Öffnen und Exportieren übernimmt app.js. */
(function (root) {
  'use strict';
  const Model = root.RohrRunnerModel;
  const LOOSE_STATUS = 'Nicht zugeordnet',
    STATUS_ORDER = [...Model.STATUS, LOOSE_STATUS],
    DONE = 'Abgeschlossen';
  const {FOLDS, letters, foldBoth, matches} = Model;
  const queryWords = query => query.trim().split(/\s+/).filter(Boolean).map(foldBoth);

  // Zerlegt einen Text in Abschnitte mit und ohne Treffer.
  function mark(text, words) {
    const chars = letters(text),
      hit = chars.map(() => false);
    for (const word of words)
      for (const [i, how] of FOLDS.entries()) {
        const parts = chars.map(char => how(char.toLowerCase())),
          at = parts.join('').indexOf(word[i]);
        if (at < 0) continue;
        let position = 0;
        parts.forEach((part, index) => {
          if (position < at + word[i].length && position + part.length > at) hit[index] = true;
          position += part.length;
        });
        break;
      }
    const segments = [];
    chars.forEach((char, index) => {
      const last = segments.at(-1);
      if (last?.hit === hit[index]) last.text += char;
      else segments.push({text: char, hit: hit[index]});
    });
    return segments;
  }

  const numberFormat = new Intl.NumberFormat('de-DE', {minimumFractionDigits: 1, maximumFractionDigits: 1});
  const count = (value, one, many) => `${value} ${value === 1 ? one : many}`;
  // Kopfdaten einer Anlage aus ihrem Rohrnetz.
  function facts(plant, {mediumLabel, resultState}) {
    // Aus dem gemeinsamen Ordner kommen nur fertige Kopfdaten, lokal das ganze Rohrnetz.
    const terminals = plant.summary
        ? {length: plant.summary.terminals || 0}
        : (plant.nodes || []).filter(node => node.type === 'endpoint'),
      coolingKW = plant.summary
        ? Number(plant.summary.coolingKW) || 0
        : terminals.reduce((sum, node) => sum + (Number(node.coolingKW) || 0), 0),
      medium = mediumLabel(plant.summary || plant.settings || {});
    return {
      medium,
      summary: [
        medium,
        terminals.length ? `${numberFormat.format(coolingKW)} kW` : '',
        terminals.length ? count(terminals.length, 'Kühlstelle', 'Kühlstellen') : 'Noch keine Kühlstellen'
      ]
        .filter(Boolean)
        .join(' · '),
      result: resultState(plant)
    };
  }
  function changedText(time, now = Date.now()) {
    if (!time) return '';
    const date = new Date(time),
      day = value => new Date(value).setHours(0, 0, 0, 0),
      days = Math.round((day(now) - day(time)) / 864e5);
    if (days === 0) return `heute ${date.toLocaleTimeString('de-DE', {hour: '2-digit', minute: '2-digit'})}`;
    return days === 1
      ? 'gestern'
      : date.toLocaleDateString('de-DE', {day: '2-digit', month: '2-digit', year: 'numeric'});
  }

  // Bereitet den Bestand für Suche und Anzeige auf: ein Eintrag je Projekt.
  function index(inventory, helpers) {
    const {groups, snapshots} = Model.tree(inventory),
      entries = [];
    for (const {customer, projects} of groups)
      for (const {project, name, bearbeiter, plants} of projects) {
        const person = bearbeiter && helpers.person(bearbeiter),
          items = plants
            .map(record => ({
              record,
              name: project ? record.name || 'Unbenannte Anlage' : 'Rohrnetz',
              ...facts(record, helpers),
              snapshots: (snapshots.get(record.id) || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
            }))
            .sort((a, b) => a.name.localeCompare(b.name, 'de', {numeric: true})),
          status = customer && project ? project.status : LOOSE_STATUS,
          pdfNames = [...new Set(plants.map(plant => plant.pdfName).filter(Boolean))],
          shown = [
            project?.number,
            name,
            project?.city,
            customer?.name,
            status,
            ...(project ? items.map(item => item.name) : [])
          ],
          // Angaben, die in der Zeile nicht zu sehen sind; ihr Name erklärt den Treffer.
          hidden = [
            ...items.map(item => [`${item.medium}${project ? ` in ${item.name}` : ''}`, item.medium]),
            ...pdfNames.map(pdfName => [`Grundriss ${pdfName}`, pdfName]),
            [`Bearbeiter ${person?.name}`, person && `${person.name} ${person.kuerzel}`],
            [`Kontakt ${customer?.contact}`, customer?.contact],
            [`Kundennummer ${customer?.number}`, customer?.number],
            [`Kunde in ${customer?.city}`, customer?.city],
            ...items.flatMap(item =>
              item.snapshots.map(snapshot => ['Sicherungsstand', `Sicherungsstand ${snapshot.name}`])
            )
          ].filter(([, text]) => text);
        entries.push({
          key: project ? `p:${project.id}` : `a:${plants[0].id}`,
          name,
          number: project?.number || '',
          city: project?.city || '',
          project: customer ? project : null,
          customer: customer && project ? customer : null,
          person,
          status,
          pdfNames,
          plants: items,
          changed: Math.max(0, project?.updatedAt || 0, ...plants.map(plant => plant.updatedAt || 0)),
          visible: foldBoth(shown.filter(Boolean).join('\n')),
          hidden: hidden.map(([label, text]) => ({label, folded: foldBoth(text)}))
        });
      }
    return entries.sort((a, b) => b.changed - a.changed);
  }

  const inFilter = (entry, filter, me) =>
    filter.type === 'customer'
      ? entry.customer?.id === filter.id
      : filter.type === 'person'
        ? entry.person?.id === filter.id
        : filter.type === 'mine'
          ? Boolean(me) && entry.person?.id === me.id
          : filter.type === 'loose'
            ? !entry.customer
            : true;
  const listed = (entry, done) => done || entry.status !== DONE;

  // Wendet Suche, Filter und Gruppierung an. Eine Suche schließt abgeschlossene Projekte immer ein.
  function view(entries, {query = '', filter = {type: 'all'}, group = 'customer', done = false, me = null} = {}) {
    const words = queryWords(query),
      rows = [];
    for (const entry of entries) {
      if (!inFilter(entry, filter, me) || !(words.length || listed(entry, done))) continue;
      const reasons = new Set();
      const found = words.every(word => {
        if (matches(entry.visible, word)) return true;
        const reason = entry.hidden.find(item => matches(item.folded, word));
        if (reason) reasons.add(reason.label);
        return Boolean(reason);
      });
      if (found) rows.push({entry, reasons: [...reasons]});
    }
    const groups = new Map();
    for (const row of rows) {
      const {customer, person, status} = row.entry,
        [key, title] =
          group === 'person'
            ? [person?.id, person?.name || 'Ohne Bearbeiter']
            : group === 'status'
              ? [status, status]
              : [customer?.id, customer?.name || Model.WITHOUT_CUSTOMER];
      if (!groups.has(key))
        groups.set(key, {title, customer: group === 'customer' ? customer : null, last: !key, rows: []});
      groups.get(key).rows.push(row);
    }
    const order = (a, b) =>
      group === 'status'
        ? STATUS_ORDER.indexOf(a.title) - STATUS_ORDER.indexOf(b.title)
        : a.last - b.last || a.title.localeCompare(b.title, 'de', {numeric: true});
    return {
      words,
      groups: [...groups.values()].sort(order),
      projects: rows.length,
      customers: new Set(rows.map(row => row.entry.customer?.id).filter(Boolean)).size
    };
  }
  const plantMatches = (plant, words) =>
    words.some(word => matches(foldBoth(plant.name), word) || matches(foldBoth(plant.medium), word));

  function el(tag, attributes = {}, ...children) {
    const element = root.document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') element.className = value;
      else if (key.startsWith('on')) element[key] = value;
      else element.setAttribute(key, value === true ? '' : value);
    }
    element.append(
      ...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false)
    );
    return element;
  }
  const marked = (text, words) => mark(text, words).map(part => (part.hit ? el('mark', {}, part.text) : part.text));

  /* Verbindet die Übersicht mit der Oberfläche.
     load liefert den Bestand, helpers die Beschriftungen, act führt open, snapshot, export, rename und delete an
     einem Rohrnetz aus, manage die Dialoge zu Kunden und Projekten, recover nennt Auswege nach einem Ladefehler, kept
     die Rohrnetze mit Änderungen, die erst auf diesem Rechner gesichert sind. */
  function create({load, helpers, act, manage, recover, people, me, currentId, kept = () => []}) {
    const $ = id => root.document.getElementById(id),
      state = {query: '', filter: {type: 'all'}, group: 'customer', done: false, selected: null, renaming: null};
    let entries = [],
      customers = [],
      shown = view([]),
      problems = [],
      signature = '',
      loading = 0;

    // Neu gezeichnete Bereiche behalten den Tastaturfokus auf derselben Schaltfläche.
    function redraw(container, children) {
      const focused = container.contains(root.document.activeElement)
        ? root.document.activeElement.dataset.focusKey
        : undefined;
      container.replaceChildren(...children.filter(Boolean));
      if (focused)
        [...container.querySelectorAll('[data-focus-key]')].find(item => item.dataset.focusKey === focused)?.focus();
    }
    const selectedEntry = () => entries.find(entry => entry.key === state.selected) || null;
    const shownEntries = () => shown.groups.flatMap(group => group.rows.map(row => row.entry));

    function navButton(label, filter, amount, short = null) {
      const active = state.filter.type === filter.type && state.filter.id === filter.id;
      return el(
        'button',
        {
          type: 'button',
          class: 'overview-filter',
          'aria-pressed': String(active),
          'data-focus-key': `filter:${filter.type}:${filter.id || ''}`,
          onclick: () => {
            state.filter = filter;
            render();
          }
        },
        short && el('b', {class: 'overview-short', 'aria-hidden': 'true'}, short),
        el('span', {}, label),
        el('small', {}, String(amount))
      );
    }
    function drawFilters() {
      const own = me(),
        amount = filter => entries.filter(entry => listed(entry, state.done) && inFilter(entry, filter, own)).length,
        staff = new Map(people().map(person => [person.id, person]));
      for (const {person} of entries) if (person && !staff.has(person.id)) staff.set(person.id, person);
      const sorted = [...staff.values()].sort((a, b) => a.name.localeCompare(b.name, 'de')),
        button = (label, filter, short) => navButton(label, filter, amount(filter), short),
        section = (title, buttons) =>
          buttons.length > 0 &&
          el('div', {role: 'group', 'aria-label': title}, el('h2', {class: 'eyebrow'}, title), buttons);
      redraw(
        $('overviewFilters'),
        [
          el(
            'div',
            {role: 'group', 'aria-label': 'Ansicht'},
            button('Alle Projekte', {type: 'all'}),
            own && button('Meine Projekte', {type: 'mine'}),
            customers.length > 0 && button(LOOSE_STATUS, {type: 'loose'})
          ),
          section(
            'Kunden',
            customers.map(customer => button(customer.name, {type: 'customer', id: customer.id}))
          ),
          section(
            'Bearbeiter',
            sorted.map(person =>
              button(
                person.id === own?.id ? `${person.name} (Sie)` : person.name,
                {type: 'person', id: person.id},
                person.kuerzel
              )
            )
          )
        ].filter(Boolean)
      );
      $('overviewDoneRow').hidden = !entries.some(entry => entry.status === DONE);
    }

    function row({entry, reasons}) {
      const {words} = shown,
        customer = state.group === 'customer' ? '' : entry.customer?.name || Model.WITHOUT_CUSTOMER,
        sub = [customer, entry.city].filter(Boolean).join(' · '),
        reason = reasons.length ? `Treffer: ${reasons.join(', ')}` : '',
        current = entry.plants.some(plant => plant.record.id === currentId());
      return el(
        'tr',
        {class: entry.key === state.selected ? 'selected' : null},
        el('td', {class: 'overview-number'}, marked(entry.number || '–', words)),
        el(
          'th',
          {scope: 'row'},
          el(
            'button',
            {
              type: 'button',
              class: 'overview-project',
              'aria-current': entry.key === state.selected ? 'true' : null,
              'data-focus-key': `row:${entry.key}`,
              'data-project-key': entry.key,
              onclick: () => select(entry.key, true)
            },
            el('b', {}, marked(entry.name, words)),
            current && el('span', {class: 'overview-current'}, 'Geöffnet'),
            (sub || reason) &&
              el('small', {}, marked(sub, words), sub && reason ? ' · ' : '', reason ? marked(reason, words) : '')
          )
        ),
        el(
          'td',
          {},
          el(
            'div',
            {class: 'overview-plants'},
            entry.plants.map(plant =>
              el(
                'button',
                {
                  type: 'button',
                  class: `overview-plant${words.length && plantMatches(plant, words) ? ' hit' : ''}`,
                  title: `${plant.name} öffnen · ${plant.summary}${lockText(plant.record) && ` · ${lockText(plant.record)}`}`,
                  'data-focus-key': `plant:${plant.record.id}`,
                  onclick: () => act('open', plant.record)
                },
                plant.name,
                lockText(plant.record) &&
                  el(
                    'span',
                    {class: 'overview-busy'},
                    lockIcon(),
                    el('span', {'aria-hidden': 'true'}, plant.record.lock.kuerzel),
                    el('span', {class: 'visually-hidden'}, ` ${lockText(plant.record)}`)
                  )
              )
            )
          )
        ),
        el(
          'td',
          {},
          el(
            'span',
            {class: 'overview-short', title: entry.person?.name || 'Kein Bearbeiter'},
            entry.person?.kuerzel || '–',
            entry.person && el('span', {class: 'visually-hidden'}, ` ${entry.person.name}`)
          )
        ),
        el('td', {}, el('span', {class: 'overview-status', 'data-status': entry.status}, marked(entry.status, words))),
        el('td', {class: 'overview-changed'}, changedText(entry.changed))
      );
    }
    // Hinweis, dass jemand anderes die Anlage geöffnet hat; das eigene Fenster zählt nicht.
    function lockText({lock}) {
      if (!lock || lock.own) return '';
      const since = lock.since ? ` seit ${changedText(lock.since).replace(/^heute /, '')}` : '';
      if (lock.me) return `Von Ihnen an anderer Stelle geöffnet${since}`;
      return `${lock.name || 'Anderer Arbeitsplatz'}${lock.stale ? ' meldet sich nicht mehr, geöffnet' : ' bearbeitet'}${since}`;
    }
    function lockIcon() {
      const icon = root.document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
        use = root.document.createElementNS('http://www.w3.org/2000/svg', 'use');
      icon.setAttribute('class', 'icon');
      icon.setAttribute('aria-hidden', 'true');
      use.setAttribute('href', '#i-lock');
      icon.append(use);
      return icon;
    }
    const keptNotice = () =>
      kept().length > 0 &&
      el(
        'div',
        {class: 'overview-kept'},
        el('b', {}, 'Auf diesem Rechner gesichert, noch nicht im Projektordner'),
        kept().map(entry =>
          el(
            'div',
            {},
            el('span', {}, `${entry.name || 'Rohrnetz'}, geändert ${changedText(entry.savedAt)}`),
            el(
              'button',
              {
                type: 'button',
                class: 'secondary',
                'data-focus-key': `kept:${entry.id}`,
                onclick: () => act('open', entry)
              },
              'Öffnen'
            )
          )
        )
      );
    const link = (label, key, onclick) =>
      el('button', {type: 'button', class: 'overview-link', 'data-focus-key': key, onclick}, label);
    const HEADERS = ['Nummer', 'Projekt', 'Anlagen', 'Bearbeiter', 'Status', 'Geändert'];
    function drawList() {
      const sections = shown.groups.map(group =>
        el(
          'section',
          {class: 'overview-group'},
          el(
            'div',
            {class: 'overview-group-head'},
            el('h2', {}, marked(group.title, shown.words)),
            el(
              'span',
              {},
              [group.customer?.number, group.customer?.city, count(group.rows.length, 'Projekt', 'Projekte')]
                .filter(Boolean)
                .join(' · ')
            ),
            group.customer &&
              el(
                'div',
                {class: 'overview-links'},
                link('Kunde bearbeiten', `customer:${group.customer.id}`, () => manage('customer', group.customer)),
                link('Projekt anlegen', `new:${group.customer.id}`, () => manage('create', {customer: group.customer}))
              )
          ),
          el(
            'table',
            {class: 'overview-table'},
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                HEADERS.map(label => el('th', {scope: 'col'}, el('span', {class: 'visually-hidden'}, label)))
              )
            ),
            el('tbody', {}, group.rows.map(row))
          )
        )
      );
      if (!sections.length)
        sections.push(
          el(
            'div',
            {class: 'overview-empty'},
            el(
              'b',
              {},
              !entries.length
                ? 'Noch keine Projekte.'
                : shown.words.length
                  ? `Kein Projekt passt zu „${state.query.trim()}“.`
                  : 'Hier gibt es noch keine Projekte.'
            ),
            !entries.length
              ? el('p', {}, 'Ein neues Projekt anlegen, einen Grundriss laden oder eine Projektdatei öffnen.')
              : el('button', {type: 'button', class: 'secondary', onclick: reset}, 'Suche und Filter zurücksetzen')
          )
        );
      if (problems.length)
        sections.unshift(
          el(
            'details',
            {class: 'overview-problems'},
            el(
              'summary',
              {},
              `${count(problems.length, 'Datei', 'Dateien')} im Projektordner nicht lesbar oder doppelt`
            ),
            el(
              'ul',
              {},
              problems.map(path => el('li', {}, path))
            )
          )
        );
      redraw($('overviewList'), [keptNotice(), ...sections]);
    }

    const ACTIONS = [
      ['snapshot', 'Stand sichern'],
      ['export', 'Exportieren'],
      ['rename', 'Umbenennen'],
      ['move', 'Verschieben'],
      ['delete', 'Löschen']
    ];
    // Zeile mit Aktionen eines Rohrnetzes oder Sicherungsstands; beim Umbenennen steht dort das Eingabefeld.
    function recordActions(record, isSnapshot) {
      if (state.renaming === record.id) {
        const input = el('input', {
            type: 'text',
            class: 'project-rename',
            'aria-label': 'Neuer Name',
            'data-focus-key': 'rename',
            maxlength: 120
          }),
          stop = () => {
            state.renaming = null;
            drawDetails();
            focusKey(`rename:${record.id}`);
          };
        input.value = record.name || '';
        input.onkeydown = event => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          stop();
        };
        return el(
          'form',
          {
            class: 'overview-rename',
            onsubmit: async event => {
              event.preventDefault();
              if (await act('rename', record, input.value.trim())) {
                state.renaming = null;
                await refresh();
                focusKey(`rename:${record.id}`);
              } else input.focus();
            }
          },
          input,
          el('button', {type: 'submit', class: 'primary'}, 'Speichern'),
          el('button', {type: 'button', class: 'secondary', onclick: stop}, 'Abbrechen')
        );
      }
      return el(
        'div',
        {class: 'overview-actions'},
        ACTIONS.filter(
          ([action]) =>
            !(isSnapshot && ['snapshot', 'move'].includes(action)) && !(action === 'move' && !selectedEntry()?.project)
        ).map(([action, label]) =>
          el(
            'button',
            {
              type: 'button',
              class: 'quiet',
              'data-project-action': action,
              'data-focus-key': `${action}:${record.id}`,
              title: action === 'export' ? 'Nur die .rohrrunner-Projektdatei exportieren' : null,
              onclick: () => {
                if (action === 'move') return manage('assign', {record});
                if (action !== 'rename') return act(action, record);
                state.renaming = record.id;
                drawDetails();
                const input = $('overviewDetails').querySelector('.project-rename');
                input.focus();
                input.select();
              }
            },
            label
          )
        )
      );
    }
    const openButton = (record, main) =>
      el(
        'button',
        {
          type: 'button',
          class: main ? 'primary' : 'secondary',
          'data-project-action': 'open',
          'data-focus-key': `open:${record.id}`,
          onclick: () => act('open', record)
        },
        lockText(record) && !record.lock.stale && !record.lock.me ? 'Ansehen' : 'Öffnen'
      );
    function plantCard({record, name, summary, result, snapshots}) {
      return el(
        'article',
        {class: 'overview-card', 'data-plant': record.id},
        el(
          'div',
          {class: 'overview-card-head'},
          el('div', {}, el('b', {}, name), el('small', {}, summary)),
          openButton(record, true)
        ),
        el('span', {class: 'overview-status', 'data-status': result.state}, result.label),
        lockText(record) && el('span', {class: 'overview-lock'}, lockIcon(), lockText(record)),
        recordActions(record, false),
        snapshots.length > 0 &&
          el(
            'details',
            {
              class: 'overview-snapshots',
              open: snapshots.some(snapshot => snapshot.id === state.renaming || snapshot.id === currentId())
            },
            el('summary', {}, count(snapshots.length, 'Sicherungsstand', 'Sicherungsstände')),
            snapshots.map(snapshot =>
              el(
                'div',
                {class: 'overview-snapshot', 'data-plant': snapshot.id},
                el(
                  'div',
                  {class: 'overview-card-head'},
                  el('div', {}, el('b', {}, snapshot.name || 'Sicherungsstand')),
                  openButton(snapshot, false)
                ),
                recordActions(snapshot, true)
              )
            )
          )
      );
    }
    function drawDetails() {
      const entry = selectedEntry(),
        panel = $('overviewDetails');
      panel.hidden = !entry;
      if (!entry) {
        panel.replaceChildren();
        return;
      }
      const data = [
        ['Standort', entry.city],
        ['Kontakt', entry.customer?.contact],
        ['Bearbeiter', entry.person?.name || 'Nicht angegeben'],
        ['Status', entry.status],
        ['Grundriss', entry.pdfNames.join(', ') || 'Ohne Grundriss'],
        [
          'Geändert',
          entry.changed
            ? new Date(entry.changed).toLocaleString('de-DE', {dateStyle: 'medium', timeStyle: 'short'})
            : ''
        ]
      ].filter(([, value]) => value);
      redraw(panel, [
        el(
          'button',
          {
            type: 'button',
            class: 'icon-only overview-details-close',
            'aria-label': 'Angaben schließen',
            onclick: closeDetails
          },
          '×'
        ),
        el(
          'div',
          {class: 'overview-details-head'},
          entry.number && el('small', {}, entry.number),
          el('h2', {}, entry.name),
          el(
            'span',
            {},
            entry.customer
              ? [entry.customer.name, entry.customer.number].filter(Boolean).join(' · ')
              : 'Noch keinem Kunden zugeordnet'
          )
        ),
        el(
          'dl',
          {},
          data.map(([label, value]) => [el('dt', {}, label), el('dd', {}, value)])
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'secondary',
            'data-focus-key': 'edit',
            onclick: () =>
              entry.project
                ? manage('edit', {project: entry.project})
                : manage('assign', {record: entry.plants[0].record})
          },
          entry.project ? 'Angaben bearbeiten' : 'Kunde zuordnen'
        ),
        el('h3', {class: 'eyebrow'}, entry.plants.length === 1 ? 'Anlage' : 'Anlagen'),
        ...entry.plants.map(plantCard),
        entry.project &&
          el(
            'button',
            {
              type: 'button',
              class: 'overview-add',
              'data-focus-key': 'add',
              onclick: () => manage('plant', {project: entry.project})
            },
            'Anlage hinzufügen'
          ),
        entry.project &&
          !entry.plants.length &&
          el(
            'button',
            {
              type: 'button',
              class: 'secondary',
              'data-focus-key': 'remove',
              onclick: () => manage('remove', {project: entry.project})
            },
            'Leeres Projekt löschen'
          )
      ]);
    }
    const focusKey = key =>
      [...$('overview').querySelectorAll('[data-focus-key]')].find(item => item.dataset.focusKey === key)?.focus();

    function render() {
      shown = view(entries, {...state, me: me()});
      const visible = shownEntries();
      // Es ist immer ein sichtbares Projekt gewählt, zuerst das geöffnete.
      if (!visible.some(entry => entry.key === state.selected))
        state.selected = (
          visible.find(entry => entry.plants.some(plant => plant.record.id === currentId())) || visible[0]
        )?.key;
      const {filter} = state,
        named = {all: 'Alle Projekte', mine: 'Meine Projekte', loose: LOOSE_STATUS}[filter.type];
      $('overviewTitle').textContent =
        named ||
        (filter.type === 'customer'
          ? customers.find(customer => customer.id === filter.id)?.name
          : [...people(), ...entries.map(entry => entry.person)].find(person => person?.id === filter.id)?.name) ||
        'Projekte';
      $('overviewCustomer').hidden = filter.type !== 'customer';
      $('overviewSummary').textContent =
        count(shown.projects, 'Projekt', 'Projekte') +
        (shown.customers ? ` bei ${count(shown.customers, 'Kunden', 'Kunden')}` : '');
      for (const button of $('overviewGroups').children)
        button.setAttribute('aria-pressed', String(button.dataset.group === state.group));
      drawFilters();
      drawList();
      drawDetails();
    }
    function select(key, reveal = false) {
      if (state.selected !== key) state.renaming = null;
      state.selected = key;
      for (const button of $('overviewList').querySelectorAll('.overview-project')) {
        const active = button.dataset.projectKey === key;
        button.closest('tr').classList.toggle('selected', active);
        if (active) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
      }
      drawDetails();
      if (reveal) $('overview').classList.add('details-open');
    }
    function closeDetails() {
      $('overview').classList.remove('details-open');
      focusKey(`row:${state.selected}`);
    }
    function search(query) {
      state.query = query;
      $('overviewSearch').value = query;
      render();
    }
    function reset() {
      state.filter = {type: 'all'};
      search('');
      $('overviewSearch').focus();
    }
    // Liest den Bestand neu; bei schnell aufeinanderfolgenden Aufrufen zählt der letzte.
    // quiet: Unverändertes nicht neu zeichnen, damit regelmäßiges Nachsehen nicht stört.
    async function refresh(selectKey = null, quiet = false) {
      const run = ++loading;
      try {
        const inventory = await load();
        if (run !== loading) return;
        const next = inventory.shared ? JSON.stringify([inventory, kept()]) : '';
        if (quiet && next && next === signature) return;
        signature = next;
        problems = inventory.problems || [];
        customers = [...inventory.customers].sort((a, b) => a.name.localeCompare(b.name, 'de', {numeric: true}));
        entries = index(inventory, helpers);
        if (selectKey) state.selected = selectKey;
        render();
      } catch (error) {
        if (run !== loading) return;
        console.warn(error);
        signature = '';
        entries = [];
        $('overviewDetails').hidden = true;
        $('overviewSummary').textContent = '';
        $('overviewList').replaceChildren(
          ...[keptNotice()].filter(Boolean),
          el(
            'div',
            {class: 'overview-empty'},
            el('b', {}, 'Projekte konnten nicht geladen werden.'),
            error?.message && el('p', {}, error.message),
            el(
              'div',
              {class: 'overview-recover'},
              recover().map(({label, run: action}, at) =>
                el('button', {type: 'button', class: at ? 'secondary' : 'primary', onclick: action}, label)
              )
            )
          )
        );
      }
    }

    $('overviewSearch').oninput = event => search(event.target.value);
    $('overviewSearch').onkeydown = event => {
      if (event.key === 'Escape' && state.query) {
        // Escape leert zuerst die Suche und schließt erst danach die Übersicht.
        event.preventDefault();
        event.stopPropagation();
        search('');
        return;
      }
      const list = shownEntries(),
        step = {ArrowDown: 1, ArrowUp: -1}[event.key];
      if (step && list.length) {
        event.preventDefault();
        const at = list.findIndex(entry => entry.key === state.selected);
        select(list[Math.max(0, Math.min(list.length - 1, at + step))].key);
        $('overviewList').querySelector('tr.selected')?.scrollIntoView({block: 'nearest'});
      } else if (event.key === 'Enter' && !event.isComposing) {
        const plants = selectedEntry()?.plants || [],
          plant = plants.find(item => plantMatches(item, shown.words)) || plants[0];
        if (plant) act('open', plant.record);
      }
    };
    $('overviewDone').onchange = event => {
      state.done = event.target.checked;
      render();
    };
    for (const button of $('overviewGroups').children)
      button.onclick = () => {
        state.group = button.dataset.group;
        render();
      };
    const filteredCustomer = () =>
      state.filter.type === 'customer' ? customers.find(customer => customer.id === state.filter.id) || null : null;
    $('overviewCustomer').onclick = () => manage('customer', filteredCustomer());
    return {
      refresh,
      // Während einer Eingabe wird nicht im Hintergrund neu gezeichnet.
      busy: () => Boolean(state.renaming),
      // Kunde, auf den die Übersicht gerade eingegrenzt ist; ein neues Projekt gehört vermutlich zu ihm.
      customer: filteredCustomer,
      // Beim Öffnen stehen Suche, Filter und Auswahl wieder auf Anfang; die Gruppierung bleibt.
      open() {
        Object.assign(state, {query: '', filter: {type: 'all'}, renaming: null, selected: null});
        $('overviewSearch').value = '';
        $('overview').classList.remove('details-open');
        return refresh();
      }
    };
  }

  root.RohrRunnerOverview = {index, view, mark, facts, changedText, queryWords, create};
})(typeof window !== 'undefined' ? window : globalThis);
