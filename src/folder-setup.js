/* Dialog zum Einrichten des gemeinsamen Projektordners. Er prüft den gewählten Ordner praktisch, zeigt die dort
   erfassten Bearbeiter und übergibt die Entscheidung; Verbinden und Kopieren übernimmt app.js. */
(function (root) {
  'use strict';
  const Model = root.RohrRunnerModel,
    SUBFOLDER = 'RohrRunner';

  /* inspect prüft einen Pfad, pick öffnet die Ordnerauswahl des Systems, current nennt den verbundenen Pfad,
     localCount die Zahl der Rohrnetze auf diesem Rechner. use und leave führen die Entscheidung aus, people und
     showPerson verwalten die Bearbeiterliste des verbundenen Ordners. */
  function create({inspect, pick, current, localCount, me, use, leave, people, showPerson}) {
    const $ = id => root.document.getElementById(id),
      dialog = $('folderDialog');
    let run = 0,
      timer = 0,
      usable = false,
      fresh = false;

    const el = (tag, text, className) => {
      const element = root.document.createElement(tag);
      if (text) element.textContent = text;
      if (className) element.className = className;
      return element;
    };
    function report(lines) {
      $('folderChecks').replaceChildren(...lines.map(([kind, text]) => el('li', text, kind)));
    }
    function drawPeople(list, editable) {
      const own = me();
      $('folderPeople').hidden = !list.length;
      $('folderPeopleList').replaceChildren(
        ...list.map(person => {
          const row = el('li'),
            short = el('b', person.kuerzel, 'overview-short'),
            name = el('span', person.id === own?.id ? `${person.name} (Sie)` : person.name);
          row.append(short, name);
          row.classList.toggle('inactive', person.aktiv === false);
          // Ausblenden statt löschen: Bestehende Projekte zeigen den Namen weiter.
          if (editable && person.id !== own?.id) {
            const button = el('button', person.aktiv === false ? 'Einblenden' : 'Ausblenden', 'quiet');
            button.type = 'button';
            button.setAttribute('aria-label', `${person.name} ${person.aktiv === false ? 'einblenden' : 'ausblenden'}`);
            button.onclick = async () => {
              button.disabled = true;
              try {
                await showPerson(person.id, person.aktiv === false);
                drawPeople(await people(), true);
              } catch (error) {
                $('folderError').textContent = error.message;
                button.disabled = false;
              }
            };
            row.append(button);
          }
          return row;
        })
      );
    }
    function peopleIn(text) {
      try {
        return JSON.parse(text)
          .bearbeiter.map(entry => ({...Model.cleanPerson(entry), aktiv: entry.aktiv !== false}))
          .filter(entry => entry.id);
      } catch {
        return [];
      }
    }
    const separator = path => (path.includes('\\') ? '\\' : '/');

    async function check() {
      const own = ++run,
        path = $('folderPath').value.trim();
      usable = false;
      $('folderSub').hidden = true;
      $('folderError').textContent = '';
      $('folderUse').disabled = true;
      if (!path) {
        report([]);
        drawPeople([]);
        return;
      }
      report([['wait', 'Ordner wird geprüft …']]);
      let found;
      try {
        found = await inspect(path);
      } catch (error) {
        found = {message: String(error?.message || error)};
      }
      if (own !== run) return;
      const connected = path === current();
      if (!found.exists) report([['bad', found.message || 'Der Ordner wurde nicht gefunden.']]);
      else if (!found.writable)
        report([['bad', `In diesen Ordner lässt sich nicht schreiben. ${found.message}`.trim()]]);
      else if (!found.exclusive || !found.replaceable)
        report([
          [
            'bad',
            'Dieser Speicherort unterstützt keine sicheren Sperren. Zwei Arbeitsplätze könnten sich überschreiben, deshalb ist er nicht verwendbar.'
          ]
        ]);
      else {
        fresh = !found.marker;
        usable = Boolean(found.marker) || found.empty;
        report([
          ['good', 'Lesen, Schreiben und Sperren geprüft'],
          found.marker
            ? ['good', connected ? 'Mit diesem Projektordner verbunden' : 'RohrRunner-Projektordner gefunden']
            : found.empty
              ? ['good', 'Leerer Ordner, wird als Projektordner eingerichtet']
              : ['bad', 'Der Ordner enthält andere Dateien. RohrRunner braucht einen eigenen Ordner.']
        ]);
        $('folderSub').hidden = usable;
      }
      drawPeople(connected ? await people().catch(() => peopleIn(found.people)) : peopleIn(found.people), connected);
      const count = await localCount();
      if (own !== run) return;
      $('folderCopyRow').hidden = !usable || !count;
      $('folderCopyText').textContent =
        `${count} ${count === 1 ? 'Rohrnetz' : 'Rohrnetze'} von diesem Rechner in den Ordner kopieren. Bereits kopierte werden übersprungen, hier bleibt alles erhalten.`;
      $('folderCopy').checked = !connected;
      $('folderUse').textContent = connected ? 'Übernehmen' : 'Projektordner verwenden';
      $('folderUse').disabled = !usable;
    }

    async function open(message = '') {
      $('folderPath').value = current() || $('folderPath').value;
      $('folderLeave').hidden = !current();
      $('folderCopyRow').hidden = true;
      dialog.showModal();
      $('folderPath').focus();
      await check();
      if (message) $('folderError').textContent = message;
    }
    async function busy(action, text) {
      const buttons = [...dialog.querySelectorAll('button')].filter(button => !button.disabled);
      for (const button of buttons) button.disabled = true;
      $('folderError').textContent = '';
      report([['wait', text]]);
      try {
        await action();
        dialog.close();
      } catch (error) {
        const reason = error.message || String(error);
        await check();
        $('folderError').textContent = reason;
      } finally {
        for (const button of buttons) button.disabled = false;
        $('folderUse').disabled = !usable;
      }
    }

    $('folderPath').oninput = () => {
      root.clearTimeout(timer);
      $('folderUse').disabled = true;
      timer = root.setTimeout(check, 400);
    };
    $('folderPick').onclick = async () => {
      const path = await pick();
      if (!path) return;
      $('folderPath').value = path;
      check();
    };
    $('folderSub').onclick = () => {
      const path = $('folderPath')
        .value.trim()
        .replace(/[\\/]+$/, '');
      busy(
        () => use(`${path}${separator(path)}${SUBFOLDER}`, {create: true, copy: false, copied: () => {}}),
        `Unterordner „${SUBFOLDER}“ wird eingerichtet …`
      );
    };
    $('folderForm').onsubmit = event => {
      event.preventDefault();
      if (!usable) return;
      const copy = !$('folderCopyRow').hidden && $('folderCopy').checked;
      busy(
        () =>
          use($('folderPath').value.trim(), {
            create: fresh,
            copy,
            copied: (done, total) => report([['wait', `Rohrnetze werden kopiert: ${done + 1} von ${total}`]])
          }),
        'Projektordner wird verbunden …'
      );
    };
    $('folderLeave').onclick = () => busy(leave, 'Verbindung wird getrennt …');
    // Während des Verbindens bleibt der Dialog stehen, damit das Ergebnis sichtbar ist.
    dialog.addEventListener('cancel', event => {
      if ($('folderCancel').disabled) event.preventDefault();
    });
    return {open};
  }
  root.RohrRunnerFolderSetup = {create};
})(typeof window !== 'undefined' ? window : globalThis);
