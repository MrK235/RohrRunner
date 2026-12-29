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

  /* load liefert den Bestand, readPlan prüft eine PDF und zeichnet ihre Vorschau, submit und submitCustomer
     führen die Eingabe aus. Wirft submit einen Fehler, bleibt der Dialog mit der Meldung offen. */
  function create({load, me, known, readPlan, submit, startEmpty, submitCustomer, removeCustomer}) {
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
      planRun = 0;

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
      $('formCustomerInfo').textContent = !typed
        ? inventory.customers.length
          ? 'Vorhandene Kunden erscheinen beim Tippen.'
          : ''
        : customer
          ? `Vorhandener Kunde${customer.number ? ` ${customer.number}` : ''}.`
          : 'Wird als neuer Kunde angelegt.';
      suggest(
        $('formCustomerHints'),
        'Bereits vorhanden:',
        customer ? [] : Model.similarEntries(inventory.customers, typed),
        entry => entry.name,
        entry => {
          fields.customer.value = entry.name;
          draw();
          fields.name.focus();
        }
      );
      $('formNameInfo').textContent = existing
        ? 'Vorhandenes Projekt. Das Rohrnetz wird dort als weitere Anlage eingetragen.'
        : '';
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
    }
    function dropPlan() {
      planRun++;
      plan?.close();
      plan = null;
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
        plan?.close();
        plan = next;
        showPlan();
        if (!value('name')) fields.name.value = file.name.replace(/\.pdf$/i, '').trim();
        draw();
        await next.draw($('formCanvas'));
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
      people = Model.peopleOf(inventory, known());
      const own = me(),
        // Beim Verschieben gilt zunächst der bisherige Kunde.
        owner = editing || inventory.projects.find(item => item.id === record?.projectId),
        customer = options.customer || inventory.customers.find(item => item.id === owner?.customerId),
        person = editing ? editing.bearbeiter : record?.bearbeiter || own,
        source = mode === 'edit' ? editing : null,
        planned = mode === 'plant' && plantsOf(editing).find(plant => plant.pdfKey);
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
      $('formEmpty').hidden = mode !== 'create';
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
          plan: plan && {bytes: plan.bytes, name: plan.name},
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

    for (const key of ['customer', 'name'])
      fields[key].addEventListener('input', () => {
        picked = null;
        draw();
      });
    $('projectFormBody').onsubmit = event => {
      event.preventDefault();
      if (!$('formSubmit').disabled) send();
    };
    $('formEmpty').onclick = () => {
      dialog.close();
      startEmpty();
    };
    $('formPdf').onclick = () => $('formPdfFile').click();
    $('formPdfRemove').onclick = () => {
      dropPlan();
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
      if (event.dataTransfer.files[0]) choosePlan(event.dataTransfer.files[0]);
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
