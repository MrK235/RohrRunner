/* Dialoge für Projekte, Anlagen und Kunden. Das Modul fragt Angaben ab, erkennt vorhandene Einträge und übergibt
   das Ergebnis; Speichern und Öffnen übernimmt app.js. Betriebsarten:
   create  neues Projekt mit erster Anlage        plant  weitere Anlage in einem vorhandenen Projekt
   assign  vorhandenes Rohrnetz zuordnen          edit   Angaben eines Projekts ändern */
(function (root) {
  'use strict';
  const Model = root.RohrRunnerModel;
  const MODES = {
    create: ['Neues Projekt', 'Projekt anlegen'],
    plant: ['Anlage hinzufügen', 'Anlage anlegen'],
    assign: ['Projekt zuordnen', 'Zuordnen'],
    edit: ['Angaben bearbeiten', 'Speichern']
  };

  // Felder, für die der Plan Vorschläge liefern kann.
  const SUGGESTED = ['customer', 'name', 'number', 'city'];

  /* load liefert den Bestand, readPlan prüft eine PDF, liest ihr Schriftfeld und zeichnet die Vorschau, submit und submitCustomer
     führen die Eingabe aus. Wirft submit einen Fehler, bleibt der Dialog mit der Meldung offen. startEmpty und openProject
     übernehmen, sobald der Dialog geschlossen ist. */
  function create({
    load,
    me,
    known,
    readPlan,
    submit,
    startEmpty,
    isProjectFile,
    openProject,
    submitCustomer,
    removeCustomer
  }) {
    const $ = id => root.document.getElementById(id),
      dialog = $('projectForm'),
      fields = {
        customer: $('formCustomer'),
        name: $('formName'),
        number: $('formNumber'),
        city: $('formCity'),
        person: $('formPerson'),
        status: $('formStatus'),
        plant: $('formPlant')
      };
    let mode = 'create',
      inventory = {customers: [], projects: [], plants: []},
      people = [],
      editing = null,
      record = null,
      // Ausdrücklich gewähltes Projekt; nötig, wenn ein Kunde zwei Projekte gleichen Namens hat.
      picked = null,
      plan = null,
      planRun = 0,
      // Aus dem Plan eingetragene und noch nicht geänderte Vorschläge je Feld.
      suggested = {};

    const value = key => fields[key].value.trim(),
      projectsOf = customer =>
        inventory.projects.filter(project => project.customerId === customer?.id && project.id !== editing?.id),
      plantsOf = project => inventory.plants.filter(plant => plant.projectId === project?.id && !plant.snapshotOf);
    // Was die Eingabe im Bestand trifft.
    function resolve() {
      if (mode === 'plant')
        return {customer: inventory.customers.find(item => item.id === editing.customerId) || null, project: editing};
      const customer = Model.findEntry(inventory.customers, value('customer')),
        candidates = mode === 'edit' ? [] : projectsOf(customer),
        project = candidates.find(item => item.id === picked) || Model.findEntry(candidates, value('name'));
      return {customer, project: customer ? project : null};
    }
    function suggest(host, label, entries, title, choose) {
      host.replaceChildren();
      host.hidden = !entries.length;
      if (!entries.length) return;
      const text = root.document.createElement('span');
      text.textContent = label;
      host.append(text);
      for (const entry of entries) {
        const button = root.document.createElement('button');
        button.type = 'button';
        button.className = 'secondary';
        button.textContent = title(entry);
        button.onclick = () => choose(entry);
        host.append(button);
      }
    }
    function draw() {
      const {customer, project} = resolve(),
        existing = mode === 'create' || mode === 'assign' ? project : null,
        typed = value('customer');
      const origin = key => (suggested[key] ? `${suggested[key].source}. ` : '');
      for (const key of SUGGESTED) fields[key].classList.toggle('suggested', Boolean(suggested[key]));
      $('formNumberInfo').textContent = origin('number').trim();
      $('formCityInfo').textContent = origin('city').trim();
      const other = suggested.city?.other;
      suggest(
        $('formCityHints'),
        'Im Dateinamen steht:',
        other ? [other] : [],
        entry => entry.value,
        entry => {
          // Ein aus dem Ort gebildeter Projektname zieht mit.
          if (suggested.name && entry.name) fields.name.value = entry.name;
          fields.city.value = entry.value;
          suggested.city = {source: entry.source, boxes: []};
          draw();
          fields.city.focus();
        }
      );
      const similar = customer ? [] : Model.similarEntries(inventory.customers, typed);
      $('formCustomerInfo').textContent = !typed
        ? inventory.customers.length
          ? 'Vorhandene Kunden erscheinen beim Tippen.'
          : ''
        : origin('customer') +
          (customer
            ? `Vorhandener Kunde${customer.number ? ` ${customer.number}` : ''}.`
            : similar.length
              ? 'Ohne Auswahl wird ein neuer Kunde angelegt.'
              : 'Wird als neuer Kunde angelegt.');
      suggest(
        $('formCustomerHints'),
        similar.length === 1 ? 'Ist es dieser Kunde?' : 'Ist es einer dieser Kunden?',
        similar,
        entry => entry.name,
        entry => {
          fields.customer.value = entry.name;
          adoptKnownProject();
          draw();
          fields.name.focus();
        }
      );
      $('formNameInfo').textContent = existing
        ? 'Vorhandenes Projekt. Das Rohrnetz wird dort als weitere Anlage eingetragen.'
        : origin('name').trim();
      const open = projectsOf(customer).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      suggest(
        $('formNameHints'),
        value('name') ? 'Ähnliche Projekte:' : 'Vorhandene Projekte:',
        mode === 'edit' || existing ? [] : value('name') ? Model.similarEntries(open, value('name')) : open.slice(0, 4),
        Model.projectTitle,
        entry => {
          picked = entry.id;
          fields.name.value = entry.name;
          draw();
          fields.plant.focus();
        }
      );
      // Die Angaben eines vorhandenen Projekts gelten weiter und sind hier nicht änderbar.
      $('formDetails').hidden = Boolean(existing);
      const names = plantsOf(existing || (mode === 'plant' ? editing : null))
        .filter(plant => plant.id !== record?.id)
        .map(plant => plant.name || '');
      // Ein altes Rohrnetz behält seinen Namen, wenn es zu einem vorhandenen Projekt kommt.
      const fallback = (existing && record?.name) || Model.nextPlantName(names);
      $('formPlantInfo').textContent = `Eine Anlage enthält ein Rohrnetz. Ohne Angabe heißt sie „${fallback}“.`;
      fields.plant.dataset.fallback = fallback;
    }
    function showPlan() {
      $('formPdf').hidden = Boolean(plan);
      $('formPreview').hidden = !plan;
      $('formPdfName').textContent = plan?.name || '';
      // Beim Zuordnen gehört der Plan schon zum Rohrnetz und dient nur als Quelle.
      $('formPdfRemove').hidden = mode === 'assign';
      if (mode === 'assign') $('formPlan').hidden = !plan;
      dialog.classList.toggle('with-plan', Boolean(plan));
      if (!plan) $('formPlanInfo').hidden = true;
    }
    const percent = (part, whole) => `${(100 * part) / whole}%`;
    function place(mark, box, area) {
      Object.assign(mark.style, {
        left: percent(box.x0 - area.x0, area.x1 - area.x0),
        top: percent(box.y0 - area.y0, area.y1 - area.y0),
        width: percent(box.x1 - box.x0, area.x1 - area.x0),
        height: percent(box.y1 - box.y0, area.y1 - area.y0)
      });
      return mark;
    }
    // Feste Größe des Rahmens, damit Markierungen und Zeichnung deckungsgleich bleiben.
    function fit(frame, area, maxHeight) {
      const ratio = (area.x1 - area.x0) / (area.y1 - area.y0);
      frame.style.aspectRatio = String(ratio);
      frame.style.width = `${Math.round(maxHeight * ratio)}px`;
    }
    // Markiert im vergrößerten Schriftfeld, woher die Vorschläge stammen; das Feld mit dem Fokus hebt sich ab.
    function markSources() {
      const active = root.document.activeElement,
        {region} = plan.details;
      $('formBoxes').replaceChildren(
        ...SUGGESTED.flatMap(key =>
          (suggested[key]?.boxes || []).map(box => {
            const mark = place(root.document.createElement('i'), box, region);
            mark.classList.toggle('active', fields[key] === active);
            return mark;
          })
        )
      );
    }
    // Dieselbe Projektnummer beim selben Kunden: Es ist ein weiterer Plan zu einem vorhandenen Projekt. Ein selbst
    // eingetragener Projektname bleibt stehen.
    function adoptKnownProject() {
      const same = suggested.number && Model.findEntry(projectsOf(resolve().customer), value('number'));
      if (!same || !(suggested.name || !plan?.details.fields.name)) return;
      picked = same.id;
      fields.name.value = same.name;
    }
    // Trägt Vorschläge nur in leere Felder ein; eigene Eingaben bleiben stehen.
    function applySuggestions() {
      const {fields: found, readable, found: hasBlock} = plan.details,
        plain = plan.name.replace(/\.pdf$/i, '').trim(),
        // Ein altes Projekt heißt oft wie seine PDF; das ist kein gewählter Name.
        open = key => !value(key) || (key === 'name' && value(key) === plain);
      for (const key of SUGGESTED) {
        if (!found[key] || !open(key)) continue;
        suggested[key] = found[key];
        fields[key].value = found[key].value;
      }
      if (suggested.customer) {
        const twin = inventory.customers.find(
          item => Model.companyKey(item.name) === Model.companyKey(found.customer.value)
        );
        if (twin) fields.customer.value = twin.name;
      }
      if (!value('name')) fields.name.value = plain;
      adoptKnownProject();
      const count = Object.keys(suggested).length;
      $('formPlanInfo').hidden = false;
      $('formPlanInfo').classList.toggle('found', count > 0);
      $('formPlanInfo').textContent = !readable
        ? `Der Plan enthält keinen auslesbaren Text.${count ? ' Der Vorschlag stammt aus dem Dateinamen.' : ''} Der Ausschnitt links hilft beim Eintragen.`
        : count
          ? 'Vorschläge aus dem Plan eingetragen. Bitte prüfen und bei Bedarf ändern.'
          : 'Im Plan wurden keine passenden Angaben erkannt.';
      $('formBlockLabel').textContent = hasBlock ? 'Schriftfeld vergrößert' : 'Ecke unten rechts vergrößert';
      place($('formRegion'), plan.details.region, {x0: 0, y0: 0, x1: plan.width, y1: plan.height});
    }
    function dropPlan() {
      planRun++;
      plan?.close();
      plan = null;
      for (const key of Object.keys(suggested)) {
        fields[key].value = '';
        delete suggested[key];
      }
      $('formBoxes').replaceChildren();
      showPlan();
    }
    async function choosePlan(file) {
      const run = ++planRun;
      $('formError').textContent = '';
      try {
        const next = await readPlan(file);
        if (run !== planRun || !dialog.open) {
          next.close();
          return;
        }
        dropPlan();
        planRun = run;
        plan = next;
        showPlan();
        fit($('formCanvas').parentElement, {x0: 0, y0: 0, x1: next.width, y1: next.height}, 230);
        fit($('formBlock').parentElement, next.details.region, 300);
        $('formBlock').parentElement.hidden = mode === 'plant';
        if (mode === 'plant') {
          $('formBlockLabel').textContent = '';
          $('formRegion').style.width = '0';
        } else applySuggestions();
        draw();
        markSources();
        await next.draw($('formCanvas'));
        if (run === planRun && mode !== 'plant') await next.drawRegion($('formBlock'), next.details.region);
      } catch (error) {
        if (run === planRun) $('formError').textContent = `PDF konnte nicht geöffnet werden: ${error.message || error}`;
      }
    }

    // options: mode, customer, project, record, file
    async function open(options) {
      mode = options.mode;
      editing = options.project || null;
      record = options.record || null;
      picked = null;
      inventory = await load();
      const own = me(),
        // Beim Verschieben gilt zunächst der bisherige Kunde.
        owner = editing || inventory.projects.find(item => item.id === record?.projectId),
        customer = options.customer || inventory.customers.find(item => item.id === owner?.customerId),
        person = editing ? editing.bearbeiter : record?.bearbeiter || own,
        source = mode === 'edit' ? editing : null,
        planned = mode === 'plant' && plantsOf(editing).find(plant => plant.pdfKey);
      // Ausgeblendete Bearbeiter stehen nur dort zur Wahl, wo sie schon eingetragen sind.
      people = Model.peopleOf(inventory, known()).filter(item => item.aktiv !== false || item.id === person?.id);
      fields.customer.value = customer?.name || '';
      fields.name.value = source?.name || (mode === 'assign' && !owner && record.name) || '';
      fields.number.value = source?.number || '';
      fields.city.value = source?.city || '';
      fields.plant.value = (mode === 'assign' && owner && record.name) || '';
      fields.person.replaceChildren(
        new Option('Nicht angegeben', ''),
        ...people.map(item => new Option(item.id === own?.id ? `${item.name} (Sie)` : item.name, item.id))
      );
      fields.person.value = person && people.some(item => item.id === person.id) ? person.id : '';
      fields.status.replaceChildren(...Model.STATUS.map(status => new Option(status)));
      fields.status.value = source?.status || Model.STATUS[0];
      const [title, action] = MODES[mode];
      $('projectFormTitle').textContent = title;
      $('formSubmit').textContent = action;
      $('formContext').textContent =
        mode === 'plant'
          ? [customer?.name, Model.projectTitle(editing)].filter(Boolean).join(' · ')
          : mode === 'assign'
            ? `Rohrnetz „${record.name || 'Ohne Namen'}“`
            : '';
      $('formContext').hidden = !$('formContext').textContent;
      dialog.dataset.mode = mode;
      $('formProject').hidden = mode === 'plant';
      $('formStatusRow').hidden = mode !== 'edit';
      $('formPlantRow').hidden = mode === 'edit';
      $('formPlan').hidden = mode !== 'create' && mode !== 'plant';
      $('formEmpty').hidden = $('formOpen').hidden = mode !== 'create';
      $('formTakePlanRow').hidden = !planned;
      $('formTakePlan').checked = Boolean(planned);
      $('formTakePlan').value = planned ? planned.id : '';
      $('formTakePlanName').textContent = planned ? planned.pdfName : '';
      $('formError').textContent = '';
      $('formSubmit').disabled = false;
      dropPlan();
      draw();
      if (!dialog.open) dialog.showModal();
      (mode === 'plant'
        ? fields.plant
        : fields.customer.value && mode !== 'edit'
          ? fields.name
          : fields.customer
      ).focus();
      if (options.file) await choosePlan(options.file);
    }

    async function send() {
      const {customer, project} = resolve(),
        missing = [
          !customer && !value('customer') && ['Kunde', 'customer'],
          mode !== 'plant' && !project && !value('name') && ['Projekt', 'name']
        ].filter(Boolean);
      if (missing.length) {
        $('formError').textContent = `Es fehlt noch: ${missing.map(([label]) => label).join(' und ')}.`;
        fields[missing[0][1]].focus();
        return;
      }
      $('formSubmit').disabled = true;
      $('formError').textContent = '';
      try {
        const afterwards = await submit({
          mode,
          customer: customer || {name: value('customer')},
          project:
            mode !== 'edit' && project
              ? project
              : {
                  ...(editing || {}),
                  name: value('name'),
                  number: value('number'),
                  city: value('city'),
                  status: fields.status.value,
                  bearbeiter: people.find(item => item.id === fields.person.value) || null
                },
          plantName: value('plant') || fields.plant.dataset.fallback,
          plan: plan && mode !== 'assign' && {bytes: plan.bytes, name: plan.name},
          planFrom: !plan && $('formTakePlan').checked ? $('formTakePlan').value : '',
          record
        });
        dialog.close();
        // Erst nach dem Schließen lässt sich der Fokus auf die Zeichenfläche setzen.
        afterwards?.();
      } catch (error) {
        $('formError').textContent = error.message || String(error);
      } finally {
        $('formSubmit').disabled = false;
      }
    }

    for (const key of SUGGESTED) {
      fields[key].addEventListener('input', () => {
        if (key === 'customer' || key === 'name') picked = null;
        delete suggested[key];
        draw();
        if (plan) markSources();
      });
      for (const name of ['focus', 'blur']) fields[key].addEventListener(name, () => plan && markSources());
    }
    $('projectFormBody').onsubmit = event => {
      event.preventDefault();
      if (!$('formSubmit').disabled) send();
    };
    $('formEmpty').onclick = () => {
      dialog.close();
      startEmpty();
    };
    // Statt neu zu beginnen, lässt sich hier auch eine vorhandene Projektdatei öffnen.
    const openFile = file => {
      dialog.close();
      openProject(file);
    };
    // Das Dateifeld der Kopfzeile ist hinter dem Dialog gesperrt; deshalb gibt es hier ein eigenes.
    $('formOpen').onclick = () => $('formProjectFile').click();
    $('formProjectFile').onchange = event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (file) openFile(file);
    };
    $('formPdf').onclick = () => $('formPdfFile').click();
    $('formPdfRemove').onclick = () => {
      dropPlan();
      draw();
      $('formPdf').focus();
    };
    $('formPdfFile').onchange = event => {
      const file = event.target.files[0];
      event.target.value = '';
      if (file) choosePlan(file);
    };
    const accepts = event => !$('formPlan').hidden && [...event.dataTransfer.types].includes('Files');
    dialog.addEventListener('dragover', event => {
      if (!accepts(event)) return;
      event.preventDefault();
      dialog.classList.add('is-file-over');
    });
    dialog.addEventListener('dragleave', event => {
      if (!dialog.contains(event.relatedTarget)) dialog.classList.remove('is-file-over');
    });
    dialog.addEventListener('drop', event => {
      if (!accepts(event)) return;
      event.preventDefault();
      dialog.classList.remove('is-file-over');
      const files = [...event.dataTransfer.files],
        stored = mode === 'create' && files.find(isProjectFile);
      if (stored) openFile(stored);
      else if (files[0]) choosePlan(files[0]);
    });
    dialog.addEventListener('close', dropPlan);

    // Kunde
    let customer = null;
    const customerFields = {
      name: $('customerName'),
      number: $('customerNumber'),
      city: $('customerCity'),
      contact: $('customerContact')
    };
    async function openCustomer(entry) {
      const stock = await load();
      customer = stock.customers.find(item => item.id === entry.id) || entry;
      for (const [key, input] of Object.entries(customerFields)) input.value = customer[key] || '';
      $('customerRemove').hidden = stock.projects.some(project => project.customerId === customer.id);
      $('customerError').textContent = '';
      $('customerForm').showModal();
      customerFields.name.focus();
    }
    async function runCustomer(action) {
      $('customerError').textContent = '';
      try {
        if ((await action()) !== false) $('customerForm').close();
      } catch (error) {
        $('customerError').textContent = error.message || String(error);
      }
    }
    $('customerFormBody').onsubmit = event => {
      event.preventDefault();
      const changed = Object.fromEntries(Object.entries(customerFields).map(([key, input]) => [key, input.value]));
      runCustomer(async () => {
        const twin = Model.findEntry(
          (await load()).customers.filter(item => item.id !== customer.id),
          changed.name
        );
        if (twin) throw new Error(`Den Kunden „${twin.name}“ gibt es schon.`);
        return submitCustomer({...customer, ...changed});
      });
    };
    $('customerRemove').onclick = () => runCustomer(() => removeCustomer(customer));
    return {open, openCustomer};
  }
  root.RohrRunnerProjectForm = {create};
})(typeof window !== 'undefined' ? window : globalThis);
