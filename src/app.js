(() => {
  'use strict';
  const $ = id => document.getElementById(id),
    svgNS = 'http://www.w3.org/2000/svg',
    STORAGE = 'rohrrunner.project.v1',
    appScriptUrl = document.currentScript.src,
    Editor = window.RohrRunnerEditor;
  const THEME_STORAGE = 'rohrrunner.theme.v1',
    systemTheme = window.matchMedia?.('(prefers-color-scheme: light)');
  let themeMode = 'auto';
  try {
    themeMode = localStorage.getItem(THEME_STORAGE) || 'auto';
  } catch {}
  if (!['light', 'dark'].includes(themeMode)) themeMode = 'auto';
  function setTheme(mode, save = true) {
    themeMode = mode;
    const light = mode === 'light' || (mode === 'auto' && systemTheme?.matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    const button = $('themeToggle');
    if (button) {
      button.dataset.mode = mode;
      button.setAttribute(
        'aria-label',
        `Design: ${{auto: 'Automatisch (Systemeinstellung)', light: 'Hell', dark: 'Dunkel'}[mode]}`
      );
      button.title = `Design: ${{auto: 'Automatisch (Systemeinstellung)', light: 'Hell', dark: 'Dunkel'}[mode]} · Klicken zum Wechseln`;
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f2f5f6' : '#101b24');
    if (save) {
      try {
        localStorage.setItem(THEME_STORAGE, mode);
      } catch {}
    }
  }
  setTheme(themeMode, false);
  systemTheme?.addEventListener?.('change', () => {
    if (themeMode === 'auto') setTheme('auto', false);
  });
  $('themeToggle').addEventListener('click', () => setTheme({auto: 'light', light: 'dark', dark: 'auto'}[themeMode]));
  if (window.pdfjsLib)
    pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdfjs/pdf.worker.min.js', appScriptUrl).href;
  const defaults = {
    mode: 'refrigerant',
    fluid: 'R513A',
    secondaryFluid: 'WATER',
    glycolConcentrationMassPercent: 30,
    supplyTemperatureC: 6,
    returnTemperatureC: 12,
    secondaryPipeSeries: 'viega-temponox',
    secondaryPressureLimitKPa: 50,
    secondaryMaxVelocityMS: 1.5,
    secondaryRoughnessMicroM: 1.5,
    simultaneity: 1,
    evaporationC: -10,
    condensationC: 45,
    superheatK: 20,
    usefulSuperheatK: 7,
    subcoolingK: 2,
    suctionLimitK: 2,
    liquidLimitK: 1,
    minVelocityMS: 7,
    minPartLoadPercent: 25,
    maxVelocityMS: 30,
    designPressureBar: 28,
    roughnessMicroM: 1.5,
    fittingsFactor: 1.5,
    viscosityMarginPercent: 15
  };
  const defaultsForFluid = fluid => ({
    ...defaults,
    fluid,
    ...(fluid === 'R744' ? {condensationC: 5, designPressureBar: 100} : {})
  });
  // Eigene Standardwerte gelten für neue Projekte und „Zurücksetzen“. Ältere Projekte ohne eine Angabe
  // werden weiterhin mit den Werksvorgaben ergänzt, damit ihr Ergebnis gleich bleibt.
  const STANDARD_STORAGE = 'rohrrunner.standardSettings.v1',
    OPTIONAL_SETTINGS = ['usefulSuperheatK', 'minPartLoadPercent'];
  function ownStandard() {
    let stored = null;
    try {
      stored = JSON.parse(localStorage.getItem(STANDARD_STORAGE));
    } catch {}
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null;
    const usable = ([key, factory]) => {
      const value = stored[key];
      if (typeof factory === 'number')
        return Number.isFinite(value) || (value === null && OPTIONAL_SETTINGS.includes(key));
      return [...document.querySelectorAll(`[data-setting="${key}"] option`)].some(option => option.value === value);
    };
    return Object.fromEntries(
      Object.entries(defaults).map(([key, factory]) => [key, usable([key, factory]) ? stored[key] : factory])
    );
  }
  const standardSettings = () => ownStandard() || {...defaults};
  // Verflüssigung und Auslegungsdruck eines Standards passen nur innerhalb oder außerhalb von R744.
  function standardFor(fluid) {
    const own = ownStandard(),
      factory = defaultsForFluid(fluid);
    if (!own) return factory;
    const {condensationC, designPressureBar} = (own.fluid === 'R744') === (fluid === 'R744') ? own : factory;
    return {...own, fluid, condensationC, designPressureBar};
  }
  // Bearbeiter dieser Installation; jedes neue Projekt übernimmt ihn.
  const PERSON_STORAGE = 'rohrrunner.bearbeiter.v1',
    Model = window.RohrRunnerModel;
  function readPersonProfile() {
    try {
      return Model.cleanProfile(JSON.parse(localStorage.getItem(PERSON_STORAGE)));
    } catch {
      return Model.cleanProfile(null);
    }
  }
  let personProfile = readPersonProfile();
  const currentPerson = () => Model.currentPerson(personProfile);
  // Bearbeiter null: hier ohne Namen angelegt. Fehlt die Angabe, stammt das Projekt aus einer früheren Version.
  const fresh = () => ({
    id: 'rr-' + crypto.randomUUID(),
    name: 'Neues Rohrnetz',
    projectId: null,
    bearbeiter: currentPerson(),
    nodes: [],
    edges: [],
    calibration: 0,
    settings: standardSettings()
  });
  let project = fresh(),
    tool = 'select',
    selection = null,
    multiSelection = new Set(),
    pipeStart = null,
    pipePoints = [],
    pipeAxis = null,
    pipeHover = null,
    pipeCornerHistory = [],
    pipeStartSplit = false,
    zoom = 1,
    pan = {x: 0, y: 0},
    zoomTarget = 1,
    panTarget = {x: 0, y: 0},
    zoomFrame = 0,
    zoomTime = 0,
    pdf = null,
    pdfBytes = null,
    pdfName = '',
    pdfKey = null,
    renderViewport = null,
    worker = null,
    workerUnavailable = false,
    workerSourceLoading = null,
    workerStarting = null,
    workerUrl = null,
    pending = new Map(),
    runId = 0,
    calculationStatusTimer = null,
    history = [],
    future = [],
    calibrationPoints = [],
    calibrationPending = false,
    calibrationHover = null,
    dragPan = null,
    networkDrag = null,
    panMoved = false,
    ignoreCanvasClick = false,
    spaceDown = false,
    pdfRenderTask = null,
    baseScale = 1,
    dirty = true;
  const stage = $('stage'),
    net = $('network'),
    canvas = $('pdfCanvas'),
    ctx = canvas.getContext('2d');
  const resizeHandle = $('inspectorResize'),
    shell = document.querySelector('.shell');
  const setInspectorWidth = value => {
    const width = Math.max(300, Math.min(600, Math.min(window.innerWidth - 420, value)));
    document.documentElement.style.setProperty('--inspector-width', width + 'px');
    resizeHandle.setAttribute('aria-valuenow', String(Math.round(width)));
  };
  const defaultInspectorWidth = window.innerWidth >= 1400 ? 490 : 390;
  try {
    setInspectorWidth(Number(localStorage.getItem('rohrrunner.inspectorWidth.v1')) || defaultInspectorWidth);
  } catch {
    setInspectorWidth(defaultInspectorWidth);
  }
  resizeHandle.addEventListener('pointerdown', event => {
    resizeHandle.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  resizeHandle.addEventListener('pointermove', event => {
    if (!resizeHandle.hasPointerCapture(event.pointerId)) return;
    setInspectorWidth(window.innerWidth - event.clientX);
  });
  resizeHandle.addEventListener('pointerup', event => {
    resizeHandle.releasePointerCapture(event.pointerId);
    try {
      localStorage.setItem('rohrrunner.inspectorWidth.v1', resizeHandle.getAttribute('aria-valuenow'));
    } catch {}
  });
  resizeHandle.addEventListener('keydown', event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    setInspectorWidth(Number(resizeHandle.getAttribute('aria-valuenow')) + (event.key === 'ArrowLeft' ? 20 : -20));
    try {
      localStorage.setItem('rohrrunner.inspectorWidth.v1', resizeHandle.getAttribute('aria-valuenow'));
    } catch {}
  });

  const uid = prefix => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  const clone = value => JSON.parse(JSON.stringify(value));
  // Ein Undo-Schritt umfasst Netz, Maßstab, Auswahl, Einstellungen, Projektname und den geladenen Plan.
  // Eingabefelder melden Änderungen erst danach; der Stand davor steht in currentSettings/currentName.
  let currentSettings = {...defaults},
    currentName = project.name,
    pdfId = 0,
    droppedFuture = [];
  const pdfStates = new Map();
  const snapshot = () => JSON.stringify({project, selection, settings: currentSettings, name: currentName, pdfId});
  function remember() {
    history.push(snapshot());
    if (history.length > 80) history.shift();
    droppedFuture = future;
    future = [];
    updateHistoryButtons();
  }
  // Nimmt remember() zurück, wenn die Aktion nichts geändert hat.
  function forget() {
    const value = history.pop();
    if (droppedFuture.length) future = droppedFuture;
    droppedFuture = [];
    updateHistoryButtons();
    return value;
  }
  function restore(value, changed = true) {
    const state = JSON.parse(value),
      {id, bearbeiter, projectId} = project;
    project = state.project;
    // Eine Kopie behält ihre eigene Kennung, auch wenn der Schritt davor noch zum Original gehörte.
    if (id) project.id = id;
    // Bearbeiter und Zuordnung sind keine Zeichenaktionen und bleiben beim Rückgängigmachen stehen.
    if (bearbeiter !== undefined) project.bearbeiter = bearbeiter;
    project.projectId = projectId || null;
    selection = state.selection;
    multiSelection.clear();
    if (state.settings) applySettingsToUI(state.settings);
    if (state.name) setProjectName(state.name);
    if (state.pdfId !== undefined && state.pdfId !== pdfId) usePdfState(state.pdfId);
    syncScaleField();
    renderAll();
    if (changed) invalidate();
  }
  function undo() {
    if (readOnly()) return;
    if (pipeStartSplit) {
      cancelPipe();
      drawNetwork();
      return;
    }
    if (!history.length) return;
    future.push(snapshot());
    resetPipe();
    restore(history.pop());
    updateHistoryButtons();
  }
  function redo() {
    if (readOnly() || !future.length) return;
    history.push(snapshot());
    resetPipe();
    restore(future.pop());
    updateHistoryButtons();
  }
  // Verwirft eine begonnene Leitung samt dem dafür angelegten T-Stück.
  function cancelPipe() {
    const split = pipeStartSplit && history.length;
    resetPipe();
    if (split) restore(forget(), false);
  }
  function applySettingsToUI(settings) {
    for (const [key, value] of Object.entries({...defaults, ...settings})) {
      const input = document.querySelector(`[data-setting="${key}"]`);
      if (!input) continue;
      input.value = value;
      if (input.hasAttribute('aria-invalid')) input.dispatchEvent(new Event('input'));
    }
    currentSettings = settingsFromUI();
  }
  function setProjectName(name) {
    project.name = currentName = name;
    $('projectName').value = name;
  }
  // Frühere Pläne bleiben geladen, solange ein Undo-Schritt auf sie verweisen kann.
  function usePdfState(id) {
    const state = pdfStates.get(id);
    pdfRenderTask?.cancel();
    pdfRenderVersion++;
    pdfId = id;
    pdf = state?.pdf || null;
    pdfPage = state?.pdfPage || null;
    pdfBytes = state?.pdfBytes || null;
    pdfName = state?.pdfName || '';
    pdfKey = state?.pdfKey || null;
    renderViewport = state?.renderViewport || null;
    if (!pdf) {
      canvas.width = 1;
      canvas.height = 1;
    }
    $('pageLabel').textContent = pdf ? `${pdfName} · Seite 1` : 'Netzwerk 01';
    fitSurface();
  }
  const currentPdfState = () => ({pdf, pdfPage, pdfBytes, pdfName, pdfKey, renderViewport});
  function releasePdfStates(keep) {
    for (const state of pdfStates.values())
      if (state.pdf !== keep) Promise.resolve(state.pdf?.destroy?.()).catch(() => {});
    pdfStates.clear();
    pdfId = 0;
  }
  function settingsFromUI() {
    const s = {};
    for (const input of document.querySelectorAll('[data-setting]'))
      // Ein leeres Feld ist eine fehlende Angabe, keine Null.
      s[input.dataset.setting] =
        input.tagName === 'SELECT' ? input.value : input.value.trim() === '' ? null : Number(input.value);
    return s;
  }
  // Rohrgrößen der einfachen und der doppelten Steigleitung einer Strecke
  const RISER_SIZE_KEYS = ['riserSizeId', 'riserSmallSizeId', 'riserLargeSizeId'];
  const RiserReview = RohrRunnerRiserReview,
    RISER_ISSUES = RiserReview.ISSUES;
  function hasManualPipeSizes() {
    return project.edges.some(
      edge =>
        RISER_SIZE_KEYS.some(key => edge[key]) ||
        ['suction', 'liquid'].some(type => edge.thermal?.[type]?.mode === 'manual')
    );
  }
  function setInspectorTab(id) {
    for (const button of document.querySelectorAll('.inspector-tab')) {
      const selected = button.dataset.panel === id;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const panel of document.querySelectorAll('.inspector-panel')) {
      const selected = panel.id === id;
      panel.hidden = !selected;
      panel.classList.toggle('hidden', !selected);
    }
  }
  function syncSizingResetButton() {
    $('resetSizing').disabled = !hasManualPipeSizes() && !project.lastResult;
  }
  function markResultsStale() {
    const box = $('issues');
    if (!box.querySelector('.result-stale')) {
      const note = document.createElement('div');
      note.className = 'issue result-stale';
      note.textContent =
        'Ergebnis veraltet · Netz oder Betriebspunkt wurde geändert. Für aktuelle Werte erneut berechnen.';
      box.prepend(note);
    }
    box.classList.remove('hidden');
    $('results').dataset.stale = '1';
  }
  function invalidate() {
    dirty = true;
    if (calculationStatusTimer !== null) {
      runId++;
      clearInterval(calculationStatusTimer);
      calculationStatusTimer = null;
      abortWorkerJobs();
      setCalculating(false);
    }
    if (project.lastResult) {
      project.resultStale = true;
      const status = $('materials').querySelector('.material-stale');
      if (status) status.textContent = 'Dimensionierung veraltet · nach erneuter Berechnung aktualisieren.';
      else {
        const note = document.createElement('p');
        note.className = 'material-stale';
        note.textContent = 'Dimensionierung veraltet · nach erneuter Berechnung aktualisieren.';
        $('materials').prepend(note);
      }
    }
    $('calcBadge').className = 'badge draft';
    $('calcBadge').innerHTML = '<i></i> ENTWURF';
    $('calcBadge').title = '';
    syncCsvButtons();
    if ($('results').dataset.hasResult === '1') markResultsStale();
    syncSizingResetButton();
    syncRiserList();
    drawNetwork();
    scheduleSave();
  }
  // Lokaler Bestand dieses Rechners. In der Desktop-App kann ein gemeinsamer Projektordner an seine Stelle treten.
  const localStore = RohrRunnerStore.create(),
    desktopInvoke = window.__TAURI__?.core?.invoke,
    folderFiles = typeof desktopInvoke === 'function' ? RohrRunnerFolderStore.desktopBackend(desktopInvoke) : null;
  // Änderungen für den Projektordner werden zuerst auf diesem Rechner gesichert.
  const buffer = folderFiles && RohrRunnerFolderBuffer.create();
  let store = localStore,
    folderPeople = [];
  const revisions = new Map(),
    windowId = crypto.randomUUID(),
    channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('rohrrunner.projects') : null;
  let projectHasBeenSaved = false,
    saveQueue = Promise.resolve(),
    conflictId = null,
    conflict = {};
  const SAVE_STATES = {idle: 'Noch nicht gespeichert', saving: 'Speichert …', saved: 'Gespeichert'};
  function setSaveState(kind, text = SAVE_STATES[kind]) {
    const box = $('saveState'),
      dot = document.createElement('i');
    dot.className = kind === 'saved' ? '' : kind;
    box.replaceChildren(dot, ` ${text}`);
    box.title = text;
  }
  /* Zugriff auf Anlagen im gemeinsamen Projektordner. holders enthält die hier nur gelesenen: Inhaber der
     Bearbeitungssperre (null, wenn sie inzwischen frei ist), gelesene und neueste Revision. */
  const holders = new Map(),
    // Kennung dieses Fensters; sie übersteht ein Neuladen, damit die eigene Sperre die eigene bleibt.
    session = (() => {
      try {
        const known = sessionStorage.getItem('rohrrunner.sitzung.v1') || windowId;
        sessionStorage.setItem('rohrrunner.sitzung.v1', known);
        return known;
      } catch {
        return windowId;
      }
    })();
  let lockedId = null;
  const readOnly = () => holders.has(project.id);
  // Gibt die Sperre frei, sobald alles Vorherige gespeichert ist.
  function releaseLock() {
    const id = lockedId,
      owner = store;
    lockedId = null;
    if (id)
      saveQueue = saveQueue
        .catch(() => {})
        .then(() => owner.unlock(id))
        .catch(() => {});
    return saveQueue;
  }
  // Bedienelemente, die das geöffnete Rohrnetz ändern. Ansehen, Exportieren und eigene Standardwerte bleiben möglich.
  const EDITING = [
    '.rail .tool:not([data-tool="select"])',
    '#projectName',
    '#openPdf',
    '#calibrate',
    '.scale-readout',
    '#calculate',
    '#resetSettings',
    '#resetSizing',
    '#panelCalculation .form-grid',
    ...['#terminalList', '#edgeList', '#results', '#materials'].flatMap(list => [`${list} input`, `${list} select`])
  ].join();
  function syncEditing() {
    for (const element of document.querySelectorAll(EDITING)) element.inert = readOnly();
  }
  // Listen und Ergebnisse werden laufend neu gezeichnet.
  new MutationObserver(() => readOnly() && syncEditing()).observe(document.querySelector('.inspector'), {
    childList: true,
    subtree: true
  });
  function syncAccess() {
    if (lockedId && lockedId !== project.id) releaseLock();
    const locked = readOnly();
    document.body.classList.toggle('read-only', locked);
    syncEditing();
    if (locked && tool !== 'select') setTool('select');
    drawLockNotice();
  }
  const clock = time =>
    new Date(time).toLocaleString('de-DE', {
      ...(new Date(time).toDateString() !== new Date().toDateString() && {day: '2-digit', month: '2-digit'}),
      hour: '2-digit',
      minute: '2-digit'
    });
  function holderText(holder) {
    const since = holder.since ? ` seit ${clock(holder.since)}` : '';
    if (holder.me) return `Sie haben diese Anlage${since} an anderer Stelle geöffnet.`;
    const name = holder.name || 'Ein anderer Arbeitsplatz';
    return holder.stale
      ? `${name} hat diese Anlage${since} geöffnet, meldet sich aber nicht mehr.`
      : `${name} bearbeitet diese Anlage${since}.`;
  }
  function drawLockNotice() {
    const access = holders.get(project.id),
      box = $('lockNotice');
    box.hidden = !access;
    if (!access) return;
    const {holder, revision, seen, removed} = access,
      text = removed
        ? 'Diese Anlage wurde inzwischen gelöscht.'
        : holder
          ? `${holderText(holder)} Hier ist sie schreibgeschützt.`
          : 'Diese Anlage ist wieder frei.',
      take = removed
        ? ''
        : !holder
          ? 'Bearbeiten'
          : holder.me
            ? 'Hier weiterbearbeiten'
            : holder.stale
              ? 'Bearbeitung übernehmen'
              : '';
    // Nur Neues schreiben: Der Hinweis wird vorgelesen und laufend geprüft.
    if ($('lockText').textContent !== text) $('lockText').textContent = $('lockText').title = text;
    $('lockTake').hidden = !take;
    $('lockTake').textContent = take;
    $('lockReload').hidden = removed || Boolean(take) || seen === revision;
  }
  function refuseEditing() {
    if (!readOnly()) return false;
    toast($('lockText').textContent);
    return true;
  }
  // Schaltet das geöffnete Rohrnetz auf Lesen um, nachdem jemand anderes es übernommen hat.
  function becomeReader(holder) {
    stopSaveTimers();
    const revision = revisions.get(project.id);
    lockedId = null;
    holders.set(project.id, {holder, revision, seen: revision});
    syncAccess();
    setSaveState('idle', 'Schreibgeschützt');
  }
  async function takeLock() {
    const {id} = project,
      access = holders.get(id);
    if (!access) return;
    const holder = await store.lock(id, {take: true});
    if (holder) {
      holders.set(id, {...access, holder});
      drawLockNotice();
      return;
    }
    // Inzwischen geänderte Anlagen werden vor dem Bearbeiten neu gelesen.
    await openStoredProject(id);
  }
  for (const [id, run] of [
    ['lockTake', takeLock],
    ['lockReload', () => openStoredProject(project.id)],
    ['lockCopy', () => continueAsCopy()]
  ])
    $(id).onclick = async () => {
      const buttons = [...$('lockNotice').querySelectorAll('button')];
      for (const button of buttons) button.disabled = true;
      try {
        await run();
      } catch (error) {
        notifyError(error.message);
      } finally {
        for (const button of buttons) button.disabled = false;
      }
    };
  // Ein geladener Plan oder die Zuordnung zu einem Projekt zählt bereits als Inhalt, auch wenn noch kein Netz
  // gezeichnet ist.
  const nothingToSave = () => !projectHasBeenSaved && !project.nodes.length && !pdfBytes && !project.projectId;
  // Projekt und Kunde des geöffneten Rohrnetzes; null, solange es keinem Kunden zugeordnet ist.
  let assignment = null;
  // Namen aus dem Projektordner gelten vor denen dieses Rechners, damit eine Umbenennung überall ankommt.
  const knownPerson = person =>
    [...folderPeople, ...personProfile.known].find(known => known.id === person?.id) || person || null;
  const availablePeople = () => (store.shared ? folderPeople.filter(person => person.aktiv) : personProfile.known);
  function syncAssignment() {
    const crumb = $('projectCrumb'),
      label = assignment ? `${assignment.customer.name} / ${Model.projectTitle(assignment.project)}` : 'Kunde zuordnen';
    crumb.textContent = label;
    crumb.classList.toggle('assigned', Boolean(assignment));
    crumb.closest('.project-title').classList.toggle('assigned', Boolean(assignment));
    crumb.title = assignment ? `${label} · Angaben bearbeiten` : 'Dieses Rohrnetz einem Kunden und Projekt zuordnen';
    $('projectName').setAttribute('aria-label', assignment ? 'Name der Anlage' : 'Projektname');
  }
  async function reloadAssignment() {
    const {id, projectId} = project,
      next = projectId ? await store.assignment(projectId) : null;
    if (project.id !== id || project.projectId !== projectId) return;
    assignment = next;
    syncAssignment();
  }
  // Angaben für PDF, CSV und Dateinamen.
  function projectDetails() {
    const person = knownPerson(assignment?.project.bearbeiter || project.bearbeiter)?.name || '';
    if (!assignment) return {title: project.name || 'Neues Rohrnetz', person};
    const {customer, project: entry} = assignment;
    return {
      title: Model.projectTitle(entry),
      plant: project.name,
      customer: customer.name,
      customerNumber: customer.number,
      name: entry.name,
      number: entry.number,
      city: entry.city,
      person
    };
  }
  const fileBase = (name, assigned) => (assigned ? `${Model.projectTitle(assigned.project)} - ${name}` : name);
  // Speichervorgang je Rohrnetz: Er bleibt gleich, bis der Ordner einen Stand bestätigt hat.
  const attempts = new Map(),
    // Grundrisse, die sicher im Projektordner liegen.
    placedPlans = new Set();
  function attemptFor(id) {
    if (!attempts.has(id)) attempts.set(id, crypto.randomUUID());
    return attempts.get(id);
  }
  // Hält den Stand des geöffneten Rohrnetzes fest; der Inhalt des Plans folgt über bytes.
  function captureProject() {
    project.name = $('projectName').value.trim() || 'Neues Rohrnetz';
    project.settings = settingsFromUI();
    const bytes = projectPdfBytes();
    bytes.catch(() => {});
    return {
      record: {...clone(project), version: 1, pdfName, pdfKey: pdfBytes ? pdfKey : null},
      bytes,
      changedBy: currentPerson()
    };
  }
  // Sichert eine Änderung für den Projektordner auf diesem Rechner; null, wenn das nicht möglich ist.
  async function keepLocally({record, bytes, changedBy}) {
    const entry = {
      folder: folder.path,
      record,
      revision: revisions.get(record.id),
      attempt: attemptFor(record.id),
      changedBy
    };
    try {
      return await buffer.put(entry, placedPlans.has(record.pdfKey) ? null : await bytes);
    } catch (error) {
      console.warn('Zwischenspeicher ist nicht verfügbar.', error);
      return null;
    }
  }
  function showKept(reason = 'Der Projektordner ist nicht erreichbar.') {
    setSaveState('warn', 'Nur lokal gesichert');
    $('saveState').title =
      `Auf diesem Rechner gesichert, noch nicht im Projektordner. Wird automatisch nachgeholt. (${reason})`;
  }
  function persistProject() {
    if (nothingToSave()) {
      setSaveState('idle');
      return Promise.resolve(false);
    }
    if (readOnly()) return Promise.resolve(false);
    // Der folgende Stand ist der neueste; ein noch laufender Zeitgeber würde ihn nur ein zweites Mal sichern.
    if (store.shared) stopSaveTimers();
    const state = captureProject(),
      {record, changedBy} = state,
      {id} = record,
      target = store,
      path = folder.path,
      kept = target.shared ? keepLocally(state) : null;
    // Bis zur Entscheidung über einen Konflikt bleibt der Projektordner unberührt.
    if (conflictId === id) return Promise.resolve(kept).then(() => false);
    const job = saveQueue
      .catch(() => {})
      .then(async () => {
        const bytes = await state.bytes,
          stamp = await kept;
        try {
          const known = await target.hasPdf(record.pdfKey),
            revision = await target.save(record, {
              pdfBytes: bytes && !known ? new Uint8Array(bytes) : null,
              revision: revisions.get(id),
              changedBy,
              ...(target.shared && {attempt: attemptFor(id), hold: project.id === id})
            });
          revisions.set(id, revision);
          attempts.delete(id);
          channel?.postMessage({type: 'saved', id, windowId});
        } catch (error) {
          if (['ConflictError', 'LockedError'].includes(error.name)) {
            if (project.id === id) showConflict(error);
            return false;
          }
          if (!stamp) throw error;
          if (bytes) await buffer.keepPlan(record.pdfKey, bytes);
          if (project.id === id) {
            projectHasBeenSaved = true;
            showKept(error.message);
            // Eine unterbrochene Netzverbindung kommt oft von selbst wieder.
            if (!scheduleSave.timer) scheduleSave.timer = setTimeout(flushSave, 10000);
          }
          folderLost(error);
          return true;
        }
        if (target.shared) {
          if (record.pdfKey) placedPlans.add(record.pdfKey);
          if (stamp) await buffer.remove(path, id, stamp).catch(() => {});
          folderFound();
        }
        if (project.id === id) {
          projectHasBeenSaved = true;
          lockedId = target.shared ? id : null;
          setSaveState('saved');
        } else if (target.shared) await target.unlock(id).catch(() => {});
        refreshOverview();
        requestPersistentStorage();
        return true;
      });
    saveQueue = job;
    return job;
  }
  // Bittet den Browser einmalig, die Projekte bei Platzmangel nicht zu löschen.
  async function requestPersistentStorage() {
    try {
      if (localStorage.getItem('rohrrunner.persistAsked.v1') || !navigator.storage?.persist) return;
      localStorage.setItem('rohrrunner.persistAsked.v1', '1');
      if (!(await navigator.storage.persisted())) await navigator.storage.persist();
    } catch {}
  }
  function scheduleSave() {
    stopSaveTimers();
    if (nothingToSave()) {
      setSaveState('idle');
      return;
    }
    if (readOnly()) return;
    if (store.shared)
      scheduleSave.keeping = setTimeout(() => {
        scheduleSave.keeping = 0;
        const {id} = project;
        keepLocally(captureProject()).then(stamp => {
          // Bis zum nächsten Versuch, den Ordner zu erreichen, vergehen einige Sekunden.
          if (stamp && project.id === id && folder.state === 'lost' && conflictId !== id) showKept();
        });
      }, 180);
    if (conflictId === project.id) return;
    const lost = store.shared && folder.state === 'lost';
    setSaveState('saving');
    scheduleSave.timer = setTimeout(flushSave, lost ? 10000 : store.saveDelay || 180);
  }
  function stopSaveTimers() {
    clearTimeout(scheduleSave.timer);
    clearTimeout(scheduleSave.keeping);
    scheduleSave.timer = scheduleSave.keeping = 0;
  }
  function flushSave() {
    stopSaveTimers();
    return persistProject().catch(error => {
      setSaveState('warn', 'Speicherung fehlgeschlagen');
      $('saveState').title = error?.message || '';
      if (store.shared) scheduleSave.timer = setTimeout(flushSave, 10000);
    });
  }
  // Beim Schließen oder Wegschalten keine Änderung in der Warteschlange lassen.
  for (const [target, name] of [
    [window, 'pagehide'],
    [document, 'visibilitychange']
  ])
    target.addEventListener(name, () => {
      if (scheduleSave.timer && (name === 'pagehide' || document.visibilityState === 'hidden')) flushSave();
    });
  /* Der gespeicherte Stand passt nicht mehr zu dem hier. error.holder: Jemand anderes bearbeitet die Anlage inzwischen,
     error.removed: Sie wurde gelöscht. In beiden Fällen lässt sie sich nicht überschreiben. */
  function showConflict({holder = null, removed = false} = {}) {
    conflictId = project.id;
    conflict = {holder, removed};
    clearTimeout(scheduleSave.timer);
    scheduleSave.timer = 0;
    holders.delete(project.id);
    syncAccess();
    const {shared} = store;
    setSaveState('warn', `Nicht gespeichert: ${shared ? 'anderer Arbeitsplatz' : 'anderes Fenster'}`);
    $('conflictText').textContent = removed
      ? 'Diese Anlage oder ihr Projekt wurde inzwischen gelöscht. Ihr Stand ist auf diesem Rechner gesichert.'
      : holder
        ? `${holder.me ? 'Sie haben' : `${holder.name || 'Ein anderer Arbeitsplatz'} hat`} diese Anlage inzwischen ${holder.me ? 'an anderer Stelle geöffnet' : 'übernommen'}. Ihr Stand ist auf diesem Rechner gesichert und noch nicht im Projektordner.`
        : `Dieses Projekt wurde ${shared ? 'an einem anderen Arbeitsplatz' : 'in einem anderen Fenster'} geändert. Hier wird bis zur Entscheidung nicht mehr gespeichert.`;
    $('conflictNotice').querySelector('[data-conflict="overwrite"]').hidden = Boolean(holder || removed);
    // Meist hält nur das eigene, abgestürzte Fenster die Sperre noch.
    $('conflictNotice').querySelector('[data-conflict="take"]').hidden = !holder?.me;
    $('conflictNotice').querySelector('[data-conflict="copy"]').className = holder?.me ? 'secondary' : 'primary';
    $('conflictNotice').querySelector('[data-conflict="reload"]').textContent = removed
      ? 'Eigenen Stand verwerfen'
      : 'Anderen Stand laden';
    $('conflictNotice').classList.remove('hidden');
  }
  function clearConflict() {
    conflictId = null;
    $('conflictNotice').classList.add('hidden');
  }
  // Führt das geöffnete Rohrnetz unter eigenem Namen neben dem vorhandenen weiter.
  async function continueAsCopy() {
    const id = project.id,
      path = folder.path;
    releaseLock();
    holders.delete(id);
    project.id = 'rr-' + crypto.randomUUID();
    projectHasBeenSaved = false;
    setProjectName(`${$('projectName').value.trim() || 'Neues Rohrnetz'} · Kopie`);
    if (project.projectId && !(await store.assignment(project.projectId).catch(() => assignment))) {
      project.projectId = null;
      assignment = null;
      syncAssignment();
    }
    syncAccess();
    // Erst wenn die Kopie gesichert ist, darf der Stand unter der alten Kennung weichen.
    if ((await persistProject()) && store.shared) await buffer.remove(path, id).catch(() => {});
  }
  $('conflictNotice').addEventListener('click', async event => {
    const action = event.target.dataset.conflict;
    if (!action) return;
    const {id} = project,
      before = conflict;
    if (
      before.removed &&
      action === 'reload' &&
      !(await confirmInApp(
        'Eigenen Stand verwerfen',
        `Ihren Stand von „${project.name}“ endgültig verwerfen?`,
        'Verwerfen'
      ))
    )
      return;
    clearConflict();
    try {
      if (before.removed && action === 'reload') {
        await buffer.remove(folder.path, id);
        resetProject();
        showOverview({canReturn: false});
        return;
      }
      if (action === 'reload') {
        await openStoredProject(id, {discardLocal: true});
        return;
      }
      if (action === 'copy') {
        await continueAsCopy();
        return;
      }
      if (action === 'take') {
        // Hat die andere Stelle inzwischen etwas gespeichert, fragt der Vergleich der Stände danach noch einmal.
        const holder = await store.lock(id, {take: true});
        if (holder) showConflict({holder});
        else await persistProject();
        return;
      }
      // Der überschriebene Stand bleibt im Projektordner als Sicherungsstand erhalten.
      if (store.shared) await store.snapshot(id);
      revisions.delete(id);
      await persistProject();
    } catch (error) {
      if (store.shared && project.id === id) showConflict(before);
      notifyError('Konflikt konnte nicht gelöst werden: ' + (error?.message || error));
    }
  });
  if (channel)
    channel.onmessage = ({data}) => {
      if (data?.windowId === windowId) return;
      if (data?.type === 'stock') {
        refreshOverview();
        reloadAssignment();
      }
      if (data?.type === 'saved') {
        refreshOverview();
        if (data.id === project.id && projectHasBeenSaved) showConflict();
      }
      if (data?.id !== project.id || !projectHasBeenSaved) return;
      if (data.type === 'opened') channel.postMessage({type: 'alreadyOpen', id: project.id, windowId});
      if (data.type === 'alreadyOpen')
        toast('Dieses Projekt ist auch in einem anderen Fenster geöffnet. Nur in einem Fenster bearbeiten.');
    };
  function abortWorkerJobs() {
    const busy = pending.size > 0;
    pending.clear();
    if (busy && worker) {
      worker.terminate();
      worker = null;
    }
  }
  function setCalculating(busy) {
    $('calculate').disabled = busy;
    $('calculate').innerHTML = busy
      ? '<span>Berechnung läuft …</span><b class="spinner">◌</b>'
      : '<span>Netz berechnen</span>';
  }
  function stopPreviousCalculation() {
    runId++;
    clearInterval(calculationStatusTimer);
    calculationStatusTimer = null;
    abortWorkerJobs();
    setCalculating(false);
  }
  function clearResultsView() {
    $('results').dataset.hasResult = '';
    $('results').innerHTML =
      '<div class="result-placeholder"><span>◌</span><p>Berechnung starten, um Rohrgrößen und Druckverluste zu ermitteln.</p></div>';
    $('materials').innerHTML =
      '<div class="result-placeholder"><span>◌</span><p>Nach der Berechnung erscheinen hier die summierten Materialgrößen.</p></div>';
    $('issues').replaceChildren();
    $('issues').classList.add('hidden');
    $('resultNotices').replaceChildren();
    $('resultNotices').classList.add('hidden');
    $('calculationError').replaceChildren();
    $('calculationError').classList.add('hidden');
    syncCsvButtons();
  }
  function startEmpty() {
    project = fresh();
    multiSelection.clear();
    projectHasBeenSaved = false;
    pdfName = '';
    pdfKey = null;
    pdfBytes = null;
    releasePdfStates();
    setProjectName(project.name);
    renderAll();
  }
  // Bezeichnung des Mediums wie im Auswahlfeld der Berechnung.
  function mediumLabel(settings) {
    const secondary = settings.mode === 'secondary',
      key = secondary ? 'secondaryFluid' : 'fluid',
      value = settings[key] || defaults[key];
    return (
      [...document.querySelectorAll(`[data-setting="${key}"] option`)].find(option => option.value === value)
        ?.textContent || value
    );
  }
  const RESULT_LABELS = {
    none: 'Noch nicht berechnet',
    stale: 'Berechnung veraltet',
    notice: 'Berechnung aktuell, Hinweise prüfen',
    current: 'Berechnung aktuell'
  };
  function resultState(record) {
    const state = record.summary
      ? record.summary.result
      : !record.lastResult
        ? 'none'
        : !storedResultUsable(record)
          ? 'stale'
          : RiserReview.assess(record.edges, record.lastResult).state === 'open'
            ? 'notice'
            : 'current';
    return {state, label: RESULT_LABELS[state] || RESULT_LABELS.none};
  }
  // Kopfdaten für die Übersicht des Projektordners; dort werden keine ganzen Rohrnetze gelesen.
  function summarize(record) {
    const {mode, fluid, secondaryFluid} = record.settings || {},
      terminals = record.nodes.filter(node => node.type === 'endpoint');
    return {
      mode,
      fluid,
      secondaryFluid,
      terminals: terminals.length,
      coolingKW: terminals.reduce((sum, node) => sum + (Number(node.coolingKW) || 0), 0),
      result: resultState({...record, summary: null}).state
    };
  }
  async function loadStock() {
    if (!store.shared) return store.inventory();
    // Zuerst das Lokale: Es ist auch ohne Verbindung zu sehen.
    await refreshKept();
    let inventory;
    try {
      inventory = await store.inventory();
    } catch (error) {
      folderLost(error);
      throw error;
    }
    try {
      folderPeople = await store.people();
    } catch (error) {
      notifyError(error.message);
    }
    return {...inventory, people: folderPeople, shared: true};
  }
  const overview = $('overview'),
    projectOverview = RohrRunnerOverview.create({
      load: loadStock,
      recover: () =>
        store.shared
          ? [
              {label: 'Erneut verbinden', run: () => reconnectFolder()},
              {label: 'Projektordner ändern', run: () => folderSetup.open()}
            ]
          : [{label: 'Erneut versuchen', run: () => projectOverview.refresh()}],
      helpers: {
        mediumLabel,
        resultState,
        person: knownPerson
      },
      act: manageProject,
      manage: manageStock,
      people: availablePeople,
      me: currentPerson,
      kept: () => keptEntries,
      // Ein noch leeres neues Projekt ist nicht Teil des Bestands.
      currentId: () => (projectHasBeenSaved ? project.id : null)
    });
  const overviewOpen = () => !overview.hidden;
  // Der Bestand wird nur gelesen, wenn er zu sehen ist; das automatische Speichern läuft sonst ohne ihn.
  function refreshOverview() {
    if (overviewOpen()) projectOverview.refresh();
  }
  // canReturn: Hinter der Übersicht liegt ein Rohrnetz, zu dem man zurückkehren kann.
  function showOverview({canReturn = true} = {}) {
    if (overviewOpen()) {
      $('overviewSearch').focus();
      $('overviewSearch').select();
      return;
    }
    $('overviewClose').hidden = !canReturn;
    overview.hidden = false;
    syncOverviewModal();
    // Letzte Änderungen gehören in die Übersicht; das Speichern liest sie anschließend neu ein.
    if (scheduleSave.timer) flushSave();
    projectOverview.open();
  }
  function hideOverview() {
    if (!overviewOpen()) return;
    overview.hidden = true;
    syncOverviewModal();
    fitSurface();
  }
  // Liefert 'accept', 'alternative' oder '' bei Abbruch.
  function chooseInApp(title, message, acceptLabel, alternativeLabel = '') {
    const dialog = $('confirmDialog');
    $('confirmTitle').textContent = title;
    $('confirmMessage').textContent = message;
    $('confirmAccept').textContent = acceptLabel;
    $('confirmAlternative').textContent = alternativeLabel;
    $('confirmAlternative').hidden = !alternativeLabel;
    return new Promise(resolve => {
      dialog.returnValue = '';
      dialog.addEventListener(
        'close',
        () => resolve(['accept', 'alternative'].includes(dialog.returnValue) ? dialog.returnValue : ''),
        {once: true}
      );
      $('confirmAccept').onclick = () => dialog.close('accept');
      $('confirmAlternative').onclick = () => dialog.close('alternative');
      dialog.showModal();
    });
  }
  const confirmInApp = async (title, message, acceptLabel) =>
    (await chooseInApp(title, message, acceptLabel)) === 'accept';
  function storedResultUsable(candidate) {
    return !!(
      candidate.lastResult &&
      !candidate.resultStale &&
      // Ältere Ergebnisse prüften Steigleitungen nicht auf die Höchstgeschwindigkeit.
      !candidate.lastResult.rows?.some(row => row.riserLengthM > 0 && !Number.isFinite(row.riserVelocityMaxMS)) &&
      !candidate.lastResult.issues?.some(
        issue =>
          (issue.type === 'velocity' && !issue.edgeId) ||
          // Ältere Ergebnisse ordneten Steigleitungswarnungen den Kühlstellen zu.
          (issue.type === 'oil-return' && issue.targetId) ||
          (['suction', 'liquid', 'phase'].includes(issue.type) && !issue.edgeIds)
      )
    );
  }
  async function switchProject(
    next,
    {
      saved = false,
      bytes = null,
      pdfLabel = '',
      storedPdfKey = null,
      name = '',
      storedResult = false,
      assigned = null
    } = {}
  ) {
    const prepared = bytes ? await preparePdfDocument(bytes) : null;
    const previous = {
      project,
      assigned: assignment,
      saved: projectHasBeenSaved,
      history,
      future,
      selection,
      pdf,
      pdfPage,
      pdfBytes,
      pdfName,
      pdfKey,
      renderViewport,
      zoom: zoomTarget,
      pan: {...panTarget},
      settings: settingsFromUI(),
      name: $('projectName').value,
      storedResult: $('results').dataset.hasResult === '1' && storedResultUsable(project)
    };
    const applyState = state => {
      stopSaveTimers();
      stopPreviousCalculation();
      pdfRenderTask?.cancel();
      cancelAnimationFrame(zoomFrame);
      zoomFrame = 0;
      project = state.project;
      assignment = state.assigned;
      syncAssignment();
      clearConflict();
      projectHasBeenSaved = state.saved;
      syncAccess();
      history = state.history;
      future = state.future;
      selection = state.selection;
      multiSelection.clear();
      pdf = state.pdf;
      pdfPage = state.pdfPage;
      pdfBytes = state.pdfBytes;
      pdfName = state.pdfName;
      pdfKey = state.pdfKey;
      renderViewport = state.renderViewport;
      zoom = zoomTarget = state.zoom;
      pan = {...state.pan};
      panTarget = {...state.pan};
      if (!pdf) {
        canvas.width = 1;
        canvas.height = 1;
      }
      $('pageLabel').textContent = pdf ? `${pdfName} · Seite 1` : 'Netzwerk 01';
      setProjectName(state.name);
      applySettingsToUI(state.settings || {});
      updateHistoryButtons();
      clearResultsView();
      renderAll();
      updateScale();
      fitSurface();
      if (state.storedResult && storedResultUsable(project)) showResult(project.lastResult);
      else invalidate();
    };
    try {
      applyState({
        project: next,
        assigned,
        saved,
        history: [],
        future: [],
        selection: null,
        pdf: prepared?.pdf || null,
        pdfPage: prepared?.page || null,
        pdfBytes: prepared?.bytes || null,
        pdfName: pdfLabel,
        pdfKey: prepared ? storedPdfKey || uid('pdf') : null,
        renderViewport: prepared?.viewport || null,
        zoom: 1,
        pan: {x: 0, y: 0},
        // Ältere Projekte ohne Angabe behalten ihre damaligen Vorgaben und damit ihr Ergebnis.
        settings: {superheatK: 25, usefulSuperheatK: null, minPartLoadPercent: null, ...next.settings},
        name,
        storedResult
      });
    } catch (error) {
      Promise.resolve(prepared?.pdf?.destroy?.()).catch(() => {});
      try {
        applyState(previous);
      } catch {}
      throw error;
    }
    if (previous.pdf && previous.pdf !== pdf) Promise.resolve(previous.pdf.destroy?.()).catch(() => {});
    releasePdfStates(pdf);
    pdfStates.set(pdfId, currentPdfState());
  }
  // discardLocal: Auf diesem Rechner gesicherte, nicht übertragene Änderungen verwerfen.
  async function openStoredProject(id, {discardLocal = false} = {}) {
    const {shared} = store,
      path = folder.path,
      kept = shared && !discardLocal ? await buffer.get(path, id) : null;
    if (kept) {
      await openKeptProject(kept);
      return;
    }
    // Erst sperren, dann lesen: Der gelesene Stand ist damit der neueste.
    const holder = shared ? await store.lock(id) : null,
      wasOpen = project.id === id;
    let record;
    try {
      record = await store.get(id);
      if (!record) throw new Error('Projekt wurde nicht gefunden.');
      const {pdfBytes: bytes, pdfName: label, pdfKey: key, revision, updatedAt, version, changedBy, ...next} = record,
        assigned = next.projectId ? await store.assignment(next.projectId) : null;
      if (holder) holders.set(id, {holder, revision, seen: revision});
      else holders.delete(id);
      await switchProject(next, {
        assigned,
        saved: true,
        bytes: bytes ? new Uint8Array(bytes).buffer : null,
        pdfLabel: label || '',
        storedPdfKey: key,
        name: next.name || 'Neues Rohrnetz',
        storedResult: true
      });
      revisions.set(id, revision);
      attempts.delete(id);
      if (shared && key) placedPlans.add(key);
    } catch (error) {
      if (!wasOpen) {
        holders.delete(id);
        if (shared && !holder) store.unlock(id).catch(() => {});
      }
      throw error;
    }
    if (shared) {
      lockedId = holder ? null : id;
      if (discardLocal) await buffer.remove(path, id);
    }
    // Öffnen ist keine Änderung: Ohne diese Zeilen erhielte jeder, der die Anlage gerade bearbeitet, einen Konflikt.
    stopSaveTimers();
    if (holder) setSaveState('idle', 'Schreibgeschützt');
    else setSaveState('saved');
    channel?.postMessage({type: 'opened', id, windowId});
  }
  // Öffnet einen Stand, der es noch nicht in den Projektordner geschafft hat, und überträgt ihn.
  async function openKeptProject({id, record, revision, attempt, pdfBytes: ownBytes}) {
    const {pdfName: label, pdfKey: key, version, ...next} = record;
    let bytes = ownBytes;
    if (key && !bytes)
      try {
        bytes = (await store.get(id))?.pdfBytes;
      } catch {}
    if (key && !bytes) throw new Error('Der Grundriss ist erst wieder mit dem Projektordner verfügbar.');
    await switchProject(next, {
      assigned: next.projectId ? await store.assignment(next.projectId).catch(() => null) : null,
      saved: true,
      bytes: bytes ? new Uint8Array(bytes).buffer : null,
      pdfLabel: label || '',
      storedPdfKey: key,
      name: next.name || 'Neues Rohrnetz',
      storedResult: true
    });
    holders.delete(id);
    syncAccess();
    if (revision === undefined) revisions.delete(id);
    else revisions.set(id, revision);
    if (attempt) attempts.set(id, attempt);
    await flushSave();
  }
  // Sichert das geöffnete Rohrnetz, bevor ein anderes an seine Stelle tritt.
  async function leaveProject() {
    const undecided = () => {
      if (conflictId === project.id)
        throw new Error(
          `Es wurde ${store.shared ? 'an einem anderen Arbeitsplatz' : 'in einem anderen Fenster'} geändert. Zuerst im Rohrnetz entscheiden, welcher Stand gilt.`
        );
    };
    undecided();
    await persistProject();
    undecided();
  }
  async function activateProject(id) {
    if (id === project.id) {
      hideOverview();
      return;
    }
    try {
      await leaveProject();
    } catch (error) {
      notifyError('Aktuelles Projekt konnte nicht gespeichert werden; Wechsel abgebrochen. ' + (error?.message || ''));
      return;
    }
    try {
      await openStoredProject(id);
      hideOverview();
      focusStage();
    } catch (error) {
      notifyError(
        'Projekt konnte nicht geöffnet werden; das bisherige Projekt bleibt geöffnet. ' + (error?.message || '')
      );
    }
  }
  async function restoreProjects() {
    try {
      const legacy = localStorage.getItem(STORAGE);
      if (legacy && !(await store.list()).length) {
        await store.save({...JSON.parse(legacy), pdfName: '', pdfKey: null});
        localStorage.removeItem(STORAGE);
      }
      refreshOverview();
      if (nothingToSave()) setSaveState('idle');
    } catch (error) {
      setSaveState('warn', 'Speicher nicht verfügbar');
      console.error(error);
    }
  }
  function syncCalculationMode() {
    const secondary = document.querySelector('[data-setting="mode"]')?.value === 'secondary';
    const secondaryFluid = document.querySelector('[data-setting="secondaryFluid"]')?.value;
    const refrigerantKeys = new Set([
      'fluid',
      'evaporationC',
      'condensationC',
      'superheatK',
      'usefulSuperheatK',
      'subcoolingK',
      'suctionLimitK',
      'liquidLimitK',
      'minVelocityMS',
      'minPartLoadPercent',
      'maxVelocityMS',
      'designPressureBar',
      'roughnessMicroM'
    ]);
    const secondaryKeys = new Set([
      'secondaryFluid',
      'glycolConcentrationMassPercent',
      'supplyTemperatureC',
      'returnTemperatureC',
      'secondaryPipeSeries',
      'secondaryPressureLimitKPa',
      'secondaryMaxVelocityMS',
      'secondaryRoughnessMicroM'
    ]);
    for (const input of document.querySelectorAll('[data-setting]')) {
      const key = input.dataset.setting,
        hidden = refrigerantKeys.has(key) ? secondary : secondaryKeys.has(key) ? !secondary : false;
      input
        .closest('label')
        ?.classList.toggle(
          'hidden',
          hidden || (key === 'glycolConcentrationMassPercent' && secondaryFluid === 'WATER')
        );
    }
    $('refrigerantModelNote').classList.toggle(
      'hidden',
      secondary ||
        !['R134A', 'R404A', 'R407C', 'R449A', 'R452A'].includes(document.querySelector('[data-setting="fluid"]')?.value)
    );
    $('usefulSuperheatNote').classList.toggle('hidden', secondary);
    $('partLoadNote').classList.toggle('hidden', secondary);
    $('secondaryFreezeNote').classList.toggle('hidden', !secondary);
    $('freezeTemperatureField').classList.toggle('hidden', !secondary);
    const concentrationInput = document.querySelector('[data-setting="glycolConcentrationMassPercent"]'),
      concentrationLabel = $('glycolConcentrationLabel');
    let info;
    try {
      info = RohrStoffdaten.secondaryInfo(secondaryFluid);
    } catch {}
    if (info) {
      concentrationInput.min = info.min;
      concentrationInput.max = info.max;
      concentrationInput.step = info.manufacturer ? '0.1' : '0.01';
      concentrationLabel.childNodes[0].textContent = `Konzentration (${info.basis})`;
      if (concentrationInput.value.trim() !== '')
        concentrationInput.value = Math.max(info.min, Math.min(info.max, Number(concentrationInput.value) || info.min));
      $('secondaryFreezeNote').textContent = info.manufacturer
        ? `${info.name}: Konzentration in Vol.-%. Herstellerdaten: ${info.source}${info.recommendedMin ? ` Empfohlene Mindestkonzentration: ${info.recommendedMin} Vol.-%.` : ''}`
        : 'Stoffwerte stammen aus dem CoolProp-Modell; Handelsinhibitoren sind nicht enthalten.';
    }
    $('freezeTemperatureDisplay').disabled = secondaryFluid === 'WATER';
    updateFreezeTemperature();
    document
      .querySelectorAll('.terminal-riser,.terminal-riser-length')
      .forEach(row => row.classList.toggle('hidden', secondary));
  }
  function migrateTerminalRisers() {
    for (const node of project.nodes.filter(item => item.type === 'endpoint')) {
      const edge = project.edges.find(item => item.from === node.id || item.to === node.id);
      if (!edge) continue;
      if (Number(node.extraLengthM) > 0)
        edge.extraLengthM = (Number(edge.extraLengthM) || 0) + Number(node.extraLengthM);
      if (node.suctionRiser && Number(node.riserLengthM) > 0) {
        edge.pipeRiser = true;
        edge.pipeRiserLengthM = (Number(edge.pipeRiserLengthM) || 0) + Number(node.riserLengthM);
      } else if (node.suctionRiser !== false && edge.suctionRiser && Number(edge.riserLengthM) > 0) {
        edge.pipeRiser = true;
        edge.pipeRiserLengthM = (Number(edge.pipeRiserLengthM) || 0) + Number(edge.riserLengthM);
      }
      delete node.extraLengthM;
      delete node.suctionRiser;
      delete node.riserLengthM;
      delete edge.suctionRiser;
      delete edge.riserLengthM;
    }
    for (const edge of project.edges.filter(item => item.suctionRiser)) {
      if (Number(edge.riserLengthM) > 0) {
        edge.pipeRiser = true;
        edge.pipeRiserLengthM = (Number(edge.pipeRiserLengthM) || 0) + Number(edge.riserLengthM);
      }
      delete edge.suctionRiser;
      delete edge.riserLengthM;
    }
  }
  function migrateStartName() {
    for (const node of project.nodes) if (node.type === 'start' && node.name === 'Verbund') node.name = 'Start';
  }
  function renderAll() {
    migrateStartName();
    migrateTerminalRisers();
    drawNetwork();
    renderTerminals();
    renderEdges();
    $('networkCount').textContent = `${project.nodes.length} Knoten · ${project.edges.length} Leitungen`;
    syncCalculationMode();
    updateSelection();
    updateCanvasGuide();
  }
  function updateCanvasGuide() {
    const guide = $('canvasGuide');
    if (!guide) return;
    if (readOnly()) {
      guide.classList.add('hidden');
      return;
    }
    const hasStart = project.nodes.some(n => n.type === 'start'),
      hasEndpoint = project.nodes.some(n => n.type === 'endpoint'),
      hasEdge = project.edges.length > 0;
    let text = '';
    if (tool === 'pipe')
      text =
        'Leitung frei oder an einem Anschluss beginnen. Kreuzungen bleiben unverbunden; Start und Kühlstellen können später folgen.';
    else if (!hasStart)
      text =
        tool === 'start'
          ? 'Klick in die Fläche setzt den Start.'
          : 'Werkzeug „Start“ wählen und in die Fläche klicken.';
    else if (!hasEndpoint)
      text =
        tool === 'endpoint'
          ? 'Klick in die Fläche setzt eine Kühlstelle.'
          : 'Werkzeug „Kühlstelle“ wählen und Kühlstellen setzen.';
    else if (!hasEdge)
      text =
        tool === 'endpoint'
          ? 'Weitere Kühlstellen setzen oder mit Werkzeug „Leitung“ verbinden.'
          : tool === 'pipe'
            ? 'Start anklicken, Ecken setzen und die Leitung an einer Kühlstelle beenden.'
            : 'Werkzeug „Leitung“ wählen und Start mit den Kühlstellen verbinden.';
    if (guide.textContent !== text) guide.textContent = text;
    guide.classList.toggle('hidden', !text);
  }
  function ptScreen(point) {
    return `${point.x},${point.y}`;
  }
  function edgePoints(edge) {
    return (
      edge.points ||
      [project.nodes.find(n => n.id === edge.from), project.nodes.find(n => n.id === edge.to)].filter(Boolean)
    );
  }
  // Gemessen wird mit derselben Schrift, mit der der Plan beschriftet ist.
  const labelFont = getComputedStyle(document.documentElement).getPropertyValue('--sans').trim() || 'sans-serif';
  document.fonts?.ready.then(() => drawNetwork());
  function labelWidth(text, fontSize = 10) {
    ctx.font = `600 ${fontSize}px "RohrRunner Sans", system-ui, sans-serif`;
    return Math.ceil(ctx.measureText(text).width) + 4;
  }
  function overlaps(a, b, pad = 2) {
    return a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
  }
  function markerRadiusPx(type) {
    const factor = Math.max(0.8, Math.min(1.45, Math.sqrt(zoom)));
    return (type === 'start' ? 6 : type === 'junction' ? 3.5 : 4.5) * factor;
  }
  function crossesSegment(box, line) {
    const {a, b} = line;
    if (Math.abs(a.y - b.y) < 1e-6)
      return (
        a.y >= box.top &&
        a.y <= box.bottom &&
        Math.max(Math.min(a.x, b.x), box.left) <= Math.min(Math.max(a.x, b.x), box.right)
      );
    return (
      a.x >= box.left &&
      a.x <= box.right &&
      Math.max(Math.min(a.y, b.y), box.top) <= Math.min(Math.max(a.y, b.y), box.bottom)
    );
  }
  function labelBox(x, y, width, height) {
    return {left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2};
  }
  function appendSvgLabel(parent, text, x, y, scale, fontScale, className, key, leader = null) {
    const group = document.createElementNS(svgNS, 'g');
    group.classList.add(className);
    if (!pdf || (renderViewport && (x < 0 || y < 0 || x > renderViewport.width || y > renderViewport.height)))
      group.classList.add('outside-pdf');
    group.dataset.labelKey = key;
    group.setAttribute('pointer-events', 'none');
    if (leader) {
      const line = document.createElementNS(svgNS, 'line');
      line.classList.add('annotation-leader');
      line.setAttribute('x1', leader.x);
      line.setAttribute('y1', leader.y);
      line.setAttribute('x2', x);
      line.setAttribute('y2', y);
      line.style.strokeWidth = String(1 / scale);
      line.dataset.labelLeader = key;
      parent.insertBefore(line, parent.querySelector('.network-node,[data-label-key]'));
    }
    const label = document.createElementNS(svgNS, 'text');
    label.textContent = text;
    label.setAttribute('x', x);
    label.setAttribute('y', y);
    label.setAttribute('text-anchor', 'middle');
    label.setAttribute('dominant-baseline', 'central');
    label.style.fontSize = `${(10 * fontScale) / scale}px`;
    label.style.strokeWidth = `${2.4 / scale}px`;
    group.append(label);
    parent.append(group);
  }
  const RISER_RADIUS_PX = 8;
  // Der Kälteträgerkreis kennt keine Steigleitungen, siehe shownRiserLength.
  function riserMarkers() {
    return currentSettings.mode === 'secondary' ? [] : Editor.riserMarkers(project, edgePoints);
  }
  function appendRiserMarker(marker) {
    const edge = project.edges.find(item => item.id === marker.edgeId),
      ok = riserSuccess(edge, project.lastResult),
      name = id => project.nodes.find(node => node.id === id)?.name || id,
      group = document.createElementNS(svgNS, 'g'),
      title = document.createElementNS(svgNS, 'title'),
      hit = document.createElementNS(svgNS, 'circle'),
      circle = document.createElementNS(svgNS, 'circle'),
      text = document.createElementNS(svgNS, 'text');
    group.classList.add('riser-marker');
    group.classList.toggle('success', ok);
    group.dataset.riser = edge.id;
    group.setAttribute('transform', `translate(${marker.x} ${marker.y})`);
    title.textContent = riserText(edge, ok);
    hit.classList.add('riser-hit');
    circle.classList.add('riser-circle');
    group.classList.toggle('double', Boolean(marker.double));
    text.textContent = marker.double ? 'S+' : 'S';
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    group.append(title, hit, circle, text);
    // Zeichenwerkzeuge treffen unter der Markierung weiterhin die Leitung.
    if (tool === 'select') {
      group.classList.add('clickable');
      group.setAttribute('tabindex', '0');
      group.setAttribute('role', 'button');
      group.setAttribute('aria-label', `${riserText(edge, ok)}: ${name(edge.from)} zu ${name(edge.to)}`);
      const open = e => {
        e.stopPropagation();
        selection = {kind: 'edge', id: edge.id};
        updateSelection();
        drawNetwork();
        openRiserDialog(edge);
      };
      group.addEventListener('click', open);
      group.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        open(e);
      });
    }
    net.append(group);
  }
  function layoutNetworkLabels(bounds = null) {
    const scale = Math.max(0.001, baseScale * zoom),
      fontPx = Math.max(9.5, Math.min(14, 10.5 * Math.sqrt(zoom))),
      fontScale = fontPx / 10,
      height = fontPx * 1.4,
      lines = [];
    for (const edge of project.edges) {
      const points = edgePoints(edge);
      for (let i = 1; i < points.length; i++)
        lines.push({
          edgeId: edge.id,
          a: {x: points[i - 1].x * scale, y: points[i - 1].y * scale},
          b: {x: points[i].x * scale, y: points[i].y * scale}
        });
    }
    const occupied = [];
    for (const node of project.nodes) {
      const x = node.x * scale,
        y = node.y * scale,
        radius = markerRadiusPx(node.type) + 1;
      occupied.push({left: x - radius, right: x + radius, top: y - radius, bottom: y + radius});
    }
    for (const marker of riserMarkers()) {
      const x = marker.x * scale,
        y = marker.y * scale,
        radius = RISER_RADIUS_PX + 1;
      occupied.push({left: x - radius, right: x + radius, top: y - radius, bottom: y + radius});
    }
    const rowsByEdge = new Map();
    if (!dirty && !project.resultStale && project.lastResult?.rows)
      for (const row of project.lastResult.rows) {
        if (!rowsByEdge.has(row.edgeId)) rowsByEdge.set(row.edgeId, {});
        rowsByEdge.get(row.edgeId)[row.type] = row;
      }
    const specs = [];
    for (const edge of project.edges) {
      const points = edgePoints(edge);
      if (points.length < 2) continue;
      const rows = rowsByEdge.get(edge.id) || {},
        suction = rows.suction && displaySizeLabel(rows.suction),
        liquid = rows.liquid && displaySizeLabel(rows.liquid),
        inch = project.lastResult?.fluid === 'R744',
        shortSize = value =>
          value
            ?.replace(/\s*×\s*/g, '×')
            .replace(/\s*mm$/, '')
            .replace(/\s+/g, '') || '',
        dimension = inch
          ? [suction, liquid].filter(Boolean).join(' / ')
          : [suction && shortSize(suction), liquid && shortSize(liquid)].filter(Boolean).join(' / ') +
            (suction || liquid ? ' mm' : ''),
        measured = rows.suction?.lengthM ?? rows.liquid?.lengthM,
        length = Number.isFinite(measured) ? measured : edgeLengthM(edge),
        lengthText = Number.isFinite(length) ? `${format(length, 1)} m` : '';
      const segments = points
        .slice(1)
        .map((p, i) => {
          const a = points[i],
            dx = p.x - a.x,
            dy = p.y - a.y,
            len = Math.hypot(dx, dy);
          return {a, b: p, len, tx: dx / len, ty: dy / len, nx: -dy / len, ny: dx / len};
        })
        .filter(segment => segment.len > 0)
        .sort((a, b) => b.len - a.len);
      if (!segments.length) segments.push({a: points[0], b: points[0], len: 0, tx: 1, ty: 0, nx: 0, ny: 1});
      specs.push({edge, dimension, lengthText, segments});
    }
    const annotations = [],
      fits = box =>
        (!bounds ||
          (box.left >= bounds.left &&
            box.right <= bounds.right &&
            box.top >= bounds.top &&
            box.bottom <= bounds.bottom)) &&
        !occupied.some(other => overlaps(box, other)) &&
        !lines.some(line => crossesSegment(box, line));
    const place = (spec, text, key, mandatory) => {
      if (!text) return;
      let preferred = true;
      const width = labelWidth(text, fontPx),
        tryPoint = (x, y, anchor) => {
          const displaced = !preferred;
          preferred = false;
          const box = labelBox(x, y, width, height);
          if (!fits(box)) return false;
          occupied.push(box);
          annotations.push({
            edgeId: spec.edge.id,
            key,
            text,
            width,
            x: x / scale,
            y: y / scale,
            leader: key === 'dimension' && displaced ? {x: anchor.x, y: anchor.y} : null
          });
          return true;
        };
      for (const segment of spec.segments) {
        const vertical = Math.abs(segment.ty) > 0.5,
          normal = (vertical ? width : height) / 2 + 4;
        for (const fraction of [0.5, 0.25, 0.75]) {
          const anchor = {
            x: segment.a.x + (segment.b.x - segment.a.x) * fraction,
            y: segment.a.y + (segment.b.y - segment.a.y) * fraction
          };
          for (const side of key === 'dimension' ? [1, -1] : [-1, 1]) {
            const x = anchor.x * scale + segment.nx * normal * side,
              y = anchor.y * scale + segment.ny * normal * side;
            if (tryPoint(x, y, anchor)) return;
          }
        }
      }
      if (!mandatory) return;
      const segment = spec.segments[0],
        anchor = {x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2},
        cx = anchor.x * scale,
        cy = anchor.y * scale;
      for (let ring = 1; ring <= 60; ring++) {
        const dy = height * ring + 6 * ring,
          dx = (width / 2 + 8) * ring;
        for (const [x, y] of [
          [cx, cy - dy],
          [cx, cy + dy],
          [cx - dx, cy],
          [cx + dx, cy],
          [cx - dx, cy - dy],
          [cx + dx, cy - dy],
          [cx - dx, cy + dy],
          [cx + dx, cy + dy]
        ])
          if (tryPoint(x, y, anchor)) return;
      }
      if (!bounds) {
        let x =
            Math.max(cx, ...occupied.map(box => box.right), ...lines.flatMap(line => [line.a.x, line.b.x])) +
            width / 2 +
            10,
          y = cy;
        while (!tryPoint(x, y, anchor)) y += height + 6;
      }
    };
    for (const spec of specs) place(spec, spec.dimension, 'dimension', true);
    const nodeLabels = new Map(),
      diagonals = [
        {x: -1, y: -1},
        {x: 1, y: -1},
        {x: -1, y: 1},
        {x: 1, y: 1}
      ];
    for (const node of [...project.nodes].sort((a, b) => (a.type === 'endpoint') - (b.type === 'endpoint'))) {
      const directions = [];
      for (const edge of project.edges) {
        if (edge.from !== node.id && edge.to !== node.id) continue;
        const points = edgePoints(edge),
          ordered = edge.from === node.id ? points : [...points].reverse(),
          next = ordered.find(point => Math.hypot(point.x - node.x, point.y - node.y) > 1);
        if (next) directions.push({x: Math.sign(next.x - node.x), y: Math.sign(next.y - node.y)});
      }
      const name = node.name || node.type,
        width = Math.max(20, labelWidth(name, fontPx)),
        ranked = diagonals
          .map(v => ({
            ...v,
            score: directions.length
              ? Math.min(
                  ...directions.map(d => Math.acos(Math.max(-1, Math.min(1, (v.x * d.x + v.y * d.y) / Math.SQRT2))))
                )
              : 0
          }))
          .sort((a, b) => b.score - a.score);
      let chosen = null,
        chosenBox = null;
      for (let ring = 0; ring < 20 && !chosen; ring++)
        for (const direction of ranked) {
          const distance =
              ((Math.max(markerRadiusPx(node.type) + 3, height / 2 + 3) + ring * (height + 6)) * Math.SQRT2) / scale,
            dx = direction.x / Math.SQRT2,
            dy = direction.y / Math.SQRT2,
            anchorX = node.x * scale + dx * distance * scale,
            centerY = node.y * scale + dy * distance * scale,
            box = {
              left: direction.x > 0 ? anchorX : anchorX - width,
              right: direction.x > 0 ? anchorX + width : anchorX,
              top: centerY - height / 2,
              bottom: centerY + height / 2
            };
          if (fits(box)) {
            chosen = {dx, dy, distance, anchor: direction.x > 0 ? 'start' : 'end'};
            chosenBox = box;
            break;
          }
        }
      if (chosen) {
        nodeLabels.set(node.id, chosen);
        occupied.push(chosenBox);
      }
    }
    for (const spec of specs) place(spec, spec.lengthText, 'length', false);
    return {
      scale,
      fontScale,
      nodeLabels,
      annotations,
      dimensionEntries: specs.filter(spec => spec.dimension).map(spec => ({edge: spec.edge, text: spec.dimension}))
    };
  }
  function selectedRouteEdges() {
    const selectedNode = selection?.kind === 'node' ? project.nodes.find(node => node.id === selection.id) : null;
    if (selectedNode?.type !== 'endpoint') return new Set();
    const start = project.nodes.find(node => node.type === 'start');
    if (!start) return new Set();
    const adjacency = new Map(project.nodes.map(node => [node.id, []]));
    for (const edge of project.edges) {
      adjacency.get(edge.from)?.push({nodeId: edge.to, edge});
      adjacency.get(edge.to)?.push({nodeId: edge.from, edge});
    }
    const previous = new Map([[selectedNode.id, null]]),
      queue = [selectedNode.id];
    for (let i = 0; i < queue.length && !previous.has(start.id); i++) {
      const nodeId = queue[i];
      for (const next of adjacency.get(nodeId) || []) {
        if (previous.has(next.nodeId)) continue;
        previous.set(next.nodeId, {nodeId, edge: next.edge});
        queue.push(next.nodeId);
      }
    }
    if (!previous.has(start.id)) return new Set();
    const route = new Set();
    let nodeId = start.id;
    while (nodeId !== selectedNode.id) {
      const step = previous.get(nodeId);
      if (!step) return new Set();
      route.add(step.edge.id);
      nodeId = step.nodeId;
    }
    return route;
  }
  function drawNetwork() {
    net.replaceChildren();
    document.body.classList.toggle('has-pdf', Boolean(pdf));
    net.setAttribute(
      'viewBox',
      renderViewport ? `0 0 ${renderViewport.width} ${renderViewport.height}` : '0 0 1200 800'
    );
    net.setAttribute('preserveAspectRatio', 'xMinYMin meet');
    if (!pdf) {
      const guide = document.createElementNS(svgNS, 'g');
      guide.classList.add('grid');
      const lines = document.createElementNS(svgNS, 'path');
      let d = '';
      for (let x = 0; x <= 1200; x += 40) d += `M${x} 0V800`;
      for (let y = 0; y <= 800; y += 40) d += `M0 ${y}H1200`;
      lines.setAttribute('d', d);
      guide.append(lines);
      net.append(guide);
    }
    const visibleCalibration =
      calibrationHover && calibrationPoints.length === 1 ? [...calibrationPoints, calibrationHover] : calibrationPoints;
    if (visibleCalibration.length) {
      const group = document.createElementNS(svgNS, 'g');
      if (visibleCalibration.length === 2) {
        const line = document.createElementNS(svgNS, 'line');
        line.classList.add('calibration-line');
        line.setAttribute('x1', visibleCalibration[0].x);
        line.setAttribute('y1', visibleCalibration[0].y);
        line.setAttribute('x2', visibleCalibration[1].x);
        line.setAttribute('y2', visibleCalibration[1].y);
        group.append(line);
      }
      for (const point of calibrationPoints) {
        const marker = document.createElementNS(svgNS, 'circle');
        marker.classList.add('calibration-point');
        marker.setAttribute('cx', point.x);
        marker.setAttribute('cy', point.y);
        marker.setAttribute('r', 6);
        group.append(marker);
      }
      net.append(group);
    }
    const routeEdges = selectedRouteEdges(),
      labelLayout = layoutNetworkLabels();
    for (const edge of project.edges) {
      const path = document.createElementNS(svgNS, 'polyline'),
        points = edgePoints(edge);
      if (points.length < 2) continue;
      path.setAttribute('points', points.map(ptScreen).join(' '));
      path.classList.add('pipe-line');
      if ((selection?.kind === 'edge' && selection.id === edge.id) || routeEdges.has(edge.id))
        path.classList.add('selected');
      const hitPath = document.createElementNS(svgNS, 'polyline');
      hitPath.setAttribute('points', path.getAttribute('points'));
      hitPath.classList.add('pipe-hit');
      hitPath.dataset.edge = edge.id;
      hitPath.setAttribute('tabindex', '0');
      hitPath.setAttribute('role', 'button');
      hitPath.setAttribute(
        'aria-label',
        `Rohrstrecke ${project.nodes.find(n => n.id === edge.from)?.name || edge.from} zu ${project.nodes.find(n => n.id === edge.to)?.name || edge.to}`
      );
      const activateEdge = e => {
        e.stopPropagation();
        if (e.altKey && tool !== 'select') {
          onCanvasClick(e);
          return;
        }
        snapDisabled = false;
        const p = svgPoint(e);
        if (tool === 'endpoint') {
          createEndpoint(p);
          return;
        }
        if (tool === 'start') {
          if (!project.nodes.some(n => n.type === 'start')) createStart(p);
          return;
        }
        if (tool === 'pipe') {
          if (!pipeStart) {
            remember();
            const axis = branchAxis(edge, p),
              node = splitEdgeAt(edge, p);
            if (node) startPipe(node, axis);
            else forget();
            return;
          }
          const hit = Editor.nearestSegment(edgePoints(edge), p),
            end =
              hit &&
              [edge.from, edge.to].map(id => project.nodes.find(n => n.id === id)).find(n => near(n, hit.point, 2)),
            target = end || hit?.point || p,
            route = Editor.finishPipeRoute(pipePoints, target, pipeAxis, project);
          if (!connectPipeToEdge(edge, p, route)) return;
          resetPipe();
          selection = null;
          renderAll();
          invalidate();
          $('selectionInfo').textContent = 'Leitung abgeschlossen · nächsten Startpunkt wählen';
          return;
        }
        selection = {kind: 'edge', id: edge.id};
        updateSelection();
        drawNetwork();
      };
      hitPath.addEventListener('click', activateEdge);
      hitPath.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        const a = points[0],
          b = points[1];
        keyboardPoint = {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
        activateEdge({planPoint: {...keyboardPoint}, stopPropagation() {}});
        stage.focus({preventScroll: true});
      });
      if (pdf) {
        const casing = document.createElementNS(svgNS, 'polyline');
        casing.setAttribute('points', points.map(ptScreen).join(' '));
        casing.classList.add('pipe-casing');
        net.append(casing);
      }
      net.append(path);
      if (tool === 'select' && selection?.kind === 'edge' && selection.id === edge.id)
        for (let index = 1; index < points.length - 1; index++) {
          const corner = document.createElementNS(svgNS, 'circle');
          corner.classList.add('pipe-corner');
          corner.dataset.edgeCorner = edge.id;
          corner.dataset.cornerIndex = String(index);
          corner.setAttribute('cx', points[index].x);
          corner.setAttribute('cy', points[index].y);
          corner.setAttribute('r', 7 / Math.max(0.001, baseScale * zoom));
          corner.setAttribute('tabindex', '0');
          corner.setAttribute('role', 'button');
          corner.setAttribute('aria-label', `Leitungsecke ${index} verschieben`);
          net.append(corner);
        }
      if (!path.classList.contains('selected')) {
        const accent = document.createElementNS(svgNS, 'polyline');
        accent.setAttribute('points', points.map(ptScreen).join(' '));
        accent.classList.add('pipe-glow');
        net.append(accent);
      }
      net.append(hitPath);
    }
    if (pipeStart) {
      const p = document.createElementNS(svgNS, 'polyline');
      p.dataset.pipeCursor = '1';
      p.setAttribute('points', pipePoints.map(ptScreen).join(' '));
      p.classList.add('pipe-preview');
      net.append(p);
    }
    for (const item of labelLayout.annotations)
      appendSvgLabel(
        net,
        item.text,
        item.x,
        item.y,
        labelLayout.scale,
        labelLayout.fontScale,
        item.key === 'length' ? 'length-annotation' : 'dimension-annotation',
        `${item.edgeId}:${item.key}`,
        item.leader
      );
    for (const marker of riserMarkers()) appendRiserMarker(marker);
    for (const node of project.nodes) {
      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('transform', `translate(${node.x} ${node.y})`);
      g.classList.add('network-node', node.type);
      if (selection?.id === node.id || multiSelection.has(node.id)) g.classList.add('selected');
      g.dataset.node = node.id;
      const halo = document.createElementNS(svgNS, 'circle');
      halo.dataset.radius = node.type === 'start' ? 6 : node.type === 'junction' ? 3.5 : 4.5;
      halo.classList.add('node-halo');
      const core = document.createElementNS(svgNS, 'circle');
      core.dataset.radius = node.type === 'start' ? 2.8 : node.type === 'junction' ? 1.8 : 2.3;
      core.classList.add('node-core');
      const hit = document.createElementNS(svgNS, 'circle');
      hit.classList.add('node-hit');
      g.append(hit, halo, core);
      const offset = labelLayout.nodeLabels.get(node.id);
      if (offset) {
        const text = document.createElementNS(svgNS, 'text');
        text.classList.add('node-name-label');
        if (
          !pdf ||
          (renderViewport &&
            (node.x + offset.dx * offset.distance < 0 ||
              node.y + offset.dy * offset.distance < 0 ||
              node.x + offset.dx * offset.distance > renderViewport.width ||
              node.y + offset.dy * offset.distance > renderViewport.height))
        )
          text.classList.add('outside-pdf');
        text.dataset.nodeLabel = node.id;
        text.textContent = node.name || node.type;
        text.setAttribute('x', offset.dx * offset.distance);
        text.setAttribute('y', offset.dy * offset.distance);
        text.setAttribute('text-anchor', offset.anchor);
        text.setAttribute('dominant-baseline', 'central');
        text.style.fontSize = `${(10 * labelLayout.fontScale) / labelLayout.scale}px`;
        text.style.strokeWidth = `${2.4 / labelLayout.scale}px`;
        g.append(text);
      }
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute(
        'aria-label',
        `${node.type === 'start' ? 'Start' : node.type === 'junction' ? 'Abzweig' : 'Kühlstelle'} ${node.name || node.id}`
      );
      g.addEventListener('click', e => onNodeClick(e, node));
      g.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        keyboardPoint = {x: node.x, y: node.y};
        onNodeClick(e, node);
        stage.focus({preventScroll: true});
      });
      net.append(g);
    }
    if (keyboardNavigation && document.activeElement === stage) {
      const marker = document.createElementNS(svgNS, 'circle');
      marker.setAttribute('cx', keyboardPoint.x);
      marker.setAttribute('cy', keyboardPoint.y);
      marker.setAttribute('r', 6 / Math.max(0.001, baseScale * zoom));
      marker.classList.add('keyboard-cursor');
      net.append(marker);
    }
    updateNetworkAppearance();
  }
  function updateNetworkAppearance() {
    const scale = Math.max(0.001, baseScale * zoom),
      markerScale = Math.max(0.8, Math.min(1.45, Math.sqrt(zoom))),
      fontPx = Math.max(9.5, Math.min(14, 10.5 * Math.sqrt(zoom))),
      fontSize = fontPx / scale,
      strokeWidth = 2.4 / scale;
    for (const line of net.querySelectorAll('.pipe-line'))
      line.style.strokeWidth = (line.classList.contains('selected') ? 4 : 3) / scale;
    for (const glow of net.querySelectorAll('.pipe-glow')) glow.style.strokeWidth = 10 / scale;
    for (const casing of net.querySelectorAll('.pipe-casing')) casing.style.strokeWidth = 7 / scale;
    for (const hit of net.querySelectorAll('.pipe-hit')) hit.style.strokeWidth = 18 / scale;
    for (const preview of net.querySelectorAll('.pipe-preview')) {
      preview.style.strokeWidth = 2.5 / scale;
      preview.style.strokeDasharray = `${7 / scale} ${6 / scale}`;
    }
    for (const marker of net.querySelectorAll('.calibration-point')) {
      marker.setAttribute('r', 6 / scale);
      marker.style.strokeWidth = 3 / scale;
    }
    for (const line of net.querySelectorAll('.calibration-line')) line.style.strokeWidth = 2 / scale;
    for (const group of net.querySelectorAll('.network-node')) {
      const halo = group.querySelector('.node-halo'),
        core = group.querySelector('.node-core'),
        hit = group.querySelector('.node-hit');
      halo?.setAttribute('r', (Number(halo.dataset.radius) * markerScale) / scale);
      core?.setAttribute('r', (Number(core.dataset.radius) * markerScale) / scale);
      hit?.setAttribute('r', 12 / scale);
      if (halo) halo.style.strokeWidth = (group.classList.contains('selected') ? 2 : 1.3) / scale;
    }
    for (const group of net.querySelectorAll('.riser-marker')) {
      const circle = group.querySelector('.riser-circle');
      circle.setAttribute('r', RISER_RADIUS_PX / scale);
      circle.style.strokeWidth = `${1.6 / scale}px`;
      group.querySelector('.riser-hit').setAttribute('r', 12 / scale);
      group.querySelector('text').style.fontSize = `${(group.classList.contains('double') ? 8.5 : 10.5) / scale}px`;
    }
    for (const label of net.querySelectorAll('.length-annotation text,.dimension-annotation text,.node-name-label')) {
      label.style.fontSize = `${fontSize}px`;
      label.style.strokeWidth = `${strokeWidth}px`;
    }
  }
  function updateLabelPositions() {
    const layout = layoutNetworkLabels();
    for (const label of net.querySelectorAll('[data-label-key],[data-label-leader]')) label.remove();
    for (const item of layout.annotations)
      appendSvgLabel(
        net,
        item.text,
        item.x,
        item.y,
        layout.scale,
        layout.fontScale,
        item.key === 'length' ? 'length-annotation' : 'dimension-annotation',
        `${item.edgeId}:${item.key}`,
        item.leader
      );
    for (const group of net.querySelectorAll('[data-node]')) {
      const node = project.nodes.find(item => item.id === group.dataset.node),
        offset = layout.nodeLabels.get(group.dataset.node);
      let label = group.querySelector('[data-node-label]');
      if (!offset) {
        label?.remove();
        continue;
      }
      if (!label) {
        label = document.createElementNS(svgNS, 'text');
        label.classList.add('node-name-label');
        label.dataset.nodeLabel = node.id;
        label.textContent = node.name || node.type;
        label.setAttribute('dominant-baseline', 'central');
        group.append(label);
      }
      label.classList.toggle(
        'outside-pdf',
        !pdf ||
          (renderViewport &&
            (node.x + offset.dx * offset.distance < 0 ||
              node.y + offset.dy * offset.distance < 0 ||
              node.x + offset.dx * offset.distance > renderViewport.width ||
              node.y + offset.dy * offset.distance > renderViewport.height))
      );
      label.setAttribute('x', offset.dx * offset.distance);
      label.setAttribute('y', offset.dy * offset.distance);
      label.setAttribute('text-anchor', offset.anchor);
      label.style.fontSize = `${(10 * layout.fontScale) / layout.scale}px`;
      label.style.strokeWidth = `${2.4 / layout.scale}px`;
    }
  }
  function svgPoint(e) {
    if (e.planPoint) return e.planPoint;
    const p = net.createSVGPoint();
    p.x = e.clientX;
    p.y = e.clientY;
    const q = p.matrixTransform(net.getScreenCTM().inverse());
    return {x: q.x, y: q.y};
  }
  let keyboardPoint = {x: 600, y: 400},
    keyboardNavigation = false;
  document.addEventListener(
    'keydown',
    () => {
      keyboardNavigation = true;
    },
    true
  );
  stage.addEventListener(
    'pointerdown',
    e => {
      keyboardNavigation = false;
      net.querySelector('.keyboard-cursor')?.remove();
      if (e.button === 0) {
        e.preventDefault();
        stage.focus({preventScroll: true});
      }
    },
    true
  );
  function resetPipe() {
    pipeStart = null;
    pipePoints = [];
    pipeAxis = null;
    pipeHover = null;
    pipeCornerHistory = [];
    pipeStartSplit = false;
  }
  // Erst nach dem Schließen von Übersicht oder Dialog ist die Zeichenfläche wieder fokussierbar.
  const focusStage = () => setTimeout(() => stage.focus({preventScroll: true}));
  function setTool(value) {
    if (value !== 'select' && refuseEditing()) value = 'select';
    if (value !== 'calibrate') {
      calibrationPending = false;
      calibrationPoints = [];
      calibrationHover = null;
    }
    tool = value;
    for (const b of document.querySelectorAll('[data-tool]')) {
      b.classList.toggle('active', b.dataset.tool === value);
      b.setAttribute?.('aria-pressed', String(b.dataset.tool === value));
    }
    stage.dataset.tool = value;
    if (typeof updateCanvasGuide === 'function') updateCanvasGuide();
    $('canvasHint').textContent = {
      select: 'Ziehen zum Verschieben · Scrollen zum Zoomen',
      start: 'Klick setzt den Start · Esc bricht ab',
      endpoint: 'Klick setzt eine Kühlstelle, auch direkt auf eine Leitung · Esc beendet',
      pipe: 'Klick: Ecke · Doppelklick: Ende · Rechtsklick: zurück · Alt: nicht an Leitungen fangen',
      calibrate: 'Punkt 1 von 2 auf dem Plan wählen'
    }[value];
    cancelPipe();
    drawNetwork();
  }
  function attachPlacedNode(placed) {
    const candidate = clone({nodes: project.nodes, edges: project.edges}),
      node = candidate.nodes.find(n => n.id === placed.id),
      hit = edgeAt(node);
    if (hit) {
      node.x = hit.point.x;
      node.y = hit.point.y;
    }
    const free = candidate.nodes.find(
      n =>
        n.id !== node.id &&
        n.type === 'junction' &&
        near(n, node, 2) &&
        (!hit || hit.edge.from === n.id || hit.edge.to === n.id) &&
        candidate.edges.filter(e => e.from === n.id || e.to === n.id).length <= 1
    );
    if (free) {
      node.x = free.x;
      node.y = free.y;
      for (const edge of candidate.edges) {
        if (edge.from === free.id) edge.from = node.id;
        if (edge.to === free.id) edge.to = node.id;
      }
      candidate.nodes = candidate.nodes.filter(n => n.id !== free.id);
    }
    try {
      Editor.repairAnchors(candidate);
      const existingIssue = Editor.geometryIssues(candidate)[0];
      if (existingIssue) throw Error(existingIssue.message);
      Editor.connectTopology(candidate, uid, {attachments: hit ? [{nodeId: node.id, edgeId: hit.edge.id}] : []});
      project.nodes = candidate.nodes;
      project.edges = candidate.edges;
      return true;
    } catch (error) {
      project.nodes = project.nodes.filter(n => n.id !== placed.id);
      toast(error.message);
      return false;
    }
  }
  function createStart(point) {
    remember();
    const node = {id: uid('start'), type: 'start', name: 'Start', x: point.x, y: point.y};
    project.nodes.push(node);
    if (!attachPlacedNode(node)) {
      forget();
      return;
    }
    selection = null;
    renderAll();
    invalidate();
    setTool('endpoint');
    $('selectionInfo').textContent = 'Start gesetzt · Kühlstellen direkt setzen';
  }
  function createEndpoint(point) {
    remember();
    const node = {
      id: uid('endpoint'),
      type: 'endpoint',
      name: Editor.nextName(project.nodes, 'endpoint'),
      coolingKW: 0,
      x: point.x,
      y: point.y
    };
    project.nodes.push(node);
    if (!attachPlacedNode(node)) {
      forget();
      return;
    }
    selection = {kind: 'node', id: node.id};
    renderAll();
    invalidate();
    $('selectionInfo').textContent =
      `${node.name} gesetzt · Name und Leistung rechts bearbeiten · weitere Kühlstellen direkt setzen`;
  }
  const near = (a, b, tol = 1) => Editor.close(a, b, tol);
  // Fangbereich in Bildschirmpixeln, gleich breit wie die anklickbare Leitung; Alt schaltet ihn ab.
  const SNAP_PX = 9;
  let snapDisabled = false;
  const snapTolerance = () => (snapDisabled ? -1 : SNAP_PX / Math.max(0.001, baseScale * zoom));
  function showSnapMarker(point) {
    let marker = net.querySelector('.snap-marker');
    if (!point) {
      marker?.remove();
      return;
    }
    if (!marker) {
      marker = document.createElementNS(svgNS, 'circle');
      marker.classList.add('snap-marker');
      net.append(marker);
    }
    const scale = Math.max(0.001, baseScale * zoom);
    marker.setAttribute('cx', point.x);
    marker.setAttribute('cy', point.y);
    marker.setAttribute('r', 7 / scale);
    marker.style.strokeWidth = 2 / scale;
  }
  function edgeAt(point, tolerance = snapTolerance()) {
    let best = null;
    for (const edge of project.edges) {
      const hit = Editor.nearestSegment(edgePoints(edge), point, tolerance);
      if (hit && (!best || hit.distance < best.distance)) best = {edge, point: hit.point, distance: hit.distance};
    }
    return best;
  }
  function splitEdgeAt(edge, point) {
    const original = edge.points || [
      project.nodes.find(n => n.id === edge.from),
      project.nodes.find(n => n.id === edge.to)
    ];
    let best = null;
    for (let i = 1; i < original.length; i++) {
      const a = original[i - 1],
        b = original[i],
        q =
          Math.abs(a.x - b.x) < 1e-6
            ? {x: a.x, y: Math.max(Math.min(point.y, Math.max(a.y, b.y)), Math.min(a.y, b.y))}
            : {x: Math.max(Math.min(point.x, Math.max(a.x, b.x)), Math.min(a.x, b.x)), y: a.y},
        d = Math.hypot(point.x - q.x, point.y - q.y);
      if (!best || d < best.d) best = {i, q, d};
    }
    if (best) {
      const endpoint = [edge.from, edge.to]
        .map(id => project.nodes.find(n => n.id === id))
        .find(n => near(n, best.q, 2));
      if (endpoint) return endpoint;
    }
    if (!best || best.d > 20) {
      toast('Abzweig muss auf einem freien Leitungsabschnitt liegen.');
      return null;
    }
    const parts = [original.slice(0, best.i), original.slice(best.i)];
    parts[0].push(best.q);
    parts[1].unshift(best.q);
    const node = {
      id: uid('junction'),
      type: 'junction',
      name: Editor.nextName(project.nodes, 'junction'),
      x: best.q.x,
      y: best.q.y
    };
    const fullLen = original
        .slice(1)
        .reduce((s, p, i) => s + Math.abs(p.x - original[i].x) + Math.abs(p.y - original[i].y), 0),
      leftLen = parts[0]
        .slice(1)
        .reduce((s, p, i) => s + Math.abs(p.x - parts[0][i].x) + Math.abs(p.y - parts[0][i].y), 0),
      ratio = fullLen ? leftLen / fullLen : 0.5,
      copy = (id, from, to, points, f) => ({
        ...clone(edge),
        id,
        from,
        to,
        points,
        extraLengthM: (Number(edge.extraLengthM) || 0) * f,
        pipeRiserLengthM: (Number(edge.pipeRiserLengthM) || 0) * f,
        riserLengthM: (Number(edge.riserLengthM) || 0) * f,
        zeta: (Number(edge.zeta) || 0) * f,
        thermal: Object.fromEntries(
          ['suction', 'liquid'].map(t => [
            t,
            {...(edge.thermal?.[t] || {mode: 'auto'}), deltaZ: (Number(edge.thermal?.[t]?.deltaZ) || 0) * f}
          ])
        )
      });
    if (!project.nodes.includes(node)) project.nodes.push(node);
    project.edges = project.edges.filter(e => e.id !== edge.id);
    project.edges.push(
      copy(uid('edge'), edge.from, node.id, parts[0], ratio),
      copy(uid('edge'), node.id, edge.to, parts[1], 1 - ratio)
    );
    return node;
  }
  function orthogonal(from, to, preferX = true) {
    return Editor.orthogonalPath(from, to, preferX ? 'x' : 'y');
  }
  function branchAxis(edge, point) {
    const points = edge.points || [
      project.nodes.find(n => n.id === edge.from),
      project.nodes.find(n => n.id === edge.to)
    ];
    let best = null;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i],
        horizontal = Math.abs(a.y - b.y) < 1e-6,
        projected = horizontal
          ? {x: Math.max(Math.min(point.x, Math.max(a.x, b.x)), Math.min(a.x, b.x)), y: a.y}
          : {x: a.x, y: Math.max(Math.min(point.y, Math.max(a.y, b.y)), Math.min(a.y, b.y))},
        distance = Math.hypot(point.x - projected.x, point.y - projected.y);
      if (!best || distance < best.distance) best = {distance, axis: horizontal ? 'y' : 'x'};
    }
    return best?.axis || null;
  }
  function finishPipe(node) {
    const points = Editor.finishPipeRoute(pipePoints, node, pipeAxis, project);
    if (!connectPipe(node, points)) return;
    resetPipe();
    selection = null;
    renderAll();
    invalidate();
    $('selectionInfo').textContent = 'Leitung abgeschlossen · nächsten Startpunkt wählen';
  }
  function undoPipeCorner() {
    const previous = pipeCornerHistory.pop();
    if (!previous) return false;
    pipePoints = previous.points;
    pipeAxis = previous.axis;
    pipeHover = null;
    drawNetwork();
    $('selectionInfo').textContent = `${pipeCornerHistory.length} Richtungswechsel · nächsten Punkt wählen`;
    return true;
  }
  function finishPipeAt(point) {
    const existing = project.nodes.find(n => near(n, point, 2));
    if (existing && existing.id !== pipeStart.id) {
      finishPipe(existing);
      return;
    }
    const hit = edgeAt(point),
      end =
        hit &&
        [hit.edge.from, hit.edge.to].map(id => project.nodes.find(n => n.id === id)).find(n => near(n, hit.point, 2)),
      target = end || hit?.point || point,
      route = Editor.finishPipeRoute(pipePoints, target, pipeAxis, project);
    if (routeLength(route) < 1) {
      toast('Leitungsende muss vom Start entfernt liegen.');
      return;
    }
    let junction = null;
    if (hit) {
      if (!connectPipeToEdge(hit.edge, hit.point, route)) return;
    } else {
      if (!pipeStartSplit) remember();
      junction = {
        id: uid('junction'),
        type: 'junction',
        name: Editor.nextName(project.nodes, 'junction'),
        x: point.x,
        y: point.y
      };
      project.nodes.push(junction);
      if (!addConnection(pipeStart.id, junction.id, route)) {
        project.nodes = project.nodes.filter(n => n.id !== junction.id);
        if (!pipeStartSplit) forget();
        return;
      }
    }
    resetPipe();
    selection = junction ? {kind: 'node', id: junction.id} : null;
    renderAll();
    invalidate();
    $('selectionInfo').textContent = 'Leitung abgeschlossen · Kreuzungen bleiben unverbunden';
  }
  function onNodeClick(e, node) {
    e.stopPropagation();
    if (tool === 'select' && e.shiftKey) {
      if (multiSelection.has(node.id)) multiSelection.delete(node.id);
      else multiSelection.add(node.id);
      selection = {kind: 'node', id: node.id};
      drawNetwork();
      updateSelection();
      return;
    }
    if (tool === 'endpoint' && node.type === 'junction') {
      createEndpoint(node);
      return;
    }
    if (tool === 'start' && !project.nodes.some(n => n.type === 'start')) {
      createStart(node);
      return;
    }
    if (tool === 'pipe') {
      if (e.detail > 1) return;
      if (!pipeStart) {
        pipeStart = node;
        pipePoints = [{x: node.x, y: node.y}];
        pipeAxis = null;
        pipeCornerHistory = [];
        $('selectionInfo').textContent =
          `Leitung ab ${node.name} · Klick: Ecke · Rechtsklick: zurück · Doppelklick: Ende`;
        drawNetwork();
        return;
      }
      if (node.id === pipeStart.id) return;
      finishPipe(node);
      return;
    }
    multiSelection.clear();
    selection = {kind: 'node', id: node.id};
    updateSelection();
    drawNetwork();
  }
  function newEdge(from, to, points) {
    return {
      id: uid('edge'),
      from,
      to,
      points,
      extraLengthM: 0,
      zeta: 0,
      thermal: {suction: {mode: 'auto', deltaZ: 0}, liquid: {mode: 'auto', deltaZ: 0}}
    };
  }
  function addConnection(from, to, points) {
    const a = project.nodes.find(n => n.id === from),
      b = project.nodes.find(n => n.id === to);
    if (!a || !b || from === to) return false;
    const candidate = clone({nodes: project.nodes, edges: project.edges});
    candidate.edges.push(newEdge(from, to, Editor.anchorRoute(points, a, b)));
    try {
      if (Editor.selfConflict(candidate.edges.at(-1).points))
        throw Error('Der Leitungsverlauf kreuzt oder überlappt sich selbst. Bitte gesetzte Ecken anpassen.');
      Editor.repairAnchors(candidate);
      const existingIssue = Editor.geometryIssues(candidate)[0];
      if (existingIssue) throw Error(existingIssue.message);
      Editor.connectTopology(candidate, uid);
      const issue = Editor.geometryIssues(candidate)[0];
      if (issue) throw Error(issue.message);
      if (candidate.edges.some(e => !Editor.isOrthogonal(e.points)))
        throw Error('Leitung konnte nicht rechtwinklig angeschlossen werden.');
      project.nodes = candidate.nodes;
      project.edges = candidate.edges;
      return true;
    } catch (error) {
      toast(error.message);
      return false;
    }
  }
  function routeLength(points) {
    return points
      .slice(1)
      .reduce(
        (sum, point, index) => sum + Math.abs(point.x - points[index].x) + Math.abs(point.y - points[index].y),
        0
      );
  }
  function connectPipe(target, points) {
    if (!pipeStartSplit) remember();
    const connected = addConnection(pipeStart.id, target.id, points);
    if (!connected && !pipeStartSplit) forget();
    return connected;
  }
  function connectPipeToEdge(clickedEdge, clickedPoint, points) {
    if (!pipeStartSplit) remember();
    const before = clone({nodes: project.nodes, edges: project.edges}),
      hit = Editor.nearestSegment(edgePoints(clickedEdge), clickedPoint),
      node = hit && splitEdgeAt(clickedEdge, hit.point);
    if (!node) {
      if (!pipeStartSplit) forget();
      toast('Die vorhandene Leitung wurde nicht getroffen.');
      return false;
    }
    const route = Editor.anchorRoute(points, pipeStart, node);
    if (addConnection(pipeStart.id, node.id, route)) return true;
    project.nodes = before.nodes;
    project.edges = before.edges;
    if (!pipeStartSplit) forget();
    return false;
  }
  function startNetworkDrag(e, hit) {
    if (tool !== 'select' || readOnly()) return;
    remember();
    if (hit.kind !== 'node' || !multiSelection.has(hit.id)) multiSelection.clear();
    selection = {kind: hit.kind, id: hit.id};
    networkDrag = {
      hit,
      start: svgPoint(e),
      startClient: {x: e.clientX, y: e.clientY},
      original: {nodes: clone(project.nodes), edges: clone(project.edges)},
      moved: false,
      pointerId: e.pointerId
    };
    stage.setPointerCapture?.(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
    renderAll();
  }
  // Beim Ziehen reicht der Plan, höchstens einmal je Bild; die Listen folgen beim Loslassen.
  let drawFrame = 0;
  function scheduleDraw() {
    if (drawFrame) return;
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0;
      drawNetwork();
    });
  }
  function moveNetworkDrag(e) {
    if (!networkDrag) return false;
    const drag = networkDrag,
      current = svgPoint(e),
      dx = current.x - drag.start.x,
      dy = current.y - drag.start.y;
    if (!drag.moved && Math.hypot(e.clientX - drag.startClient.x, e.clientY - drag.startClient.y) < 3) return true;
    drag.moved = true;
    const moved =
      drag.hit.kind === 'node'
        ? multiSelection.size > 1
          ? Editor.moveNodes(drag.original, multiSelection, dx, dy)
          : Editor.moveNode(drag.original, drag.hit.id, dx, dy)
        : drag.hit.kind === 'corner'
          ? Editor.moveEdgeCorner(drag.original, drag.hit.id, drag.hit.index, dx, dy)
          : Editor.moveEdgeSegment(drag.original, drag.hit.id, drag.hit.index, dx, dy);
    project.nodes = moved.nodes;
    project.edges = moved.edges;
    scheduleDraw();
    return true;
  }
  function finishNetworkDrag(cancel = false) {
    if (!networkDrag) return false;
    const drag = networkDrag;
    networkDrag = null;
    if (cancel && drag.moved) {
      project.nodes = drag.original.nodes;
      project.edges = drag.original.edges;
    }
    if (!drag.moved || cancel) forget();
    else invalidate();
    renderAll();
    ignoreCanvasClick = true;
    setTimeout(() => (ignoreCanvasClick = false), 0);
    return true;
  }
  function selectCalibrationPoint(e) {
    if (tool !== 'calibrate' || !calibrationPending) return;
    const p = svgPoint(e);
    e.preventDefault();
    e.stopPropagation();
    calibrationPoints.push(p);
    calibrationHover = null;
    $('coordX').textContent = Math.round(p.x);
    $('coordY').textContent = Math.round(p.y);
    if (calibrationPoints.length === 1) {
      $('canvasHint').textContent = 'Punkt 2 von 2 auf dem Plan wählen';
      drawNetwork();
      return;
    }
    calibrationPending = false;
    const pixels = Math.hypot(
      calibrationPoints[1].x - calibrationPoints[0].x,
      calibrationPoints[1].y - calibrationPoints[0].y
    );
    $('calPrompt').textContent = `Messstrecke markiert (${Math.round(pixels)} Planpunkte). Jetzt reale Länge eingeben.`;
    $('knownDistance').value = '';
    $('calError').textContent = '';
    drawNetwork();
    $('calDialog').showModal();
    $('knownDistance').focus();
  }
  net.addEventListener(
    'click',
    e => {
      if (tool === 'pipe' && e.detail > 1) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );
  net.addEventListener('click', selectCalibrationPoint, true);
  net.addEventListener(
    'click',
    e => {
      if (ignoreCanvasClick) {
        ignoreCanvasClick = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );
  net.addEventListener(
    'pointerdown',
    e => {
      if (tool !== 'select') return;
      const nodeElement = e.target.closest?.('[data-node]'),
        edgeElement = e.target.closest?.('[data-edge]');
      if (nodeElement) {
        if (e.shiftKey) return;
        startNetworkDrag(e, {kind: 'node', id: nodeElement.dataset.node});
        return;
      }
      const cornerElement = e.target.closest?.('[data-edge-corner]');
      if (cornerElement) {
        startNetworkDrag(e, {
          kind: 'corner',
          id: cornerElement.dataset.edgeCorner,
          index: Number(cornerElement.dataset.cornerIndex)
        });
        return;
      }
      if (edgeElement) {
        const edge = project.edges.find(item => item.id === edgeElement.dataset.edge),
          hit = edge && Editor.nearestSegment(edge.points || [], svgPoint(e), 10 / Math.max(0.001, baseScale * zoom));
        if (hit) startNetworkDrag(e, {kind: 'edge', id: edge.id, index: hit.index});
      }
    },
    true
  );
  // Der Startknoten gehört erst mit der fertigen Leitung zum Netz; ein Abbruch nimmt ihn zurück.
  function startPipe(node, axis) {
    pipeStart = node;
    pipeStartSplit = true;
    pipePoints = [{x: node.x, y: node.y}];
    pipeAxis = axis;
    pipeCornerHistory = [];
    renderAll();
    if (calculationStatusTimer !== null) invalidate();
  }
  function onCanvasClick(e) {
    if (ignoreCanvasClick) {
      ignoreCanvasClick = false;
      return;
    }
    const p = svgPoint(e);
    snapDisabled = Boolean(e.altKey);
    $('coordX').textContent = Math.round(p.x);
    $('coordY').textContent = Math.round(p.y);
    if (tool === 'start') {
      if (project.nodes.some(n => n.type === 'start')) return toast('In einem Netz ist ein Start vorgesehen.');
      createStart(p);
    } else if (tool === 'endpoint') createEndpoint(p);
    else if (tool === 'pipe' && pipeStart) {
      if (edgeAt(p)) {
        finishPipeAt(p);
        return;
      }
      pipeCornerHistory.push({points: pipePoints.map(point => ({...point})), axis: pipeAxis});
      const committed = Editor.commitCorner(pipePoints, p, pipeAxis);
      pipePoints = committed.points;
      pipeAxis = committed.axis;
      pipeHover = null;
      $('selectionInfo').textContent =
        `${pipePoints.length - 1} Abschnitt(e) · nächste Richtung ${pipeAxis === 'x' ? 'waagerecht' : 'senkrecht'}`;
      drawNetwork();
    } else if (tool === 'pipe' && !pipeStart) {
      remember();
      const hit = edgeAt(p);
      let node = hit ? splitEdgeAt(hit.edge, hit.point) : project.nodes.find(n => near(n, p, 2));
      if (!node && !hit) {
        node = {
          id: uid('junction'),
          type: 'junction',
          name: Editor.nextName(project.nodes, 'junction'),
          x: p.x,
          y: p.y
        };
        project.nodes.push(node);
      }
      if (node) startPipe(node, hit ? branchAxis(hit.edge, hit.point) : null);
      else forget();
    } else if (tool === 'select') {
      selection = null;
      multiSelection.clear();
      updateSelection();
      drawNetwork();
    }
  }
  net.addEventListener('click', onCanvasClick);
  stage.addEventListener('click', e => {
    if (e.target !== stage) return;
    if (tool === 'calibrate') selectCalibrationPoint(e);
    else onCanvasClick(e);
  });
  stage.addEventListener('focus', e => {
    if (e.target !== stage || !keyboardNavigation) return;
    const bounds = renderViewport || {width: 1200, height: 800};
    keyboardPoint = {x: Math.min(bounds.width, keyboardPoint.x), y: Math.min(bounds.height, keyboardPoint.y)};
    drawNetwork();
  });
  stage.addEventListener('blur', e => {
    if (e.target === stage) net.querySelector('.keyboard-cursor')?.remove();
  });
  stage.addEventListener('keydown', e => {
    if (e.target !== stage || e.altKey || e.ctrlKey || e.metaKey) return;
    const offsets = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]},
      direction = offsets[e.key];
    if (direction) {
      e.preventDefault();
      const bounds = renderViewport || {width: 1200, height: 800},
        step = e.shiftKey ? 1 : 10;
      keyboardPoint = {
        x: Math.max(0, Math.min(bounds.width, keyboardPoint.x + direction[0] * step)),
        y: Math.max(0, Math.min(bounds.height, keyboardPoint.y + direction[1] * step))
      };
      $('coordX').textContent = Math.round(keyboardPoint.x);
      $('coordY').textContent = Math.round(keyboardPoint.y);
      drawNetwork();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const event = {planPoint: {...keyboardPoint}, preventDefault() {}, stopPropagation() {}};
      tool === 'calibrate' ? selectCalibrationPoint(event) : onCanvasClick(event);
      return;
    }
    if (tool === 'pipe' && e.key.toLowerCase() === 'f' && pipeStart) {
      e.preventDefault();
      finishPipeAt(keyboardPoint);
      return;
    }
    if (tool === 'pipe' && e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      undoPipeCorner();
    }
  });
  stage.addEventListener('contextmenu', e => {
    if (tool !== 'pipe' || !pipeStart) return;
    e.preventDefault();
    undoPipeCorner();
  });
  function onPipeDoubleClick(e) {
    if (tool !== 'pipe' || !pipeStart) return;
    e.preventDefault();
    e.stopPropagation();
    undoPipeCorner();
    finishPipeAt(svgPoint(e));
  }
  net.addEventListener('dblclick', onPipeDoubleClick);
  stage.addEventListener('dblclick', e => {
    if (e.target === stage) onPipeDoubleClick(e);
  });
  document.addEventListener(
    'click',
    e => {
      const button = e.target.closest?.('[data-close]');
      if (!button) return;
      e.preventDefault();
      e.stopPropagation();
      const dialog = $(button.dataset.close);
      if (dialog?.open) dialog.close('cancel');
    },
    true
  );
  function terminalRouteLength(node) {
    if (!(project.calibration > 0)) return null;
    const queue = [{id: node.id, length: 0}],
      seen = new Set([node.id]);
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index];
      if (project.nodes.find(item => item.id === current.id)?.type === 'start') return current.length;
      for (const edge of project.edges) {
        if (edge.from !== current.id && edge.to !== current.id) continue;
        const next = edge.from === current.id ? edge.to : edge.from;
        if (seen.has(next)) continue;
        const points = edgePoints(edge);
        let length = current.length + Math.max(0, Number(edge.extraLengthM) || 0);
        length += shownRiserLength(edge);
        if (
          edge.suctionRiser &&
          !project.nodes.some(
            item =>
              item.type === 'endpoint' &&
              item.suctionRiser !== undefined &&
              (item.id === edge.from || item.id === edge.to)
          )
        )
          length += Math.max(0, Number(edge.riserLengthM) || 0);
        for (let i = 1; i < points.length; i++)
          length +=
            (Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y)) * project.calibration;
        queue.push({id: next, length});
        seen.add(next);
      }
    }
    return null;
  }
  function updateLengthDisplays() {
    for (const row of document.querySelectorAll('.terminal-card[data-terminal-id]')) {
      const node = project.nodes.find(item => item.id === row.dataset.terminalId),
        label = row.querySelector('.terminal-card-length strong');
      if (node && label) {
        const length = terminalRouteLength(node);
        label.textContent = length === null ? '—' : `${format(length, 1)} m`;
      }
    }
    for (const card of document.querySelectorAll('.edge-card[data-edge-card]')) {
      const edge = project.edges.find(item => item.id === card.dataset.edgeCard),
        label = card.querySelector('.terminal-card-length strong');
      if (!edge || !label) continue;
      const length = edgeLengthM(edge);
      label.textContent = length === null ? '—' : `${format(length, 1)} m`;
    }
  }
  function renderTerminals() {
    const list = $('terminalList'),
      ends = project.nodes.filter(n => n.type === 'endpoint');
    list.replaceChildren();
    if (!ends.length) {
      const p = document.createElement('div');
      p.className = 'empty-list';
      p.textContent = 'Noch keine Kühlstellen definiert';
      list.append(p);
    }
    for (const node of ends) {
      const row = document.createElement('div');
      row.className = 'terminal-card';
      row.dataset.terminalId = node.id;
      row.classList.toggle('selected', selection?.kind === 'node' && selection.id === node.id);
      row.onclick = event => {
        if (event.target.closest('button,input,label,.terminal-riser')) return;
        selection = {kind: 'node', id: node.id};
        updateSelection();
        drawNetwork();
      };
      const name = document.createElement('input');
      name.value = node.name;
      name.setAttribute('aria-label', 'Kühlstellenname');
      name.onchange = () => {
        const next = name.value.trim();
        if (!next) {
          name.value = node.name;
          toast('Die Kühlstelle benötigt einen Namen.', name);
        } else if (next !== node.name) {
          remember();
          node.name = next;
          name.value = next;
          drawNetwork();
          renderEdges();
          updateSelection();
          invalidate();
        }
      };
      const field = (caption, input, unit) => {
        const label = document.createElement('label'),
          title = document.createElement('span');
        title.textContent = caption;
        label.append(title);
        const box = document.createElement('span');
        box.className = 'field-unit';
        const suffix = document.createElement('em');
        suffix.textContent = unit;
        box.append(input, suffix);
        label.append(box);
        return label;
      };
      const wheel = input => {
        input.addEventListener('click', () => {
          input.dataset.wheelReady = '1';
        });
        input.addEventListener('blur', () => {
          delete input.dataset.wheelReady;
        });
        input.addEventListener(
          'wheel',
          event => {
            if (input.dataset.wheelReady !== '1' || document.activeElement !== input) return;
            event.preventDefault();
            const before = input.value;
            if (!before) input.value = '0';
            event.deltaY < 0 ? input.stepUp() : input.stepDown();
            if (input.value !== before) {
              input.dispatchEvent(new Event('input', {bubbles: true}));
              input.dispatchEvent(new Event('change', {bubbles: true}));
            }
          },
          {passive: false}
        );
      };
      const value = document.createElement('input');
      value.type = 'number';
      value.min = '0.1';
      value.step = '0.1';
      value.inputMode = 'decimal';
      value.value = Number(node.coolingKW) > 0 ? String(Number(node.coolingKW)) : '';
      value.placeholder = '—';
      value.setAttribute('aria-label', `${node.name}: Kälteleistung in kW`);
      value.onchange = () => {
        const parsed = Editor.parseDecimal(value.value);
        if (!(parsed > 0)) {
          value.value = node.coolingKW > 0 ? String(node.coolingKW) : '';
          toast('Kälteleistung muss eine positive Zahl sein, z. B. 3,75 kW.', value);
        } else if (parsed !== Number(node.coolingKW)) {
          remember();
          node.coolingKW = parsed;
          value.value = String(parsed);
          updateTotals();
          updateSelection();
          invalidate();
        }
      };
      wheel(value);
      const total = document.createElement('strong'),
        lengthBox = document.createElement('div');
      lengthBox.className = 'terminal-card-length';
      lengthBox.innerHTML = '<span>Gesamtlänge</span>';
      lengthBox.append(total);
      const length = terminalRouteLength(node);
      total.textContent = length === null ? '—' : `${format(length, 1)} m`;
      const load = field('Leistung', value, 'kW');
      load.className = 'terminal-load';
      const nameField = document.createElement('label'),
        nameTitle = document.createElement('span');
      nameField.className = 'terminal-name';
      nameTitle.textContent = 'Name';
      nameField.append(nameTitle, name);
      row.append(nameField, load, lengthBox);
      list.append(row);
    }
    updateTotals();
  }
  function renderEdges() {
    const list = $('edgeList');
    list.replaceChildren();
    if (!project.edges.length) {
      const empty = document.createElement('div');
      empty.className = 'empty-list';
      empty.textContent = 'Noch keine Rohrstrecken definiert';
      list.append(empty);
      return;
    }
    const nodes = new Map(project.nodes.map(node => [node.id, node])),
      {orderedEdges, edgeNodes} = resultEdgeOrder(),
      secondary = document.querySelector('[data-setting="mode"]').value === 'secondary';
    let edgeStatus = new Map();
    if (project.lastResult && !project.resultStale)
      try {
        edgeStatus = resultStatusByEdge(project.lastResult);
      } catch {}
    const seriesId = secondary
      ? document.querySelector('[data-setting="secondaryPipeSeries"]').value
      : document.querySelector('[data-setting="fluid"]').value === 'R744'
        ? 'k65-inch-120bar'
        : 'cuprofrio-metric';
    const series = RohrKatalog.series.find(item => item.id === seriesId),
      pressure = Number(document.querySelector('[data-setting="designPressureBar"]').value) + 1.01325;
    const options = (series?.sizes || [])
      .filter(size => secondary || (size.catalogBar ?? 120) >= pressure)
      .map(size => ({id: `${size.odMm}x${size.wallMm}`, label: RohrRunnerEngine.sizeLabel(size)}));
    for (const edge of orderedEdges) {
      const relation = edgeNodes.get(edge.id),
        child =
          relation?.child ||
          (nodes.get(edge.from)?.type === 'endpoint'
            ? edge.from
            : nodes.get(edge.to)?.type === 'endpoint' || nodes.get(edge.from)?.type === 'start'
              ? edge.to
              : edge.from),
        parent = relation?.parent || (child === edge.from ? edge.to : edge.from),
        from = nodes.get(child)?.name || child,
        to = nodes.get(parent)?.name || parent,
        card = document.createElement('div');
      card.className = 'terminal-card edge-card';
      card.dataset.edgeCard = edge.id;
      card.classList.toggle('selected', selection?.kind === 'edge' && selection.id === edge.id);
      const state = edgeStatus.get(`${edge.id}:suction`);
      if (state) card.classList.add(state);
      card.innerHTML =
        '<div class="edge-card-head"><b></b><span class="terminal-card-length">Länge <strong></strong></span></div><div class="edge-card-grid"><label>Zus. Rohrleitung<span class="field-unit"><input data-edge-field="extraLengthM" type="number" min="0" step="0.1" inputmode="decimal"><em>m</em></span></label><label class="terminal-riser edge-riser"><span>Steigleitung</span><input data-edge-riser="enabled" type="checkbox" aria-label="Steigleitung an Rohrstrecke: ja"><span>ja</span></label><label class="terminal-riser-length edge-riser-length">Länge<span class="field-unit"><input data-edge-riser="length" type="number" min="0" step="0.1" inputmode="decimal" aria-label="Steigleitungslänge der Rohrstrecke in Metern"><em>m</em></span></label></div><details class="edge-card-details"><summary>Weitere Rohrdaten</summary><div class="form-grid"><label class="edge-suction-size">Saugrohr<select data-edge-field="suctionSize"></select></label><label class="edge-liquid-size">Flüssigkeitsrohr<select data-edge-field="liquidSize"></select></label><label>SL-Höhendifferenz<span class="field-unit"><input data-edge-field="suctionDeltaZ" type="number" step="0.1"><em>m</em></span></label><label>FL-Höhendifferenz<span class="field-unit"><input data-edge-field="liquidDeltaZ" type="number" step="0.1"><em>m</em></span></label><label>Einzelwiderstand Σζ<span class="field-unit"><input data-edge-field="zeta" type="number" min="0" step="0.1"><em>—</em></span></label></div><p class="edge-note">Höhendifferenz mit Vorzeichen in Fließrichtung; SL zum Start.</p></details>';
      card.querySelector('.edge-card-head b').textContent = `${from} ↔ ${to}`;
      card
        .querySelectorAll('.edge-riser,.edge-riser-length')
        .forEach(item => item.classList.toggle('hidden', secondary));
      const enabled = card.querySelector('[data-edge-riser="enabled"]'),
        riserLength = card.querySelector('[data-edge-riser="length"]');
      const kind = enabled.nextElementSibling;
      kind.textContent = riserKind(edge);
      enabled.checked = Boolean(edge.pipeRiser);
      riserLength.value = String(Number(edge.pipeRiserLengthM) || 0);
      riserLength.disabled = !enabled.checked;
      riserLength.closest('label').classList.toggle('disabled', !enabled.checked);
      enabled.onchange = () => {
        remember();
        edge.pipeRiser = enabled.checked;
        if (!edge.pipeRiser) clearRiser(edge);
        kind.textContent = riserKind(edge);
        riserLength.disabled = !enabled.checked;
        riserLength.closest('label').classList.toggle('disabled', !enabled.checked);
        riserLength.value = String(Number(edge.pipeRiserLengthM) || 0);
        updateLengthDisplays();
        syncRiserList();
        invalidate();
      };
      riserLength.onchange = () => {
        const value = Editor.parseDecimal(riserLength.value);
        if (!Number.isFinite(value) || value < 0) {
          riserLength.value = String(Number(edge.pipeRiserLengthM) || 0);
          toast('Steigleitungslänge muss mindestens 0 m betragen.', riserLength);
          return;
        }
        remember();
        edge.pipeRiserLengthM = value;
        riserLength.value = String(value);
        updateLengthDisplays();
        syncRiserList();
        invalidate();
      };
      for (const key of ['suctionDeltaZ', 'liquidDeltaZ'])
        card.querySelector(`[data-edge-field="${key}"]`).closest('label').classList.toggle('hidden', secondary);
      card.querySelector('.edge-note').classList.toggle('hidden', secondary);
      if (secondary) {
        card.querySelector('.edge-suction-size').firstChild.textContent = 'Vorlauf';
        card.querySelector('.edge-liquid-size').firstChild.textContent = 'Rücklauf';
      }
      const length = edgeLengthM(edge);
      card.querySelector('.terminal-card-length strong').textContent = length === null ? '—' : `${format(length, 1)} m`;
      for (const field of card.querySelectorAll('[data-edge-field]')) {
        const key = field.dataset.edgeField;
        if (key === 'suctionSize' || key === 'liquidSize') {
          const type = key === 'suctionSize' ? 'suction' : 'liquid',
            current = edge.thermal?.[type] || {mode: 'auto'},
            row = project.lastResult?.rows.find(item => item.edgeId === edge.id && item.type === type);
          appendSizeOptions(field, options, autoSizeIdFor(edge, type, row));
          field.value = current.mode === 'manual' ? current.sizeId : 'auto';
          field.onchange = () => setResultSize(edge.id, type, field.value);
          continue;
        }
        const current =
          key === 'suctionDeltaZ'
            ? edge.thermal?.suction?.deltaZ
            : key === 'liquidDeltaZ'
              ? edge.thermal?.liquid?.deltaZ
              : edge[key];
        field.value = String(Number(current) || 0);
        if (key === 'extraLengthM') {
          field.onfocus = () => {
            field.dataset.initial = String(Number(edge.extraLengthM) || 0);
          };
          field.oninput = () => {
            const value = Editor.parseDecimal(field.value);
            if (!Number.isFinite(value) || value < 0) return;
            if (!field.dataset.changed) {
              remember();
              field.dataset.changed = '1';
            }
            edge.extraLengthM = value;
            updateLengthDisplays();
            invalidate();
          };
          field.onblur = () => {
            if (field.dataset.changed && String(Number(edge.extraLengthM) || 0) === field.dataset.initial) forget();
            delete field.dataset.changed;
          };
        }
        field.onchange = () => {
          const value = Editor.parseDecimal(field.value);
          if (!Number.isFinite(value) || (['extraLengthM', 'zeta'].includes(key) && value < 0)) {
            field.value = String(Number(key === 'extraLengthM' ? edge.extraLengthM : current) || 0);
            toast('Bitte einen gültigen Wert eingeben.', field);
            return;
          }
          if (key !== 'extraLengthM') remember();
          if (key === 'suctionDeltaZ' || key === 'liquidDeltaZ') {
            const type = key === 'suctionDeltaZ' ? 'suction' : 'liquid';
            edge.thermal = {
              ...edge.thermal,
              [type]: {...edge.thermal?.[type], mode: edge.thermal?.[type]?.mode || 'auto', deltaZ: value}
            };
          } else edge[key] = value;
          field.value = String(value);
          if (key === 'extraLengthM') updateLengthDisplays();
          invalidate();
        };
      }
      card.onclick = event => {
        if (event.target.closest('input,select,label,summary')) return;
        selection = {kind: 'edge', id: edge.id};
        updateSelection();
        drawNetwork();
      };
      list.append(card);
    }
  }
  function updateTotals() {
    const total = project.nodes
      .filter(n => n.type === 'endpoint')
      .reduce((sum, n) => sum + (Number(n.coolingKW) || 0), 0);
    $('totalLoad').innerHTML = total ? `${format(total, 1)} <small>kW</small>` : '— <small>kW</small>';
  }
  function updateSelection() {
    const node = project.nodes.find(n => n.id === selection?.id),
      edge = project.edges.find(e => e.id === selection?.id);
    const nodeName = id => project.nodes.find(n => n.id === id)?.name || '—';
    $('selectionInfo').textContent = node
      ? node.type === 'endpoint'
        ? `${node.name} · ${format(Number(node.coolingKW) || 0, 1)} kW`
        : node.type === 'junction'
          ? `T-Stück ${node.name}`
          : node.name
      : edge
        ? `Leitung ${nodeName(edge.from)} ↔ ${nodeName(edge.to)}`
        : 'Keine Auswahl';
    const empty = !node && !edge && !multiSelection.size;
    for (const [id, label] of [
      ['duplicateSelection', 'Auswahl duplizieren (Strg+D)'],
      ['deleteSelection', 'Auswahl löschen (Entf)']
    ]) {
      $(id).disabled = empty;
      $(id).title = empty ? `${label} · zuerst etwas im Plan auswählen` : label;
    }
    syncResultSelection();
    revealSelection();
  }
  // Steigleitungen gehören zur Saugleitung. Der Kälteträgerkreis rechnet sie nicht mit und zeigt sie deshalb nicht;
  // der eingetragene Wert bleibt für den Kältemittelkreis erhalten.
  function shownRiserLength(edge) {
    return currentSettings.mode === 'secondary' ? 0 : riserLengthFor(edge);
  }
  // Länge einer Rohrstrecke aus Zeichnung, Zusatz- und Steigleitung; null ohne Maßstab.
  function edgeLengthM(edge) {
    if (!(project.calibration > 0)) return null;
    const points = edgePoints(edge);
    return points
      .slice(1)
      .reduce(
        (sum, point, index) =>
          sum + (Math.abs(point.x - points[index].x) + Math.abs(point.y - points[index].y)) * project.calibration,
        Math.max(0, Number(edge.extraLengthM) || 0) + shownRiserLength(edge)
      );
  }
  function clearRiser(edge) {
    edge.pipeRiser = false;
    edge.pipeRiserLengthM = 0;
    delete edge.pipeRiserDouble;
    delete edge.riserReview;
    for (const key of RISER_SIZE_KEYS) delete edge[key];
  }
  function riserLengthFor(edge) {
    return edge.pipeRiser ? Math.max(0, Number(edge.pipeRiserLengthM) || 0) : 0;
  }
  function riserInResult(edge, result) {
    return (
      riserLengthFor(edge) > 0 && Boolean(result?.rows?.some(row => row.type === 'suction' && row.edgeId === edge.id))
    );
  }
  // Jede Berechnung bewertet die Steigleitungen mit; grün heißt: aktuelles Ergebnis innerhalb beider Grenzen oder
  // vom Projektanten geprüft und bestätigt.
  function riserSuccess(edge, result) {
    const row = result?.rows?.find(item => item.edgeId === edge.id && item.type === 'suction');
    return Boolean(
      row &&
      !project.resultStale &&
      riserLengthFor(edge) > 0 &&
      Boolean(edge.pipeRiserDouble) === Boolean(row.riserDouble) &&
      (edge.pipeRiserDouble
        ? (!edge.riserSmallSizeId || row.riserSizeId === edge.riserSmallSizeId) &&
          (!edge.riserLargeSizeId || row.riserLargeSizeId === edge.riserLargeSizeId)
        : !edge.riserSizeId || row.riserSizeId === edge.riserSizeId) &&
      Math.abs(row.riserLengthM - riserLengthFor(edge)) < 1e-9 &&
      (!result.issues.some(issue => RISER_ISSUES.includes(issue.type) && issue.edgeId === edge.id) ||
        RiserReview.covers(edge.riserReview, edge.id, result))
    );
  }
  const riserLabel = ok => (ok ? 'Steigleitung OK' : 'Steigleitung prüfen');
  const riserText = (edge, ok) => `${edge?.pipeRiserDouble ? 'S+ ' : ''}${riserLabel(ok)}`;
  const riserKind = edge => (edge.pipeRiser && edge.pipeRiserDouble ? 'doppelt' : 'ja');
  // Zugeklappte Ergebnisgruppen bleiben zu, auch wenn die nächste Berechnung die Listen neu aufbaut.
  const closedResultGroups = new Set();
  function resultGroup(className, title) {
    const group = document.createElement('details'),
      heading = document.createElement('summary');
    group.className = `result-group ${className}`;
    group.open = !closedResultGroups.has(className);
    group.addEventListener('toggle', () => {
      if (group.open) closedResultGroups.delete(className);
      else closedResultGroups.add(className);
    });
    heading.textContent = title;
    group.append(heading);
    return group;
  }
  // Arbeitsliste der Steigleitungen: je Eintrag Rohre, Geschwindigkeiten, Status und bei Mängeln der Grund.
  function riserEntry(edge, {edgeNodes}, result) {
    const row = result.rows.find(item => item.edgeId === edge.id && item.type === 'suction'),
      relation = edgeNodes.get(edge.id),
      nodeName = id => project.nodes.find(node => node.id === id)?.name || '—',
      stale = project.resultStale || !(row.riserLengthM > 0),
      ok = riserSuccess(edge, result),
      issues = result.issues.filter(issue => RISER_ISSUES.includes(issue.type) && issue.edgeId === edge.id),
      entry = document.createElement('button'),
      part = (className, text, parent = entry) => {
        const element = document.createElement('span');
        element.className = className;
        element.textContent = text;
        parent.append(element);
        return element;
      };
    entry.type = 'button';
    entry.dataset.riser = edge.id;
    entry.className = `riser-result ${stale || ok ? '' : issues.some(issue => issue.severity === 'critical') ? 'limit' : 'check'}`;
    entry.classList.toggle('selected', selection?.kind === 'edge' && selection.id === edge.id);
    entry.title = 'Steigleitung ansehen und ändern';
    part('riser-name', `${nodeName(relation?.child || edge.to)} ↔ ${nodeName(relation?.parent || edge.from)}`);
    part(`riser-state ${ok ? 'success' : ''}`, stale ? 'neu berechnen' : ok ? 'OK' : 'prüfen');
    entry.onclick = () => {
      selection = {kind: 'edge', id: edge.id};
      // Der Eintrag bleibt unter dem Mauszeiger stehen, statt zur Rohrstrecke zu springen.
      revealSelection.last = edge.id;
      updateSelection();
      drawNetwork();
      openRiserDialog(edge, true);
    };
    if (!(row.riserLengthM > 0)) return entry;
    const size = sizeId => displaySizeLabel({...row, sizeId}).replace(/ mm$/, ''),
      readings = riserReadings(row, result.settings),
      flawed = ([, , rating]) => rating === 'low' || rating === 'high',
      // Bei doppelter Ausführung zählt je Lastfall die auffällige, sonst die langsamere Leitung.
      worst = list =>
        list.find(flawed) || list.filter(([, value]) => typeof value === 'number').sort((x, y) => x[1] - y[1])[0],
      values = row.riserDouble ? [worst([readings.small[0], readings.large[0]]), readings.small[1]] : readings.single;
    part(
      'riser-pipes',
      row.riserDouble
        ? `doppelt ${size(row.riserSizeId)} + ${size(row.riserLargeSizeId)} mm`
        : `einfach ${size(row.riserSizeId)} mm`
    );
    part('riser-meters', `↑ ${row.riserDouble ? '2 × ' : ''}${format(row.riserLengthM, 1)} m`);
    // Auffällige Werte stehen beim Grund darunter und nicht doppelt.
    const shown = values.filter(item => item && (stale || !flawed(item))),
      speeds = shown.length ? part('riser-speeds', '') : null;
    for (const [label, value] of shown)
      part(
        'riser-speed',
        typeof value === 'number' ? `${format(value, 1)} m/s` : value,
        part('', `${label.split(' ')[0]} `, speeds)
      );
    if (stale) return entry;
    for (const issue of issues) {
      const text = issue.detail || issue.message;
      if (ok) part('riser-reason reviewed', `Geprüft: ${RiserReview.statement(text)}`);
      else part('riser-reason', text);
    }
    if (!ok && issues.length && edge.riserReview)
      part('riser-reason notice', 'Frühere Bestätigung gilt nicht mehr: Ausführung oder Werte haben sich geändert.');
    // Hinweise außerhalb der eingestellten Lastfälle zählen nicht zur Bewertung.
    for (const notice of result.notices || [])
      if (notice.type === 'part-load' && notice.edgeId === edge.id)
        part('riser-reason notice', `Hinweis: ${notice.detail || notice.message}`);
    return entry;
  }
  function riserGroup(result) {
    if (!result?.rows || result.mode === 'secondary' || !project.edges.some(edge => riserInResult(edge, result)))
      return null;
    const order = resultEdgeOrder(),
      entries = order.orderedEdges
        .filter(edge => riserInResult(edge, result))
        .map(edge => riserEntry(edge, order, result)),
      open = entries.filter(entry => entry.matches('.check,.limit')).length,
      group = resultGroup('riser-results', 'Steigleitungen'),
      count = document.createElement('span');
    count.className = `riser-count ${open ? 'open' : ''}`;
    count.textContent = project.resultStale
      ? 'neu berechnen'
      : open
        ? `${open} von ${entries.length} prüfen`
        : entries.length > 1
          ? 'alle OK'
          : 'OK';
    group.firstChild.append(count);
    group.append(...entries);
    return group;
  }
  // Baut die Liste nach jeder Änderung am Netz neu auf; sie steht unter den Kühlstellen.
  function syncRiserList() {
    const current = $('results').querySelector('.riser-results'),
      next = $('results').dataset.hasResult === '1' ? riserGroup(project.lastResult) : null;
    if (current && next) current.replaceWith(next);
    else if (current) current.remove();
    else if (next) $('results').querySelector('.endpoint-results')?.after(next);
  }
  function showRiserList() {
    const group = $('results').querySelector('.riser-results');
    if (!group) return;
    group.open = true;
    const entry = group.querySelector('.riser-result:is(.check,.limit)') || group.querySelector('.riser-result');
    entry.focus({preventScroll: true});
    entry.scrollIntoView({block: 'center'});
  }
  // Nach dem Übernehmen oder Entfernen weiter zum nächsten offenen Eintrag, damit sich die Liste abarbeiten lässt.
  // Wer inzwischen woanders arbeitet, behält seinen Fokus.
  let riserFocus = null;
  function focusNextRiser() {
    const from = riserFocus;
    riserFocus = null;
    if (!from || (document.activeElement && document.activeElement !== document.body)) return;
    const edges = resultEdgeOrder().orderedEdges,
      start = edges.findIndex(edge => edge.id === from),
      entries = [...$('results').querySelectorAll('.riser-result')],
      entry = id => entries.find(item => item.dataset.riser === id),
      following = [...edges.slice(start + 1), ...edges.slice(0, start + 1)].map(edge => entry(edge.id)).filter(Boolean);
    const next = (following.find(item => item.matches('.check,.limit')) || entry(from) || following[0])?.dataset.riser;
    if (!next) return;
    // Die Auswahl geht mit, damit Liste und Plan dieselbe Steigleitung markieren.
    selection = {kind: 'edge', id: next};
    revealSelection.last = next;
    updateSelection();
    drawNetwork();
    [...$('results').querySelectorAll('.riser-result')].find(item => item.dataset.riser === next)?.focus();
  }
  function syncResultSelection() {
    for (const section of document.querySelectorAll('.result-section[data-edge]'))
      section.classList.toggle('selected', selection?.kind === 'edge' && section.dataset.edge === selection.id);
    for (const entry of document.querySelectorAll('.riser-result'))
      entry.classList.toggle('selected', selection?.kind === 'edge' && entry.dataset.riser === selection.id);
    for (const row of document.querySelectorAll('.endpoint-result[data-node]'))
      row.classList.toggle('selected', selection?.kind === 'node' && row.dataset.node === selection.id);
    for (const row of document.querySelectorAll('.terminal-card[data-terminal-id]'))
      row.classList.toggle('selected', selection?.kind === 'node' && row.dataset.terminalId === selection.id);
    for (const row of document.querySelectorAll('.edge-card[data-edge-card]'))
      row.classList.toggle('selected', selection?.kind === 'edge' && row.dataset.edgeCard === selection.id);
  }
  // Holt den Eintrag zur Auswahl in der sichtbaren Liste in den Blick, aber nur bei neuer Auswahl.
  function revealSelection() {
    if (revealSelection.last === selection?.id) return;
    revealSelection.last = selection?.id;
    const card =
      selection &&
      document.querySelector(
        '.inspector-panel:not([hidden]) :is(.terminal-card,.result-section,.endpoint-result).selected'
      );
    if (!card) return;
    const group = card.closest('details:not([open])');
    if (group) group.open = true;
    // Mittig mit Umfeld zeigen; beim Klick in die Liste selbst bleibt der Eintrag unter dem Mauszeiger stehen.
    card.scrollIntoView({block: card.matches(':hover') ? 'nearest' : 'center'});
  }
  function updateHistoryButtons() {
    $('undo').disabled = !history.length;
    $('redo').disabled = !future.length;
  }
  function updateFreezeTemperature() {
    const fluid = document.querySelector('[data-setting="secondaryFluid"]')?.value,
      input = $('freezeTemperatureDisplay');
    if (!fluid) return;
    if (fluid === 'WATER') {
      input.value = '0.0';
      return;
    }
    try {
      const concentration = Number(document.querySelector('[data-setting="glycolConcentrationMassPercent"]').value),
        info = RohrStoffdaten.secondaryInfo(fluid);
      if (!Number.isFinite(concentration) || concentration < info.min || concentration > info.max) {
        input.value = '';
        return;
      }
      {
        const freezeC = RohrStoffdaten.secondaryFreezeTemperature(fluid, concentration);
        input.value = Number.isFinite(freezeC) ? freezeC.toFixed(1) : '';
      }
    } catch {
      input.value = '—';
    }
  }
  function updateGlycolConcentrationFromFreeze() {
    const fluid = document.querySelector('[data-setting="secondaryFluid"]')?.value,
      input = $('freezeTemperatureDisplay'),
      concentrationInput = document.querySelector('[data-setting="glycolConcentrationMassPercent"]'),
      target = Number(input.value);
    if (!fluid || fluid === 'WATER' || !Number.isFinite(target)) return;
    try {
      const info = RohrStoffdaten.secondaryInfo(fluid),
        freezeAt = concentration => RohrStoffdaten.secondaryFreezeTemperature(fluid, concentration);
      let low = info.min,
        high = info.max,
        lowValue = freezeAt(low),
        highValue = freezeAt(high);
      if (target >= Math.max(lowValue, highValue)) {
        concentrationInput.value = info.min;
        updateFreezeTemperature();
        return;
      }
      if (target <= Math.min(lowValue, highValue)) {
        concentrationInput.value = info.max;
        updateFreezeTemperature();
        return;
      }
      const increasing = highValue > lowValue;
      for (let iteration = 0; iteration < 30; iteration++) {
        const middle = (low + high) / 2,
          value = freezeAt(middle);
        if (value < target === increasing) low = middle;
        else high = middle;
      }
      concentrationInput.value = Number(((low + high) / 2).toFixed(info.manufacturer ? 1 : 2));
      updateFreezeTemperature();
    } catch {}
  }
  // Meldung über der Zeichenfläche. Fehler bleiben stehen, bis sie geschlossen werden.
  function toast(message, field, action, sticky = false) {
    const box = $('toast'),
      button = $('toastAction');
    $('toastText').textContent = message;
    box.classList.toggle('error', sticky);
    button.hidden = !action;
    button.textContent = action?.label || '';
    button.onclick = () => {
      hideToast();
      action.run();
    };
    // Neu einblenden, damit die Meldung auch über einem geöffneten Dialog liegt.
    if (box.matches(':popover-open')) box.hidePopover();
    box.showPopover();
    if (field) showFieldError(field, message);
    clearTimeout(toast.timer);
    if (!sticky) toast.timer = setTimeout(hideToast, action ? 12000 : 6000);
  }
  const notifyError = message => toast(message, null, null, true);
  function hideToast() {
    clearTimeout(toast.timer);
    if ($('toast').matches(':popover-open')) $('toast').hidePopover();
  }
  $('toastClose').onclick = hideToast;
  function showFieldError(field, message) {
    const host =
      field.closest('.terminal-card:not(.edge-card),.edge-card-grid') || field.closest('label') || field.parentElement;
    let error = host.querySelector('.inline-field-error');
    if (!error) {
      error = document.createElement('small');
      error.className = 'field-error inline-field-error';
      error.id = `field-error-${Math.random().toString(36).slice(2, 9)}`;
      host.append(error);
    }
    error.textContent = message;
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', error.id);
    field.addEventListener(
      'input',
      () => {
        error.remove();
        field.removeAttribute('aria-invalid');
        field.removeAttribute('aria-describedby');
      },
      {once: true}
    );
  }
  function syncScaleField() {
    const calibrated = project.calibration > 0;
    $('scaleInput').value = calibrated
      ? new Intl.NumberFormat('de-DE', {maximumFractionDigits: 5, useGrouping: false}).format(project.calibration)
      : '';
    $('calibrate').classList.toggle('calibrated', calibrated);
    $('calibrate').innerHTML =
      `<svg class="icon" aria-hidden="true"><use href="#i-${calibrated ? 'check' : 'ruler'}"/></svg> <span class="btn-label">Maßstab</span>${calibrated ? '<span class="visually-hidden"> (kalibriert)</span>' : ''}`;
    $('calibrate').title = calibrated ? 'Maßstab gesetzt – erneut kalibrieren (M)' : 'Maßstab festlegen (M)';
  }
  function updateScale() {
    syncScaleField();
    renderTerminals();
    renderEdges();
  }
  function duplicateSelection() {
    if (refuseEditing()) return;
    const ids = multiSelection.size
      ? [...multiSelection]
      : selection?.kind === 'node'
        ? [selection.id]
        : selection?.kind === 'edge'
          ? [
              project.edges.find(edge => edge.id === selection.id)?.from,
              project.edges.find(edge => edge.id === selection.id)?.to
            ]
          : [];
    if (!ids.length) return;
    const chosen = new Set(ids),
      candidate = clone({nodes: project.nodes, edges: project.edges}),
      copies = new Map();
    for (const node of project.nodes.filter(item => chosen.has(item.id))) {
      const copy = {
        ...clone(node),
        id: uid(node.type),
        type: node.type === 'start' ? 'junction' : node.type,
        name: (node.name || 'Knoten') + ' Kopie',
        x: node.x + 40,
        y: node.y + 40
      };
      copies.set(node.id, copy.id);
      candidate.nodes.push(copy);
    }
    for (const edge of project.edges.filter(item => copies.has(item.from) && copies.has(item.to))) {
      const copy = clone(edge);
      // Die Kopie ist eine eigene Steigleitung und wird für sich geprüft.
      delete copy.riserReview;
      copy.id = uid('edge');
      copy.from = copies.get(edge.from);
      copy.to = copies.get(edge.to);
      copy.points = edge.points?.map(point => ({x: point.x + 40, y: point.y + 40}));
      candidate.edges.push(copy);
    }
    try {
      const issue = Editor.geometryIssues(candidate)[0];
      if (issue) throw Error(issue.message);
      Editor.connectTopology(candidate, uid);
      remember();
      project.nodes = candidate.nodes;
      project.edges = candidate.edges;
      multiSelection = new Set(copies.values());
      selection = {kind: 'node', id: multiSelection.values().next().value};
      renderAll();
      invalidate();
      toast('Auswahl dupliziert und 40 Planpunkte versetzt.');
    } catch (error) {
      notifyError('Duplizieren nicht möglich: ' + error.message);
    }
  }
  function onDelete() {
    if ((!selection && !multiSelection.size) || refuseEditing()) return;
    remember();
    let next = project;
    const ids = multiSelection.size ? [...multiSelection] : [selection.id];
    for (const id of ids)
      if (next.nodes.some(node => node.id === id)) next = Editor.deleteSelection(next, {kind: 'node', id});
      else if (next.edges.some(edge => edge.id === id)) next = Editor.deleteSelection(next, {kind: 'edge', id});
    project.nodes = next.nodes;
    project.edges = next.edges;
    selection = null;
    multiSelection.clear();
    resetPipe();
    renderAll();
    invalidate();
  }
  function format(v, d = 2) {
    if (!Number.isFinite(v)) return '—';
    const cache = format.cache || (format.cache = new Map());
    let formatter = cache.get(d);
    if (!formatter) {
      formatter = new Intl.NumberFormat('de-DE', {
        minimumFractionDigits: d,
        maximumFractionDigits: d,
        useGrouping: false
      });
      cache.set(d, formatter);
    }
    return formatter.format(v);
  }
  function materialOuterDiameter(row) {
    const sizeId = String(row?.sizeId || ''),
      sizeLabel = String(row?.sizeLabel || '');
    for (const series of RohrKatalog.series || []) {
      const size = (series.sizes || []).find(
        item =>
          `${item.odMm}x${item.wallMm}` === sizeId || (sizeLabel && RohrRunnerEngine.sizeLabel(item) === sizeLabel)
      );
      if (size) return Number(size.odMm) || 0;
    }
    const match =
      sizeId.match(/^([0-9]+(?:\.[0-9]+)?)(?:x|$)/i) || sizeLabel.match(/^\s*([0-9]+(?:[.,][0-9]+)?)\s*(?:×|x)/i);
    return Number(match?.[1]?.replace(',', '.')) || 0;
  }
  function materialGroups(items, keyOf, labelOf, valueOf, sortValueOf) {
    const groups = new Map();
    for (const item of items) {
      const key = keyOf(item),
        current = groups.get(key) || {label: labelOf(item), value: 0, sort: sortValueOf(item)};
      current.value += valueOf(item);
      groups.set(key, current);
    }
    return [...groups.values()].sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, 'de'));
  }
  function splitRiserMaterialRows(rows) {
    return rows.flatMap(row => {
      const riserLength = Number(row.riserLengthM) || 0;
      if (row.type !== 'suction' || !riserLength) return [{...row, riser: false}];
      return [
        {...row, lengthM: Math.max(0, row.lengthM - riserLength), riser: false},
        {...row, sizeId: row.riserSizeId || row.sizeId, lengthM: riserLength, riser: true},
        // Beide Leitungen einer doppelten Steigleitung haben die eingegebene Länge.
        ...(row.riserDouble ? [{...row, sizeId: row.riserLargeSizeId, lengthM: riserLength, riser: true}] : [])
      ].filter(item => item.lengthM > 0);
    });
  }
  function renderMaterialList(result) {
    const box = $('materials');
    box.replaceChildren();
    const rowsByEdge = new Map(result.rows.map(row => [`${row.edgeId}:${row.type}`, row])),
      groupRows = (title, units, rows, labelKey, valueKey, valueDigits = 1) => {
        const section = document.createElement('details');
        section.className = 'material-section';
        section.open = true;
        const heading = document.createElement('summary');
        heading.className = 'material-section-heading';
        heading.innerHTML = `<b>${escapeHtml(title)}</b><span class="material-unit">${escapeHtml(units)}</span>`;
        section.append(heading);
        if (!rows.length) {
          const empty = document.createElement('p');
          empty.className = 'material-empty';
          empty.textContent = 'Keine Positionen';
          section.append(empty);
          return section;
        }
        const table = document.createElement('div');
        table.className = 'material-table';
        for (const row of rows) {
          const line = document.createElement('div');
          line.className = 'material-row';
          const label = document.createElement('span');
          label.textContent = row[labelKey];
          const amount = document.createElement('b');
          amount.textContent = `${format(row[valueKey], valueDigits)} ${units}`;
          line.append(label, amount);
          table.append(line);
        }
        section.append(table);
        return section;
      };
    const diameterText = diameter => format(diameter, diameter % 1 ? 2 : 0),
      teeTakeoff = window.RohrRunnerMaterials.teePositions(
        project.nodes,
        project.edges,
        result.rows,
        ['suction', 'liquid'],
        materialOuterDiameter
      ),
      riserFittings = window.RohrRunnerMaterials.doubleRiserFittings(result.rows, materialOuterDiameter);
    const teeGroups = materialGroups(
      [...teeTakeoff.tees, ...riserFittings.tees],
      item => item.diameterMm,
      item => `Ø ${diameterText(item.diameterMm)} mm`,
      () => 1,
      item => item.diameterMm
    );
    const reducerGroups = materialGroups(
      [...teeTakeoff.reducers, ...riserFittings.reducers],
      item => `${item.outerMm}:${item.innerMm}`,
      item => `${diameterText(item.outerMm)}a–${diameterText(item.innerMm)}i mm`,
      () => 1,
      item => item.outerMm * 1000 + item.innerMm
    );
    const siphonGroups = materialGroups(
      riserFittings.siphons,
      item => item.diameterMm,
      item => `Ø ${diameterText(item.diameterMm)} mm`,
      () => 1,
      item => item.diameterMm
    );
    const appendTeeMaterials = () => {
      box.append(groupRows('T-Stücke · gleich', 'Stk.', teeGroups, 'label', 'value', 0));
      box.append(groupRows('Reduzierungen / Absatznippel', 'Stk.', reducerGroups, 'label', 'value', 0));
      if (siphonGroups.length)
        box.append(groupRows('Ölsiphon · doppelte Steigleitung', 'Stk.', siphonGroups, 'label', 'value', 0));
    };
    if (result.mode === 'secondary') {
      const connectionLabel = row => {
        const series = RohrKatalog.series.find(item => item.id === result.settings?.secondaryPipeSeries),
          size = series?.sizes.find(item => `${item.odMm}x${item.wallMm}` === row.sizeId);
        if (size?.dn && size?.inch) return `DN ${size.dn} · ${size.inch.trim().replace(/\s+/g, '-')}"`;
        if (result.settings?.secondaryPipeSeries === 'viega-temponox') {
          const nominal = {
            15: [12, '3/8'],
            18: [15, '1/2'],
            22: [20, '3/4'],
            28: [25, '1'],
            35: [32, '1 1/4'],
            42: [40, '1 1/2'],
            54: [50, '2'],
            64: [65, '2 1/2'],
            76.1: [80, '3'],
            88.9: [100, '4'],
            108: [125, '5']
          }[Number(size?.odMm)];
          if (nominal) return `DN ${nominal[0]} · ${nominal[1].replace(/\s+/g, '-')}"`;
        }
        return displaySizeLabel(row);
      };
      const plainDiameter = row => `Ø ${format(materialOuterDiameter(row), materialOuterDiameter(row) % 1 ? 2 : 0)} mm`;
      const pipes = materialGroups(
        result.rows,
        row => row.sizeId,
        row => displaySizeLabel(row),
        row => Number(row.lengthM) || 0,
        row => materialOuterDiameter(row)
      );
      box.append(groupRows('Rohrleitungen', 'm', pipes, 'label', 'value'));
      const insulation = materialGroups(
        result.rows,
        row => materialOuterDiameter(row),
        row => plainDiameter(row),
        row => Number(row.lengthM) || 0,
        row => materialOuterDiameter(row)
      );
      box.append(groupRows('Armaflex Schlauch', 'm', insulation, 'label', 'value'));
      appendTeeMaterials();
      const valves = [];
      for (const node of project.nodes.filter(item => item.type === 'endpoint')) {
        const edge = project.edges.find(item => item.from === node.id || item.to === node.id);
        for (const type of ['suction', 'liquid']) {
          const row = edge && rowsByEdge.get(`${edge.id}:${type}`);
          if (row)
            valves.push({key: row.sizeId, label: connectionLabel(row), value: 1, sort: materialOuterDiameter(row)});
        }
      }
      box.append(
        groupRows(
          'Kugelhähne',
          'Stk.',
          materialGroups(
            valves,
            item => item.key,
            item => item.label,
            () => 1,
            item => item.sort
          ),
          'label',
          'value',
          0
        )
      );
      return;
    }
    const pipeMaterialRows = splitRiserMaterialRows(result.rows);
    const lineTypes = [
      ['suction', 'Saugleitung'],
      ['liquid', 'Flüssigkeitsleitung']
    ];
    for (const [riser, title] of [
      [false, 'Rohrleitung'],
      [true, 'Steigleitung · Saugleitung']
    ]) {
      const pipes = materialGroups(
        pipeMaterialRows.filter(row => row.riser === riser),
        row => row.sizeId || row.sizeLabel,
        row => displaySizeLabel(row),
        row => Number(row.lengthM) || 0,
        row => materialOuterDiameter(row)
      );
      if (pipes.length) box.append(groupRows(title, 'm', pipes, 'label', 'value'));
    }
    for (const [type, title] of lineTypes) {
      for (const riser of type === 'suction' ? [false, true] : [false]) {
        const materialRows = pipeMaterialRows.filter(row => row.type === type && row.riser === riser);
        const hoses = materialGroups(
          materialRows,
          row => materialOuterDiameter(row),
          row => `Ø ${format(materialOuterDiameter(row), materialOuterDiameter(row) % 1 ? 2 : 0)} mm`,
          row => Number(row.lengthM) || 0,
          row => materialOuterDiameter(row)
        );
        if (hoses.length)
          box.append(groupRows(`Armaflex Schlauch · ${riser ? 'Steigleitung' : title}`, 'm', hoses, 'label', 'value'));
      }
    }
    appendTeeMaterials();
    for (const [type, title] of lineTypes) {
      const valves = [];
      for (const node of project.nodes.filter(item => item.type === 'endpoint')) {
        const edge = project.edges.find(item => item.from === node.id || item.to === node.id);
        const row = edge && rowsByEdge.get(`${edge.id}:${type}`);
        if (row)
          valves.push({
            sizeId: materialOuterDiameter(row),
            label: `Ø ${diameterText(materialOuterDiameter(row))} mm`,
            value: 1,
            sort: materialOuterDiameter(row)
          });
      }
      const pieces = materialGroups(
        valves,
        item => item.sizeId,
        item => item.label,
        () => 1,
        item => item.sort
      );
      box.append(groupRows(`Kugelabsperrventile · ${title}`, 'Stk.', pieces, 'label', 'value', 0));
    }
  }
  function displaySizeLabel(row) {
    const seriesId =
        project.lastResult?.mode === 'secondary'
          ? project.lastResult.settings?.secondaryPipeSeries
          : project.lastResult?.fluid === 'R744'
            ? 'k65-inch-120bar'
            : 'cuprofrio-metric',
      size = RohrKatalog.series
        .find(series => series.id === seriesId)
        ?.sizes.find(item => `${item.odMm}x${item.wallMm}` === row.sizeId);
    return size ? RohrRunnerEngine.sizeLabel(size) : row.sizeLabel;
  }
  function sizeOptions() {
    const secondary = project.settings.mode === 'secondary',
      series = RohrKatalog.series.find(
        item =>
          item.id ===
          (secondary
            ? project.settings.secondaryPipeSeries
            : project.settings.fluid === 'R744'
              ? 'k65-inch-120bar'
              : 'cuprofrio-metric')
      ),
      pressure = Number(project.settings.designPressureBar) + 1.01325;
    return (series?.sizes || [])
      .filter(size => secondary || (size.catalogBar ?? 120) >= pressure)
      .map(size => ({id: `${size.odMm}x${size.wallMm}`, label: RohrRunnerEngine.sizeLabel(size)}));
  }
  function appendSizeOptions(select, options, autoSizeId) {
    const autoSize = options.find(size => size.id === autoSizeId);
    select.append(new Option(autoSize ? `${autoSize.label.replace(/ mm$/, '')} auto` : 'Automatisch', 'auto'));
    for (const size of options) select.append(new Option(size.label, size.id));
  }
  function autoSizeIdFor(edge, type, row) {
    return row && !row.manual ? row.sizeId : edge.thermal?.[type]?.autoSizeId || null;
  }
  // Gilt für beide Stellen, an denen sich eine Rohrgröße ändern lässt.
  let keepOtherSizes = true;
  try {
    keepOtherSizes = localStorage.getItem('rohrrunner.keepSizes.v1') !== '0';
  } catch {}
  for (const box of document.querySelectorAll('.keep-sizes input')) {
    box.checked = keepOtherSizes;
    box.addEventListener('change', () => {
      keepOtherSizes = box.checked;
      for (const other of document.querySelectorAll('.keep-sizes input')) other.checked = keepOtherSizes;
      try {
        localStorage.setItem('rohrrunner.keepSizes.v1', keepOtherSizes ? '1' : '0');
      } catch {}
    });
  }
  function setResultSize(edgeId, type, sizeId) {
    const edge = project.edges.find(item => item.id === edgeId);
    if (!edge) return;
    remember();
    const current = edge.thermal?.[type] || {},
      row = project.lastResult?.rows.find(item => item.edgeId === edgeId && item.type === type),
      autoSizeId = autoSizeIdFor(edge, type, row),
      locked =
        project.resultStale || !keepOtherSizes
          ? null
          : {rows: project.lastResult?.rows, changedKey: `${edgeId}:${type}`};
    edge.thermal = {
      ...edge.thermal,
      [type]: {
        ...current,
        mode: sizeId === 'auto' ? 'auto' : 'manual',
        sizeId: sizeId === 'auto' ? null : sizeId,
        autoSizeId: sizeId === 'auto' ? null : autoSizeId
      }
    };
    renderEdges();
    invalidate();
    calculate(locked);
  }
  // Werte der Tafeln je Leitung: Beschriftung, Geschwindigkeit oder Text und Bewertung (ok, low = zu langsam,
  // high = zu schnell, off). Das Gas wird nach oben hin schneller; gezeigt wird der Wert, der die Bewertung bestimmt.
  function riserReadings(row, settings) {
    const minimum = Number(settings.minVelocityMS),
      maximum = Number(settings.maxVelocityMS),
      reading = (label, slowest, fastest) =>
        slowest < minimum - 1e-6
          ? [label, slowest, 'low']
          : fastest > maximum + 1e-6
            ? [label, fastest, 'high']
            : [label, slowest, 'ok'],
      full = Number(settings.simultaneity ?? 1) === 1 ? 'Volllast' : 'Auslegung',
      hasPartLoad = Number.isFinite(row.partLoadVelocityMS),
      // Ohne vorgegebene Teillast ist der kleinste Einzelbetrieb einer einfachen Steigleitung nur ein Hinweis.
      rated = row.riserDouble || Number(settings.minPartLoadPercent) > 0,
      partLoadLabel = `Teillast ${format(row.partLoadKW, 1)}\u00a0kW`,
      partLoad = !hasPartLoad
        ? ['Teillast', 'immer 100 %', 'off']
        : rated
          ? reading(partLoadLabel, row.partLoadVelocityMS, row.partLoadVelocityMaxMS)
          : [partLoadLabel, row.partLoadVelocityMS, 'off'];
    if (!row.riserDouble) return {single: [reading(full, row.riserVelocityMinMS, row.riserVelocityMaxMS), partLoad]};
    const siphon = !hasPartLoad ? 'immer 100 %' : row.partLoadSmallOnly ? 'Öl verschließt' : 'bleibt offen';
    return {
      small: [reading(full, row.riserSmallVelocityMS, row.riserSmallVelocityMaxMS), partLoad],
      large: [reading(full, row.riserLargeVelocityMS, row.riserLargeVelocityMaxMS), ['Teillast', siphon, 'off']]
    };
  }
  const narrowRiser = window.matchMedia?.('(max-width: 640px)');
  // Zeichnet Verlauf, Werte und Bewertung. Ohne Ergebniszeile (laufende Prüfung, Fehler) bleibt die Zeichnung neutral.
  // Die Eingabefelder bleiben bestehen und werden nur an ihre Stelle gerückt, damit Eingaben den Fokus behalten.
  function drawRiserFigure(state, message, row = null, settings = null) {
    const dialog = $('riserDialog'),
      double = Boolean(dialog.dataset.double),
      narrow = Boolean(narrowRiser?.matches),
      view = dialog._view,
      readings = row ? riserReadings(row, settings) : {},
      kinds = double ? ['small', 'large'] : ['single'],
      states = Object.fromEntries(
        kinds.map(kind => [
          kind,
          // Eine bestätigte Steigleitung ist grün; der abweichende Wert bleibt auf der Tafel markiert.
          !row
            ? 'idle'
            : state !== 'ok' && readings[kind].some(([, , rating]) => ['low', 'high'].includes(rating))
              ? 'low'
              : 'ok'
        ])
      );
    // Die Bewertung der Berechnung gilt auch, wenn kein einzelner Tafelwert sie erklärt.
    if (row && state !== 'ok' && kinds.every(kind => states[kind] === 'ok')) states[kinds[0]] = 'low';
    dialog._redraw = () => drawRiserFigure(state, message, row, settings);
    $('riserPreview').className = `riser-preview ${state}`;
    $('riserStatus').textContent = message;
    if (settings) $('riserLimits').textContent = riserLimits(settings);
    const size = (id, fallback) => Number.parseFloat($(id).value) || fallback,
      sealed = Boolean(row?.partLoadSmallOnly),
      figure = window.RohrRunnerRiserFigure.draw({
        double,
        narrow,
        mainMm: view.mainMm,
        // Solange die Berechnung die Größen erst vorschlägt, stehen übliche Verhältnisse in der Zeichnung.
        smallMm: size('riserSmallSize', view.mainMm * 0.5),
        largeMm: double ? size('riserLargeSize', view.mainMm * 0.75) : size('riserSize', view.mainMm),
        mainLabel: view.mainLabel,
        from: view.from,
        to: view.to,
        smallState: states.small,
        largeState: double ? states.large : states.single,
        oil: !row ? '' : sealed ? 'sealed' : 'pool',
        hint: !double
          ? 'Unterbogen sammelt Öl'
          : narrow || (row && !sealed)
            ? 'Ölsiphon'
            : 'Ölsiphon · schließt bei Teillast'
      }),
      place = (element, spot) => {
        element.style.left = spot ? `${spot.left}%` : '';
        element.style.top = spot ? `${spot.top}%` : '';
      };
    $('riserDrawing').innerHTML = figure.svg;
    place($('riserLengthField'), figure.spots.length);
    for (const kind of kinds) {
      const card = dialog.querySelector(`[data-riser-card="${kind}"]`);
      card.className = `riser-card ${states[kind]}`;
      place(card, narrow ? null : figure.spots[kind]);
      card.querySelector('.riser-values').replaceChildren(
        ...(
          readings[kind] || [
            ['Volllast', '–', 'off'],
            ['Teillast', '–', 'off']
          ]
        ).map(([label, value, rating]) => {
          const line = document.createElement('div'),
            name = document.createElement('span'),
            reading = document.createElement('strong');
          line.className = `riser-value ${rating}`;
          if (rating === 'low') line.title = 'Zu langsam';
          if (rating === 'high') line.title = 'Zu schnell';
          name.textContent = label;
          line.append(document.createElement('i'), name, reading);
          if (typeof value === 'number') {
            const unit = document.createElement('small');
            unit.textContent = 'm/s';
            reading.append(format(value, 1), unit);
          } else {
            reading.className = 'word';
            reading.textContent = value;
          }
          return line;
        })
      );
    }
  }
  narrowRiser?.addEventListener?.('change', () => {
    if ($('riserDialog').open) $('riserDialog')._redraw?.();
  });
  const riserLimits = settings =>
    `${format(Number(settings.minVelocityMS), 1)} bis ${format(Number(settings.maxVelocityMS), 1)}`;
  function riserSummary(row) {
    return `SL ${displaySizeLabel(row)} · ${format(row.lengthM - row.riserLengthM, 1)} m + ↑ ${row.riserDouble ? '2 × ' : ''}${format(row.riserLengthM, 1)} m`;
  }
  function renderRiserPreview(result, edgeId, reviewed = false) {
    const row = result.rows.find(item => item.edgeId === edgeId && item.type === 'suction');
    if (!row) return drawRiserFigure('limit', '! Kein Ergebnis für diese Rohrstrecke.');
    $('riserCurrent').textContent = riserSummary(row);
    const issues = result.issues.filter(issue => issue.edgeId === edgeId && RISER_ISSUES.includes(issue.type)),
      slow = issues.filter(issue => issue.type === 'oil-return'),
      fast = issues.length > slow.length,
      finding =
        fast && slow.length
          ? 'Zu langsam und zu schnell, je nach Last'
          : fast
            ? 'Höchstgeschwindigkeit überschritten'
            : slow.some(issue => issue.severity === 'critical')
              ? 'Ölrückführung: Geschwindigkeit kritisch'
              : 'Ölrückführung: Mindestgeschwindigkeit unterschritten';
    drawRiserFigure(
      !issues.length || reviewed ? 'ok' : issues.some(issue => issue.severity === 'critical') ? 'limit' : 'check',
      !issues.length
        ? '✓ Geschwindigkeit innerhalb der Grenzen'
        : reviewed
          ? `✓ Geprüft und bestätigt · ${finding}`
          : `! ${finding}`,
      row,
      result.settings
    );
  }
  function openRiserDialog(edge, fromList = false) {
    if (refuseEditing()) return;
    if (calculationStatusTimer !== null) return toast('Berechnung läuft noch.');
    const result = project.lastResult,
      row =
        result?.mode === 'secondary'
          ? null
          : result?.rows?.find(item => item.edgeId === edge.id && item.type === 'suction');
    if (!row) return toast('Bitte zuerst das Netz berechnen.');
    const dialog = $('riserDialog'),
      relation = resultEdgeOrder().edgeNodes.get(edge.id),
      nodeName = id => project.nodes.find(node => node.id === id)?.name || id;
    const diameter = id =>
      RohrKatalog.series.flatMap(series => series.sizes).find(item => `${item.odMm}x${item.wallMm}` === id);
    const base = diameter(row.sizeId),
      available = sizeOptions().filter(
        item => base && RohrRunnerEngine.diameter(diameter(item.id)) <= RohrRunnerEngine.diameter(base) + 1e-9
      );
    dialog.dataset.edgeId = edge.id;
    // Sauggas strömt von der Kühlstelle zum Start.
    const from = nodeName(relation?.child || edge.to),
      to = nodeName(relation?.parent || edge.from);
    $('riserTitle').textContent = `${from} ↔ ${to}`;
    $('riserCurrent').textContent = riserSummary(row);
    $('riserLimits').textContent = riserLimits(settingsFromUI());
    dialog._view = {from, to, mainMm: Number.parseFloat(row.sizeId), mainLabel: `SL ${displaySizeLabel(row)}`};
    const known = (...ids) => ids.find(id => available.some(item => item.id === id)) || '';
    for (const [id, value] of [
      ['riserSize', known(edge.riserSizeId) || 'auto'],
      ['riserSmallSize', known(edge.riserSmallSizeId, row.riserDouble && row.riserSizeId)],
      ['riserLargeSize', known(edge.riserLargeSizeId, row.riserDouble && row.riserLargeSizeId)]
    ]) {
      const select = $(id);
      select.replaceChildren();
      // Automatisch ist die Steigleitung so groß wie das Saugrohr.
      if (id === 'riserSize') appendSizeOptions(select, available, row.sizeId);
      else for (const option of available) select.append(new Option(option.label, option.id));
      select.value = value;
    }
    dialog._reset = false;
    dialog._fromList = fromList;
    syncRiserActions(false, false);
    setRiserTab(Boolean(edge.pipeRiserDouble));
    // Geteilte Strecken haben krumme Längen; das Feld zeigt sie auf Millimeter.
    $('riserLength').value = riserLengthText(edge);
    dialog.showModal();
    checkRiserDialog();
  }
  // Bei einem Hinweis entscheidet der Projektant: als geprüft bestätigen oder offen lassen.
  function syncRiserActions(flawed, reviewed) {
    const apply = $('riserApply');
    $('riserConfirm').hidden = $('riserReviewNote').hidden = !flawed;
    apply.className = flawed ? 'secondary' : 'primary';
    apply.textContent = !flawed
      ? 'Übernehmen und schließen'
      : reviewed
        ? 'Bestätigung aufheben'
        : 'Übernehmen, offen lassen';
  }
  const riserLengthText = edge => String(Number(riserLengthFor(edge).toFixed(3))).replace('.', ',');
  // Stellt den Dialog auf den Anfangszustand; ins Projekt gelangt er wie jede Eingabe erst mit „Übernehmen“.
  function resetRiserDialog() {
    const dialog = $('riserDialog'),
      edge = project.edges.find(item => item.id === dialog.dataset.edgeId);
    if (!edge) return;
    dialog._reset = true;
    $('riserSize').value = 'auto';
    $('riserSmallSize').value = $('riserLargeSize').value = '';
    $('riserLength').value = riserLengthText(edge);
    setRiserTab(false);
    resetRiserCheck();
    checkRiserDialog();
  }
  function removeRiser() {
    const dialog = $('riserDialog'),
      edge = project.edges.find(item => item.id === dialog.dataset.edgeId),
      locked = project.resultStale || !keepOtherSizes ? null : {rows: project.lastResult?.rows};
    if (!edge) return;
    dialog.close();
    riserFocus = dialog._fromList ? edge.id : null;
    remember();
    const removed = history.at(-1);
    clearRiser(edge);
    renderEdges();
    updateLengthDisplays();
    invalidate();
    calculate(locked);
    toast('Steigleitung entfernt.', null, {
      label: 'Rückgängig',
      run: () => {
        if (history.at(-1) === removed) undo();
      }
    });
  }
  // Reiter „Einfach“ und „Doppelt“ des Steigleitungsdialogs
  function setRiserTab(double) {
    $('riserDialog').dataset.double = double ? '1' : '';
    for (const [id, selected] of [
      ['riserTabSingle', !double],
      ['riserTabDouble', double]
    ]) {
      const tab = $(id);
      tab.classList.toggle('active', selected);
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    $('riserPanel').setAttribute('aria-labelledby', double ? 'riserTabDouble' : 'riserTabSingle');
    for (const item of document.querySelectorAll('[data-riser-kind]'))
      item.hidden = (item.dataset.riserKind === 'double') !== double;
  }
  async function checkRiserDialog() {
    const dialog = $('riserDialog'),
      token = (dialog._runId || 0) + 1,
      edge = project.edges.find(item => item.id === dialog.dataset.edgeId),
      length = Editor.parseDecimal($('riserLength').value),
      double = Boolean(dialog.dataset.double),
      sizeId = $('riserSize').value,
      smallSizeId = double ? $('riserSmallSize').value : '',
      largeSizeId = double ? $('riserLargeSize').value : '',
      validLength = Number.isFinite(length) && length > 0,
      badge = $('riserCalcBadge');
    dialog._runId = token;
    dialog._checked = null;
    $('riserApply').disabled = $('riserConfirm').disabled = true;
    $('riserLength').setAttribute('aria-invalid', String(!validLength));
    if (!edge || !validLength || (!double && !sizeId)) {
      drawRiserFigure(
        'limit',
        validLength ? '! Bitte eine Rohrgröße wählen.' : '! Bitte eine Länge größer 0 m eingeben.'
      );
      badge.className = 'badge riser-calc-badge draft hidden';
      return null;
    }
    const candidate = projectForCalculation(
        project.resultStale ? null : {rows: project.lastResult.rows, changedKey: 'riser'}
      ),
      candidateEdge = candidate.edges.find(item => item.id === edge.id),
      settings = settingsFromUI();
    candidateEdge.pipeRiser = true;
    candidateEdge.pipeRiserLengthM = length;
    candidateEdge.riserLengthM = length;
    candidateEdge.suctionRiser = true;
    candidateEdge.pipeRiserDouble = candidateEdge.doubleRiser = double;
    if (double) {
      // Ohne Auswahl schlägt die Berechnung beide Größen vor.
      candidateEdge.riserSmallSizeId = smallSizeId;
      candidateEdge.riserLargeSizeId = largeSizeId;
      delete candidateEdge.riserSizeId;
    } else if (sizeId === 'auto') delete candidateEdge.riserSizeId;
    else candidateEdge.riserSizeId = sizeId;
    drawRiserFigure('pending', 'Steigleitung wird geprüft …');
    const started = performance.now(),
      updateStatus = () => {
        badge.className = 'badge riser-calc-badge running';
        badge.innerHTML = `<i></i><span>BERECHNUNG LÄUFT</span><small>${((performance.now() - started) / 1000).toFixed(1)} s</small>`;
      };
    updateStatus();
    clearInterval(dialog._statusTimer);
    dialog._statusTimer = setInterval(updateStatus, 250);
    try {
      const activeWorker = await ensureWorker();
      if (token !== dialog._runId || !dialog.open) return null;
      let result = null;
      if (activeWorker) {
        const id = ++runId,
          payload = {id, project: candidate, calibration: project.calibration, settings};
        dialog._jobId = id;
        result = await new Promise((resolve, reject) => {
          pending.set(id, {payload, callback: (value, error) => (error ? reject(new Error(error)) : resolve(value))});
          try {
            activeWorker.postMessage(payload);
          } catch {
            pending.delete(id);
            resolve(null);
          }
        });
        if (dialog._jobId === id) dialog._jobId = null;
      }
      if (token !== dialog._runId || !dialog.open) return null;
      if (!result) {
        await RohrStoffdaten.load();
        if (token !== dialog._runId || !dialog.open) return null;
        await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
        if (token !== dialog._runId || !dialog.open) return null;
        result = RohrRunnerEngine.calculate(candidate, project.calibration, settings, RohrStoffdaten, RohrKatalog);
      }
      for (const item of result.rows) {
        const original = project.edges.find(e => e.id === item.edgeId);
        item.manual = original?.thermal?.[item.type]?.mode === 'manual';
      }
      if (token !== dialog._runId || !dialog.open) return null;
      dialog._checked = {edgeId: edge.id, double, sizeId, length, result, settings};
      if (double) {
        const row = result.rows.find(item => item.edgeId === edge.id && item.type === 'suction');
        dialog._checked.smallSizeId = $('riserSmallSize').value = row.riserSizeId;
        dialog._checked.largeSizeId = $('riserLargeSize').value = row.riserLargeSizeId;
      }
      // Bewertet wird diese Steigleitung; den Stand des ganzen Netzes zeigt das Hauptfenster.
      const flawed = result.issues.some(issue => RISER_ISSUES.includes(issue.type) && issue.edgeId === edge.id),
        reviewed = flawed && RiserReview.covers(edge.riserReview, edge.id, result);
      renderRiserPreview(result, edge.id, reviewed);
      syncRiserActions(flawed, reviewed);
      $('riserApply').disabled = $('riserConfirm').disabled = false;
      badge.className = `badge riser-calc-badge ${flawed && !reviewed ? 'warning' : 'valid'}`;
      badge.innerHTML = '<i></i><span>PRÜFUNG ABGESCHLOSSEN</span>';
      return result;
    } catch (error) {
      if (token === dialog._runId && dialog.open) {
        drawRiserFigure('limit', `! ${error.message || 'Berechnung fehlgeschlagen.'}`);
        badge.className = 'badge riser-calc-badge warning';
        badge.innerHTML = '<i></i><span>BERECHNUNG FEHLGESCHLAGEN</span>';
      }
      return null;
    } finally {
      if (token === dialog._runId) {
        clearInterval(dialog._statusTimer);
        dialog._statusTimer = null;
      }
    }
  }
  function applyRiserDialog(confirmed = false) {
    const dialog = $('riserDialog'),
      checked = dialog._checked,
      edge = project.edges.find(item => item.id === checked?.edgeId);
    if (!checked || !edge || !dialog.open || $('riserApply').disabled) return;
    dialog._checked = null;
    $('riserApply').disabled = $('riserConfirm').disabled = true;
    remember();
    if (dialog._reset) for (const key of RISER_SIZE_KEYS) delete edge[key];
    if (checked.double) {
      edge.pipeRiserDouble = true;
      edge.riserSmallSizeId = checked.smallSizeId;
      edge.riserLargeSizeId = checked.largeSizeId;
    } else {
      delete edge.pipeRiserDouble;
      if (checked.sizeId === 'auto') delete edge.riserSizeId;
      else edge.riserSizeId = checked.sizeId;
    }
    edge.pipeRiserLengthM = checked.length;
    const review = confirmed ? RiserReview.record(edge.id, checked.result) : null;
    if (review) edge.riserReview = review;
    else delete edge.riserReview;
    project.settings = checked.settings;
    dialog.close();
    riserFocus = dialog._fromList ? edge.id : null;
    showResult(checked.result, 0);
    updateLengthDisplays();
  }
  function resultEdgeOrder() {
    const start = project.nodes.find(node => node.type === 'start'),
      adjacency = new Map(project.nodes.map(node => [node.id, []])),
      parent = new Map(),
      edgeNodes = new Map(),
      edgeDistance = new Map();
    for (const edge of project.edges) {
      adjacency.get(edge.from)?.push(edge);
      adjacency.get(edge.to)?.push(edge);
    }
    if (start) {
      const queue = [start.id],
        seen = new Set(queue);
      for (let i = 0; i < queue.length; i++)
        for (const edge of adjacency.get(queue[i]) || []) {
          const child = edge.from === queue[i] ? edge.to : edge.from;
          if (seen.has(child)) continue;
          seen.add(child);
          parent.set(child, {id: queue[i], edge});
          edgeNodes.set(edge.id, {parent: queue[i], child});
          queue.push(child);
        }
      for (const endpoint of project.nodes.filter(node => node.type === 'endpoint')) {
        let current = endpoint.id,
          distance = 0;
        while (current !== start.id) {
          const relation = parent.get(current);
          if (!relation) break;
          edgeDistance.set(relation.edge.id, Math.max(edgeDistance.get(relation.edge.id) ?? 0, distance));
          current = relation.id;
          distance++;
        }
      }
    }
    const nodes = new Map(project.nodes.map(node => [node.id, node])),
      rank = edge =>
        edgeDistance.get(edge.id) ??
        (nodes.get(edge.from)?.type === 'endpoint' || nodes.get(edge.to)?.type === 'endpoint'
          ? 1e9
          : nodes.get(edge.from)?.type === 'start' || nodes.get(edge.to)?.type === 'start'
            ? 1e11
            : 1e10);
    return {edgeNodes, orderedEdges: [...project.edges].sort((a, b) => rank(a) - rank(b))};
  }
  function projectForCalculation(locked) {
    const calculation = {nodes: clone(project.nodes), edges: clone(project.edges)};
    for (const edge of calculation.edges) {
      const pipeLength = edge.pipeRiser ? Number(edge.pipeRiserLengthM) || 0 : 0;
      edge.riserLengthM = pipeLength;
      edge.suctionRiser = edge.riserLengthM > 0;
      edge.doubleRiser = edge.suctionRiser && Boolean(edge.pipeRiserDouble);
      if (!edge.suctionRiser || edge.doubleRiser) delete edge.riserSizeId;
    }
    if (!locked?.rows) return calculation;
    const byId = new Map(calculation.edges.map(edge => [edge.id, edge]));
    for (const row of locked.rows) {
      if (`${row.edgeId}:${row.type}` === locked.changedKey) continue;
      const edge = byId.get(row.edgeId);
      if (!edge || edge.thermal?.[row.type]?.mode === 'manual') continue;
      edge.thermal = {...edge.thermal, [row.type]: {...edge.thermal?.[row.type], mode: 'manual', sizeId: row.sizeId}};
    }
    return calculation;
  }
  function resultStatusByEdge(result) {
    const status = new Map();
    if (!result.issues.length) return status;
    const parent = RohrRunnerEngine.analyze(project, project.calibration || 1).parent;
    for (const issue of result.issues) {
      if (issue.type === 'secondary-pressure' && issue.edgeIds) {
        for (const edgeId of issue.edgeIds)
          for (const type of ['suction', 'liquid']) status.set(`${edgeId}:${type}`, 'limit');
        continue;
      }
      if (issue.type === 'velocity' && issue.edgeId) {
        status.set(`${issue.edgeId}:${issue.lineType === 'liquid' ? 'liquid' : 'suction'}`, 'limit');
        continue;
      }
      if (['suction', 'liquid', 'phase'].includes(issue.type) && issue.edgeIds) {
        for (const id of issue.edgeIds) status.set(`${id}:${issue.type === 'suction' ? 'suction' : 'liquid'}`, 'limit');
        continue;
      }
      if (RISER_ISSUES.includes(issue.type)) {
        const edge = project.edges.find(item => item.id === issue.edgeId);
        if (edge) {
          const key = `${edge.id}:suction`,
            next = issue.severity === 'critical' ? 'limit' : 'check';
          if (status.get(key) !== 'limit') status.set(key, next);
        }
        continue;
      }
      const type = ['suction', 'velocity'].includes(issue.type)
        ? 'suction'
        : ['liquid', 'phase'].includes(issue.type)
          ? 'liquid'
          : null;
      if (!type) continue;
      let nodeId = issue.targetId,
        guard = 0;
      while (nodeId && parent.has(nodeId) && guard++ < project.edges.length) {
        const {id: parentId, edge} = parent.get(nodeId),
          row = result.rows.find(item => item.edgeId === edge.id && item.type === type),
          directLimit =
            issue.type === 'phase' ||
            (issue.type === 'velocity' && row?.velocityMS > Number(project.settings.maxVelocityMS)) ||
            (issue.type === 'suction' && row?.temperatureDropK > Number(project.settings.suctionLimitK)) ||
            (issue.type === 'liquid' && row?.temperatureDropK > Number(project.settings.liquidLimitK)),
          next = directLimit ? 'limit' : 'check',
          key = `${edge.id}:${type}`;
        if ((!['suction', 'liquid'].includes(issue.type) || directLimit) && status.get(key) !== 'limit')
          status.set(key, next);
        nodeId = parentId;
      }
    }
    return status;
  }
  function endpointStates(result, id) {
    const state = {suction: '', liquid: '', subcooling: '', other: ''};
    for (const issue of result.issues) {
      if (issue.type === 'velocity') {
        if (issue.targetIds ? issue.targetIds.includes(id) : issue.targetId === id) state.other = 'check';
        continue;
      }
      if (issue.targetId !== id) continue;
      if (issue.type === 'suction') state.suction = 'check';
      else if (issue.type === 'liquid') state.liquid = 'check';
      else if (issue.type === 'phase') state.subcooling = 'limit';
    }
    return {
      ...state,
      row: Object.values(state).includes('limit') ? 'limit' : Object.values(state).includes('check') ? 'check' : ''
    };
  }
  function renderSecondaryResult(result, box) {
    const lineStatus = resultStatusByEdge(result),
      affectedEdges = new Set(
        result.issues.flatMap(issue => [...(issue.edgeIds || []), ...(issue.edgeId ? [issue.edgeId] : [])])
      ),
      affectedEndpoints = new Set(
        result.issues.flatMap(issue => [...(issue.targetIds || []), ...(issue.targetId ? [issue.targetId] : [])])
      );
    const summary = document.createElement('div');
    summary.className = 'secondary-summary';
    const glycolDetails =
      result.secondary.concentrationPercent > 0
        ? `${format(result.secondary.freezeTemperatureC, 1)} °C · ${format(result.secondary.concentrationPercent, 1)} ${result.secondary.concentrationBasis}`
        : `${format(result.secondary.freezeTemperatureC, 1)} °C`;
    const summaryItems = [
      ['Leistung', `${format(result.totalCoolingKW, 1)} kW / ${format(result.secondary.designCoolingKW, 1)} kW`],
      ['Volumenstrom', `${format(result.secondary.totalVolumeFlowM3H, 2)} m³/h`],
      ['Gesamtes Rohrinnenvolumen', `${format(result.secondary.totalPipeVolumeL, 1)} l`],
      ['Frostschutz / Konzentration', glycolDetails],
      ...(result.secondary.glycolMassInPipesKg > 0
        ? [['Glykolmenge im Rohrnetz', `${format(result.secondary.glycolMassInPipesKg, 2)} kg`]]
        : []),
      ...(result.secondary.productMassInPipesKg > 0
        ? [
            [
              `${result.secondary.productName}-Konzentrat im Rohrnetz`,
              `${format(result.secondary.productMassInPipesKg, 2)} kg`
            ]
          ]
        : []),
      [
        'Druckverlust ungünstigster Kreis',
        `${format(result.secondary.worstCircuitPressureDropKPa, 1)} / ${format(result.secondary.pressureDropLimitKPa, 1)} kPa`
      ]
    ];
    for (const [label, value] of summaryItems) {
      const item = document.createElement('div');
      item.className = 'secondary-summary-item';
      item.innerHTML = `<span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b>`;
      summary.append(item);
    }
    box.append(summary);
    const byEdge = new Map();
    for (const row of result.rows) {
      if (!byEdge.has(row.edgeId)) byEdge.set(row.edgeId, {});
      byEdge.get(row.edgeId)[row.type] = row;
    }
    const {edgeNodes, orderedEdges} = resultEdgeOrder(),
      nodes = new Map(project.nodes.map(node => [node.id, node]));
    const table = document.createElement('div');
    table.className = 'result-table secondary-result-table';
    for (const edge of orderedEdges) {
      const rows = byEdge.get(edge.id);
      if (!rows) continue;
      const relation = edgeNodes.get(edge.id),
        from = nodes.get(relation?.child || edge.to),
        to = nodes.get(relation?.parent || edge.from),
        section = document.createElement('section');
      section.className = 'result-section';
      section.classList.toggle('limit', affectedEdges.has(edge.id));
      section.dataset.edge = edge.id;
      section.classList.toggle('selected', selection?.kind === 'edge' && selection.id === edge.id);
      const title = document.createElement('button');
      title.type = 'button';
      title.className = 'result-section-title';
      title.innerHTML = `<b>${escapeHtml(from?.name || '—')} ↔ ${escapeHtml(to?.name || '—')}</b>`;
      title.onclick = () => {
        selection = {kind: 'edge', id: edge.id};
        updateSelection();
        drawNetwork();
      };
      const sizeSelect = (type, row) => {
          const select = document.createElement('select');
          select.className = `result-size-select ${type}`;
          select.setAttribute('aria-label', `${type === 'suction' ? 'Vorlauf' : 'Rücklauf'} Rohrgröße`);
          appendSizeOptions(select, sizeOptions(), autoSizeIdFor(edge, type, row));
          select.value = row.manual ? row.sizeId : 'auto';
          select.onchange = () => setResultSize(edge.id, type, select.value);
          return select;
        },
        line = (type, row) => {
          const state = lineStatus.get(`${edge.id}:${type}`) || '';
          return resultLine(
            type === 'suction' ? 'VL' : 'RL',
            sizeSelect(type, row),
            ['Δp', format(row?.pressureDropKPa, 2), 'kPa', state],
            [format(row?.velocityMS, 2), 'm/s', state]
          );
        };
      const titleRow = document.createElement('div');
      titleRow.className = 'result-title-row';
      titleRow.append(title, resultLength(rows.suction?.lengthM ?? rows.liquid?.lengthM));
      const body = document.createElement('div');
      body.className = 'result-section-row';
      body.append(line('suction', rows.suction), line('liquid', rows.liquid));
      section.append(titleRow, body);
      table.append(section);
    }
    const pipeGroup = resultGroup('pipe-results', 'Rohrstrecken'),
      endpoints = resultGroup('endpoint-results', 'Kühlstellen');
    pipeGroup.append(table);
    const endpointTable = document.createElement('div');
    endpointTable.className = 'secondary-endpoint-table';
    endpointTable.innerHTML =
      '<div class="endpoint-table-header"><span>Kühlstelle</span><span>Leistung</span><span>Volumenstrom</span><span>Druckverlust</span></div>';
    for (const end of result.endpoints) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'endpoint-result secondary-endpoint-result';
      row.classList.toggle('limit', affectedEndpoints.has(end.id));
      row.dataset.node = end.id;
      row.innerHTML = `<b>${escapeHtml(end.name)}</b><span>${format(end.coolingKW, 2)}<i class="unit"> kW</i></span><span>${format(end.flowM3H, 2)}<i class="unit"> m³/h</i></span><span>${format(end.pressureDropKPa, 2)}<i class="unit"> kPa</i></span>`;
      row.onclick = () => {
        selection = {kind: 'node', id: end.id};
        updateSelection();
        drawNetwork();
      };
      endpointTable.append(row);
    }
    endpoints.append(endpointTable);
    box.append(endpoints, pipeGroup);
  }
  function resultMetric(value, unit, state = '') {
    const metric = document.createElement('span'),
      unitText = document.createElement('i');
    metric.className = `result-metric ${state}`;
    unitText.className = 'unit';
    unitText.textContent = ` ${unit}`;
    metric.append(value, unitText);
    return metric;
  }
  function resultLength(lengthM) {
    const length = resultMetric(format(lengthM, 1), 'm');
    length.classList.add('result-length');
    length.title = 'Länge';
    return length;
  }
  // Leitung mit Kurzname und Rohrgröße, darunter ihr Druckverlust und ihre Geschwindigkeit. Die Formelzeichen vor
  // den Werten entfallen in einer schmalen Seitenleiste; was gemeint ist, sagen Einheit und Kurzhinweis.
  function resultLine(name, select, [lossSymbol, ...loss], velocity) {
    const line = document.createElement('div'),
      nameText = document.createElement('span'),
      values = document.createElement('div');
    line.className = 'result-line';
    nameText.className = 'result-line-name';
    nameText.textContent = name;
    values.className = 'result-line-values';
    for (const [symbol, title, metric] of [
      [lossSymbol, 'Druckverlust', resultMetric(...loss)],
      ['v', 'Geschwindigkeit', resultMetric(...velocity)]
    ]) {
      const symbolText = document.createElement('i');
      symbolText.className = 'unit symbol';
      symbolText.textContent = `${symbol} `;
      metric.title = `${title} ${name}`;
      metric.prepend(symbolText);
      values.append(metric);
    }
    line.append(nameText, select, values);
    return line;
  }
  // Meldung anklickbar machen: markiert die betroffene Leitung oder Kühlstelle im Plan.
  function linkToPlan(element, issue) {
    const targetEdge = issue.edgeId || issue.edgeIds?.find(id => project.edges.some(edge => edge.id === id)),
      targetNode = issue.targetId || issue.targetIds?.find(id => project.nodes.some(node => node.id === id));
    if (!targetEdge && !targetNode) return;
    makeActionable(element, 'Betroffenes Element im Plan markieren', () =>
      showInPlan(targetEdge ? {kind: 'edge', id: targetEdge} : {kind: 'node', id: targetNode})
    );
  }
  function makeActionable(element, title, action) {
    element.tabIndex = 0;
    element.setAttribute('role', 'button');
    element.title = title;
    element.addEventListener('click', action);
    element.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      action();
    });
  }
  function showInPlan(target) {
    selection = target;
    drawNetwork();
    updateSelection();
    centerOnSelection();
    stage.focus({preventScroll: true});
  }
  // Hinweise außerhalb der eingestellten Lastfälle und die Annahmen der Rechnung.
  function renderNotices(result) {
    const box = $('resultNotices');
    box.replaceChildren();
    for (const notice of result.notices || []) {
      // Die Teillast einer Steigleitung steht bei ihrem Eintrag.
      if (notice.type === 'part-load') continue;
      const item = document.createElement('div');
      item.className = 'issue notice';
      item.textContent = notice.message;
      linkToPlan(item, notice);
      box.append(item);
    }
    const assumptions = result.model?.assumptions || [];
    if (assumptions.length) {
      const details = document.createElement('details'),
        summary = document.createElement('summary'),
        list = document.createElement('ul');
      details.className = 'assumptions';
      summary.textContent = 'Annahmen dieser Berechnung';
      for (const text of assumptions) {
        const entry = document.createElement('li');
        entry.textContent = text;
        list.append(entry);
      }
      details.append(summary, list);
      box.append(details);
    }
    box.classList.toggle('hidden', !box.childElementCount);
  }
  // Alle fehlenden Angaben auf einmal, jeweils mit Sprung zur betroffenen Stelle.
  function showProblems(problems) {
    const box = $('calculationError'),
      title = document.createElement('p');
    title.className = 'problem-title';
    title.textContent =
      problems.length === 1
        ? 'Vor der Berechnung fehlt noch:'
        : `Vor der Berechnung fehlen noch ${problems.length} Angaben:`;
    box.replaceChildren(title);
    for (const problem of problems) {
      const item = document.createElement('div');
      item.className = 'issue';
      item.textContent = problem.message;
      const input = problem.field && document.querySelector(`[data-setting="${problem.field}"]`);
      if (input) {
        showFieldError(input, problem.message);
        makeActionable(item, 'Zum Eingabefeld', () => {
          setInspectorTab('panelCalculation');
          const group = input.closest('details');
          if (group) group.open = true;
          input.focus();
        });
      } else if (problem.nodeId)
        makeActionable(item, 'Im Plan zeigen', () => showInPlan({kind: 'node', id: problem.nodeId}));
      else if (problem.tool === 'calibrate') makeActionable(item, 'Maßstab festlegen', () => $('calibrate').click());
      else if (problem.tool) makeActionable(item, 'Werkzeug wählen', () => setTool(problem.tool));
      box.append(item);
    }
    box.classList.remove('hidden');
    $('calcBadge').className = 'badge warning';
    $('calcBadge').innerHTML = '<i></i><span>EINGABEN PRÜFEN</span>';
    setInspectorTab('panelCalculation');
  }
  function showResult(result, elapsed) {
    dirty = false;
    project.resultStale = false;
    $('issues').replaceChildren();
    // Bestätigte Steigleitungen stehen nur noch in ihrer Liste.
    const {open, state: rating} = RiserReview.assess(project.edges, result),
      riserIssues = open.filter(issue => RISER_ISSUES.includes(issue.type)),
      pipeIssues = open.filter(issue => !riserIssues.includes(issue)),
      addIssue = (severity, message) => {
        const div = document.createElement('div');
        div.className = `issue ${severity || ''}`;
        div.textContent = message;
        $('issues').append(div);
        return div;
      };
    $('issues').classList.toggle('hidden', !open.length);
    for (const issue of pipeIssues) linkToPlan(addIssue(issue.severity, issue.message), issue);
    if (riserIssues.length) {
      // Eine Zeile für alle Steigleitungen; die Gründe stehen in ihrer Liste.
      const flawed = new Set(riserIssues.map(issue => issue.edgeId)).size,
        total = project.edges.filter(edge => riserInResult(edge, result)).length,
        severity = riserIssues.some(issue => issue.severity === 'critical') ? 'critical' : 'check';
      makeActionable(
        addIssue(severity, total > 1 ? `${flawed} von ${total} Steigleitungen prüfen` : 'Steigleitung prüfen'),
        'Zur Liste der Steigleitungen',
        showRiserList
      );
    }
    renderNotices(result);
    $('calcBadge').className = `badge ${rating === 'open' ? 'warning' : 'valid'}`;
    $('calcBadge').title = elapsed > 0 ? `Rechenzeit ${format(elapsed / 1000, 1)} s` : '';
    $('calcBadge').innerHTML =
      `<i></i><span>${{valid: 'GRENZEN EINGEHALTEN', reviewed: 'GEPRÜFT', open: 'PRÜFEN'}[rating]}</span>`;
    $('results').dataset.hasResult = '1';
    $('results').dataset.stale = '';
    const box = $('results');
    box.replaceChildren();
    project.lastResult = result;
    syncCsvButtons();
    renderEdges();
    renderMaterialList(result);
    syncSizingResetButton();
    if (result.mode === 'secondary') {
      renderSecondaryResult(result, box);
      if (!RohrStoffdaten.secondaryInfo(result.secondary.fluid).manufacturer)
        $('secondaryFreezeNote').textContent =
          `Gefrierpunkt des Stoffdatenmodells: ${format(result.secondary.freezeTemperatureC, 1)} °C. Handelsinhibitoren, Rohrdruckgrenzen und konkrete Werkstofffreigaben sind nicht geprüft.`;
      drawNetwork();
      scheduleSave();
      setInspectorTab('panelResults');
      return;
    }
    const nodesById = new Map(project.nodes.map(node => [node.id, node])),
      rowsByEdge = new Map();
    for (const row of result.rows) {
      if (!rowsByEdge.has(row.edgeId)) rowsByEdge.set(row.edgeId, {});
      rowsByEdge.get(row.edgeId)[row.type] = row;
    }
    // Steigleitungen haben ihre eigene Liste und färben die Rohrstrecke nicht.
    const status = resultStatusByEdge({...result, issues: pipeIssues}),
      {edgeNodes, orderedEdges} = resultEdgeOrder(),
      table = document.createElement('div');
    table.className = 'result-table';
    for (const edge of orderedEdges) {
      const rows = rowsByEdge.get(edge.id);
      if (!rows) continue;
      const group = document.createElement('section'),
        sl = rows.suction,
        fl = rows.liquid,
        relation = edgeNodes.get(edge.id),
        source = nodesById.get(relation?.parent || edge.from),
        target = nodesById.get(relation?.child || edge.to),
        from = target,
        to = source,
        slState = status.get(`${edge.id}:suction`) || '',
        flState = status.get(`${edge.id}:liquid`) || '',
        sectionState = slState === 'limit' || flState === 'limit' ? 'limit' : slState || flState;
      group.className = `result-section ${sectionState}`;
      group.dataset.edge = edge.id;
      group.classList.toggle('selected', selection?.kind === 'edge' && selection.id === edge.id);
      const title = document.createElement('button');
      title.type = 'button';
      title.className = 'result-section-title';
      title.innerHTML = `<b>${escapeHtml(from?.name || '—')} ↔ ${escapeHtml(to?.name || '—')}</b>`;
      title.onclick = () => {
        selection = {kind: 'edge', id: edge.id};
        updateSelection();
        drawNetwork();
      };
      const selectFor = (type, row) => {
        const select = document.createElement('select');
        select.className = `result-size-select ${type}`;
        select.setAttribute(
          'aria-label',
          `${type === 'suction' ? 'SL' : 'FL'} Rohrgröße zwischen ${from?.name || ''} und ${to?.name || ''}`
        );
        const automaticSizeId = autoSizeIdFor(edge, type, row);
        appendSizeOptions(select, sizeOptions(), automaticSizeId);
        select.title = automaticSizeId
          ? `Automatisch berechnet: ${sizeOptions().find(size => size.id === automaticSizeId)?.label || automaticSizeId}`
          : 'Automatisch';
        select.value = row.manual ? row.sizeId : 'auto';
        select.onchange = () => setResultSize(edge.id, type, select.value);
        return select;
      };
      const dropState = type =>
          result.issues.some(
            issue =>
              (issue.type === type || (issue.type === 'phase' && type === 'liquid')) && issue.edgeIds?.includes(edge.id)
          )
            ? 'limit'
            : '',
        velocityState = result.issues.some(issue => issue.type === 'velocity' && issue.edgeId === edge.id)
          ? 'limit'
          : '';
      const body = document.createElement('div');
      body.className = 'result-section-row';
      body.append(
        resultLine(
          'SL',
          selectFor('suction', sl),
          ['ΔT', format(sl?.temperatureDropK, 2), 'K', dropState('suction')],
          [format(sl?.velocityMS, 1), 'm/s', velocityState]
        ),
        resultLine(
          'FL',
          selectFor('liquid', fl),
          ['ΔT', format(fl?.temperatureDropK, 2), 'K', dropState('liquid')],
          [format(fl?.velocityMS, 1), 'm/s', '']
        )
      );
      group.addEventListener('click', event => {
        if (event.target.closest('select,button')) return;
        selection = {kind: 'edge', id: edge.id};
        updateSelection();
        drawNetwork();
      });
      const titleRow = document.createElement('div');
      titleRow.className = 'result-title-row';
      titleRow.append(title, resultLength(sl?.lengthM ?? fl?.lengthM));
      group.append(titleRow, body);
      table.append(group);
    }
    const pipeGroup = resultGroup('pipe-results', 'Rohrstrecken'),
      endpoints = resultGroup('endpoint-results', 'Kühlstellen');
    pipeGroup.append(table);
    const endpointHeader = document.createElement('div');
    endpointHeader.className = 'endpoint-table-header';
    endpointHeader.innerHTML =
      '<span>Kühlstelle</span><span title="Verdampfungstemperatur">Verd.</span><span>ΔT SL</span><span title="Verbleibende Unterkühlung">UK</span><span>ΔT FL</span><span title="Leistungsvorgabe">Last</span>';
    endpoints.append(endpointHeader);
    for (const end of result.endpoints) {
      const el = document.createElement('button'),
        state = endpointStates(result, end.id);
      el.type = 'button';
      el.className = `endpoint-result ${state.row}`;
      el.dataset.node = end.id;
      el.classList.toggle('selected', selection?.kind === 'node' && selection.id === end.id);
      el.innerHTML = `<b>${escapeHtml(end.name)}</b><span class="endpoint-value ${state.suction}">${format(end.evaporationC, 2)}<i class="unit"> °C</i></span><span class="endpoint-value ${state.suction}">${format(end.suctionK, 2)}<i class="unit"> K</i></span><span class="endpoint-value ${state.subcooling}">${format(end.remainingSubcoolingK, 2)}<i class="unit"> K</i></span><span class="endpoint-value ${state.liquid}">${format(end.liquidK, 2)}<i class="unit"> K</i></span><span>${format(end.coolingKW, 2)}<i class="unit"> kW</i></span>`;
      el.onclick = () => {
        selection = {kind: 'node', id: end.id};
        updateSelection();
        drawNetwork();
      };
      endpoints.append(el);
    }
    box.append(endpoints, pipeGroup);
    syncRiserList();
    drawNetwork();
    scheduleSave();
    setInspectorTab('panelResults');
    focusNextRiser();
  }
  function calculateOnMainThread(job, callback) {
    (async () => {
      try {
        await RohrStoffdaten.load();
        callback(RohrRunnerEngine.calculate(job.project, job.calibration, job.settings, RohrStoffdaten, RohrKatalog));
      } catch (e) {
        callback(null, e.message || String(e));
      }
    })();
  }
  function calculate(locked = null) {
    if (refuseEditing()) return;
    setTool('select');
    const candidate = clone({nodes: project.nodes, edges: project.edges}),
      repaired = Editor.repairAnchors(candidate);
    if (repaired.length) {
      remember();
      project.edges = candidate.edges;
      invalidate();
      toast(repaired.length + ' Leitungsanschluss/-anschlüsse geometrisch korrigiert.');
    }
    const geometry = Editor.geometryIssues(project)[0];
    if (geometry) {
      selection = {kind: 'edge', id: geometry.edgeId};
      drawNetwork();
      updateSelection();
      $('calculationError').classList.remove('hidden');
      $('calculationError').textContent =
        geometry.message + ' Betroffene Leitung ist markiert. Bitte Anschluss neu zeichnen.';
      setInspectorTab('panelCalculation');
      return;
    }
    project.settings = settingsFromUI();
    const problems = RohrRunnerEngine.precheck(project, project.calibration, project.settings);
    if (problems.length) {
      showProblems(problems);
      return;
    }
    const start = performance.now(),
      id = ++runId;
    clearInterval(calculationStatusTimer);
    const updateRunningStatus = () => {
      $('calcBadge').className = 'badge running';
      $('calcBadge').innerHTML =
        `<i></i><span> BERECHNUNG LÄUFT</span><small>${((performance.now() - start) / 1000).toFixed(1)} s</small>`;
    };
    updateRunningStatus();
    calculationStatusTimer = setInterval(updateRunningStatus, 250);
    setCalculating(true);
    $('issues').classList.add('hidden');
    $('calculationError').classList.add('hidden');
    hideToast();
    const done = (result, error) => {
      if (id !== runId) return;
      clearInterval(calculationStatusTimer);
      calculationStatusTimer = null;
      setCalculating(false);
      if (error) {
        $('calculationError').classList.remove('hidden');
        $('calculationError').innerHTML = `<div class="issue">${escapeHtml(error)}</div>`;
        $('calcBadge').className = 'badge warning';
        $('calcBadge').innerHTML = '<i></i><span>EINGABEN PRÜFEN</span><small>Fehler</small>';
        setInspectorTab('panelCalculation');
        return;
      }
      if (locked?.rows)
        for (const row of result.rows) {
          const edge = project.edges.find(item => item.id === row.edgeId);
          row.manual = edge?.thermal?.[row.type]?.mode === 'manual';
        }
      showResult(result, performance.now() - start);
    };
    const payload = {
      id,
      project: projectForCalculation(locked),
      calibration: project.calibration || Editor.parseDecimal($('scaleInput').value) || 0,
      settings: project.settings
    };
    ensureWorker().then(activeWorker => {
      if (id !== runId) return;
      if (!activeWorker) {
        calculateOnMainThread(payload, (result, error) => done(result, error));
        return;
      }
      const callback = (result, error) => done(result, error);
      pending.set(id, {payload, callback});
      try {
        activeWorker.postMessage(payload);
      } catch (error) {
        pending.delete(id);
        calculateOnMainThread(payload, (result, fallbackError) => done(result, fallbackError));
      }
    });
  }
  function loadScript(path) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(path, appScriptUrl).href;
      script.onload = () => {
        script.remove();
        resolve();
      };
      script.onerror = () => reject(new Error(`${path} konnte nicht geladen werden.`));
      document.head.append(script);
    });
  }
  async function ensureWorker() {
    if (workerUnavailable || typeof Worker === 'undefined') return null;
    if (worker) return worker;
    if (workerStarting) return workerStarting;
    workerStarting = (async () => {
      try {
        if (location.protocol === 'file:') {
          if (!workerSourceLoading)
            workerSourceLoading = loadScript('worker-bundle.js').then(() => {
              if (typeof window.RohrRunnerWorkerBundle !== 'string') throw new Error('Worker-Bundle fehlt.');
            });
          if (!workerUrl) {
            await workerSourceLoading;
            workerUrl = URL.createObjectURL(new Blob([window.RohrRunnerWorkerBundle], {type: 'text/javascript'}));
            window.RohrRunnerWorkerBundle = null;
          }
          worker = new Worker(workerUrl);
        } else worker = new Worker(new URL('worker.js', appScriptUrl));
        worker.onmessage = e => {
          const request = pending.get(e.data.id);
          if (!request) return;
          pending.delete(e.data.id);
          e.data.error ? request.callback(null, e.data.error) : request.callback(e.data.result);
        };
        worker.onerror = () => {
          workerUnavailable = true;
          worker?.terminate();
          worker = null;
          if (workerUrl) {
            URL.revokeObjectURL(workerUrl);
            workerUrl = null;
          }
          const jobs = [...pending.values()];
          pending.clear();
          for (const job of jobs) calculateOnMainThread(job.payload, job.callback);
        };
        return worker;
      } catch {
        workerUnavailable = true;
        if (workerUrl) {
          URL.revokeObjectURL(workerUrl);
          workerUrl = null;
        }
        return null;
      }
    })();
    return workerStarting.finally(() => {
      workerStarting = null;
    });
  }
  function resetSizing() {
    if ($('resetSizing').disabled) return;
    remember();
    for (const edge of project.edges)
      for (const type of ['suction', 'liquid'])
        if (edge.thermal?.[type]?.mode === 'manual')
          edge.thermal[type] = {...edge.thermal[type], mode: 'auto', sizeId: null};
    for (const edge of project.edges) for (const key of RISER_SIZE_KEYS) delete edge[key];
    delete project.lastResult;
    delete project.resultStale;
    dirty = true;
    runId++;
    $('calcBadge').className = 'badge draft';
    $('calcBadge').innerHTML = '<i></i> ENTWURF';
    $('calcBadge').title = '';
    setCalculating(false);
    $('issues').replaceChildren();
    $('issues').classList.add('hidden');
    $('resultNotices').replaceChildren();
    $('resultNotices').classList.add('hidden');
    $('results').dataset.hasResult = '';
    $('results').innerHTML =
      '<div class="result-placeholder"><span>◌</span><p>Berechnung zurückgesetzt. Netz bei Bedarf neu berechnen.</p></div>';
    $('materials').innerHTML =
      '<div class="result-placeholder"><span>◌</span><p>Nach der Berechnung erscheinen hier die summierten Materialgrößen.</p></div>';
    syncCsvButtons();
    renderEdges();
    invalidate();
    setInspectorTab('panelCalculation');
  }
  function escapeHtml(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }
  const appVersion = () =>
    document
      .querySelector('.overview-version')
      ?.textContent.replace(/^\s*Version\s*/i, '')
      .trim() || '';
  const {calculationCsv, materialCsv} = RohrRunnerCsv.create({
    getProject: () => project,
    getDetails: projectDetails,
    catalog: RohrKatalog,
    version: appVersion,
    resultEdgeOrder,
    displaySizeLabel,
    terminalRouteLength,
    materialsElement: () => $('materials')
  });
  // Gemeinsamer Ablauf aller Exporte: erzeugen, ausgeben, einheitlich melden. Der Speicherstatus bleibt
  // davon unberührt, denn ein Export ersetzt nicht das Speichern des Projekts.
  let exportRunning = false;
  async function exportFile(label, suffix, type, build, baseName) {
    if (exportRunning) return false;
    exportRunning = true;
    try {
      const content = await build();
      if (!content) throw new Error('Zuerst das Netz berechnen.');
      const name = safeName(baseName ?? fileBase(project.name, assignment)) + suffix,
        outcome = await download(content, name, type);
      if (outcome) toast(`${label} ${outcome}: ${name}`);
      return Boolean(outcome);
    } catch (error) {
      notifyError(`${label} konnte nicht exportiert werden: ${error?.message || error}`);
      return false;
    } finally {
      exportRunning = false;
    }
  }
  const exportCsv = () =>
    exportFile('Berechnungs-CSV', '-berechnung.csv', 'text/csv;charset=utf-8', () => calculationCsv());
  const exportMaterialCsv = () =>
    exportFile('Material-CSV', '-materialliste.csv', 'text/csv;charset=utf-8', () => materialCsv());
  const exportPlanPdf = () => exportFile('PDF Rohrnetz', '-rohrnetz.pdf', 'application/pdf', () => pdfDocument('plan'));
  const exportReportPdf = () =>
    exportFile('PDF Berechnung', '-berechnung.pdf', 'application/pdf', () => pdfDocument('report'));
  const exportProject = () => exportFile('Projektpaket', '-projektpaket.zip', 'application/zip', projectPackage);
  // Liefert, was mit der Datei geschehen ist, oder '' bei Abbruch im Speicherdialog.
  async function download(content, name, type) {
    const invoke = window.__TAURI__?.core?.invoke;
    if (typeof invoke === 'function') {
      const bytes = content instanceof Uint8Array ? content : new TextEncoder().encode(String(content));
      const extension = name.match(/\.([^.]+)$/)?.[1]?.toLowerCase() || 'bin';
      // Rohdaten statt JSON-Zahlenliste: bei großen Plänen ein Vielfaches weniger Speicher.
      const saved = await invoke('save_export_file', bytes, {
        headers: {'x-default-name': encodeURIComponent(name), 'x-extension': encodeURIComponent(extension)}
      });
      return saved === null ? '' : 'gespeichert';
    }
    const blob = new Blob([content], {type}),
      url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.append(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 60000);
    return 'wird heruntergeladen';
  }
  // Ohne aktuelles Ergebnis bleiben die CSV-Schaltflächen sichtbar, aber gesperrt, und nennen den Grund.
  function syncCsvButtons() {
    const reason = !project.lastResult
      ? 'zuerst das Netz berechnen'
      : project.resultStale
        ? 'Ergebnis veraltet, zuerst neu berechnen'
        : '';
    for (const [id, label] of [
      ['exportCsv', 'Berechnung als CSV exportieren'],
      ['exportMaterialsCsv', 'Materialliste als CSV exportieren']
    ]) {
      $(id).disabled = Boolean(reason);
      $(id).title = reason ? `${label} · ${reason}` : label;
    }
  }
  const safeName = name => (name || 'RohrRunner').replace(/[\\/:*?"<>|]+/g, '-');
  const toBase64 = bytes => {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  };
  const MAX_PDF_BYTES = 25 * 1024 * 1024,
    MAX_PROJECT_BYTES = 50 * 1024 * 1024,
    MAX_PACKAGE_BYTES = 100 * 1024 * 1024;
  function validateProjectImport(data) {
    if (
      !data ||
      typeof data !== 'object' ||
      data.version !== 1 ||
      !Array.isArray(data.nodes) ||
      !Array.isArray(data.edges)
    )
      throw Error('Dateiformat nicht erkannt.');
    if (data.nodes.length > 3000 || data.edges.length > 5000)
      throw Error('Projekt enthält zu viele Knoten oder Rohrstrecken.');
    const validPoint = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);
    const nodeIds = new Set(),
      edgeIds = new Set();
    for (const node of data.nodes) {
      if (
        !validPoint(node) ||
        typeof node.id !== 'string' ||
        !node.id ||
        nodeIds.has(node.id) ||
        !['start', 'junction', 'endpoint'].includes(node.type)
      )
        throw Error('Projekt enthält ungültige Knoten.');
      if (node.type === 'endpoint' && (!Number.isFinite(Number(node.coolingKW)) || Number(node.coolingKW) < 0))
        throw Error('Projekt enthält eine ungültige Kühlstellenleistung.');
      nodeIds.add(node.id);
    }
    for (const edge of data.edges) {
      if (
        !edge ||
        typeof edge.id !== 'string' ||
        !edge.id ||
        edgeIds.has(edge.id) ||
        !nodeIds.has(edge.from) ||
        !nodeIds.has(edge.to) ||
        edge.from === edge.to ||
        !Array.isArray(edge.points) ||
        edge.points.length < 2 ||
        edge.points.some(point => !validPoint(point))
      )
        throw Error('Projekt enthält ungültige Rohrstrecken.');
      edgeIds.add(edge.id);
    }
    if (
      data.calibration !== undefined &&
      data.calibration !== null &&
      (!Number.isFinite(Number(data.calibration)) || Number(data.calibration) < 0)
    )
      throw Error('Projekt enthält einen ungültigen Maßstab.');
    if (
      data.settings !== undefined &&
      (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings))
    )
      throw Error('Projekt enthält ungültige Einstellungen.');
    if (
      data.pdfBase64 != null &&
      (typeof data.pdfBase64 !== 'string' ||
        data.pdfBase64.length > Math.ceil(MAX_PDF_BYTES / 3) * 4 ||
        !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data.pdfBase64))
    )
      throw Error('Eingebettetes PDF ist zu groß oder ungültig.');
  }
  const fromBase64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
  async function projectPdfBytes() {
    if (!pdfBytes) return null;
    if (pdfBytes.byteLength) return pdfBytes;
    if (!pdf?.getData) throw new Error('Die geladene PDF ist nicht mehr verfügbar.');
    pdfBytes = (await pdf.getData()).slice().buffer;
    return pdfBytes;
  }
  async function projectFile() {
    project.name = $('projectName').value.trim() || 'Neues Rohrnetz';
    project.settings = settingsFromUI();
    const bytes = await projectPdfBytes(),
      // Die Zuordnung zu einem Projekt gilt nur im eigenen Bestand.
      {projectId, ...saved} = project;
    saved.bearbeiter = knownPerson(assignment?.project.bearbeiter || project.bearbeiter);
    if (assignment) saved.assignment = Model.exportAssignment(assignment);
    return JSON.stringify(
      {version: 1, ...saved, pdfName, pdfBase64: bytes ? toBase64(new Uint8Array(bytes)) : null},
      null,
      2
    );
  }
  function storedProjectFile(record, assigned = null) {
    const {pdfBytes, pdfKey: key, revision, updatedAt, projectId, changedBy, ...saved} = record;
    if (assigned) {
      saved.bearbeiter = knownPerson(assigned.project.bearbeiter || record.bearbeiter);
      saved.assignment = Model.exportAssignment(assigned);
    }
    return JSON.stringify(
      {
        version: 1,
        ...saved,
        pdfName: record.pdfName || '',
        pdfBase64: pdfBytes ? toBase64(new Uint8Array(pdfBytes)) : null
      },
      null,
      2
    );
  }
  async function projectPackage() {
    project.name = $('projectName').value.trim() || 'Neues Rohrnetz';
    const base = safeName(fileBase(project.name, assignment)),
      files = [{name: `${base}.rohrrunner`, data: await projectFile()}],
      calculation = calculationCsv(),
      materials = materialCsv();
    if (calculation) files.push({name: `${base}-berechnung.csv`, data: calculation});
    if (materials) files.push({name: `${base}-materialliste.csv`, data: materials});
    files.push({name: `${base}-rohrnetz.pdf`, data: await pdfDocument('plan')});
    files.push({name: `${base}-berechnung.pdf`, data: await pdfDocument('report')});
    return RohrRunnerZip.create(files);
  }
  async function startWithoutDetails() {
    try {
      await leaveProject();
      resetProject();
    } catch (error) {
      notifyError('Aktuelles Projekt konnte nicht gespeichert werden. ' + (error?.message || ''));
    }
  }
  // Verwirft die Ansicht und beginnt ein leeres Rohrnetz ohne Kunde; Speichern ist Sache des Aufrufers.
  function resetProject() {
    hideOverview();
    stopSaveTimers();
    pdfRenderTask?.cancel();
    pdfRenderVersion++;
    cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
    const oldPdf = pdf;
    pdf = null;
    Promise.resolve(oldPdf?.destroy?.()).catch(() => {});
    pdfPage = null;
    pdfBytes = null;
    pdfKey = null;
    pdfName = '';
    renderViewport = null;
    zoom = zoomTarget = 1;
    pan = panTarget = {x: 0, y: 0};
    baseScale = 1;
    project = fresh();
    assignment = null;
    syncAssignment();
    clearConflict();
    projectHasBeenSaved = false;
    syncAccess();
    selection = null;
    resetPipe();
    history = [];
    future = [];
    calibrationPoints = [];
    calibrationPending = false;
    stopPreviousCalculation();
    dirty = true;
    applySettingsToUI(project.settings);
    setProjectName(project.name);
    releasePdfStates();
    $('pageLabel').textContent = 'Netzwerk 01';
    $('calcBadge').className = 'badge draft';
    $('calcBadge').innerHTML = '<i></i> ENTWURF';
    $('calcBadge').title = '';
    setCalculating(false);
    $('issues').replaceChildren();
    $('issues').classList.add('hidden');
    $('resultNotices').replaceChildren();
    $('resultNotices').classList.add('hidden');
    $('results').dataset.hasResult = '';
    $('results').innerHTML =
      '<div class="result-placeholder"><span>◌</span><p>Berechnung starten, um Rohrgrößen und Druckverluste zu ermitteln.</p></div>';
    syncCsvButtons();
    $('materials').innerHTML =
      '<div class="result-placeholder"><span>◌</span><p>Nach der Berechnung erscheinen hier die summierten Materialgrößen.</p></div>';
    $('pdfCanvas').width = 1;
    $('pdfCanvas').height = 1;
    updateScale();
    setTool('start');
    renderAll();
    fitSurface();
    updateHistoryButtons();
    project.settings = settingsFromUI();
    setSaveState('idle');
    toast('Neues leeres Rohrnetz gestartet.');
    $('calculationError').replaceChildren();
    $('calculationError').classList.add('hidden');
    setInspectorTab('panelTerminals');
    focusStage();
    return true;
  }
  $('importProject').onclick = () => $('projectFile').click();
  $('projectFile').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = '';
    await openProjectFile(file);
  };
  // Liest eine .rohrrunner-Datei; aus einem exportierten Projektpaket wird die enthaltene Projektdatei genommen.
  async function readProjectFile(file) {
    const packed = RohrRunnerZip.isArchive(new Uint8Array(await file.slice(0, 4).arrayBuffer()));
    if (file.size > (packed ? MAX_PACKAGE_BYTES : MAX_PROJECT_BYTES))
      throw Error(
        packed ? 'Projektpaket ist zu groß (maximal 100 MiB).' : 'Projektdatei ist zu groß (maximal 50 MiB).'
      );
    const text = packed
      ? new TextDecoder().decode(
          await RohrRunnerZip.extract(new Uint8Array(await file.arrayBuffer()), '.rohrrunner', MAX_PROJECT_BYTES)
        )
      : await file.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw Error('Die Datei ist keine RohrRunner-Projektdatei.');
    }
    validateProjectImport(data);
    return data;
  }
  // Übernimmt Kunde und Projekt aus einer Projektdatei; vorhandene Einträge werden wiederverwendet.
  async function adoptAssignment(origins) {
    if (!origins) return;
    const {customers, projects} = await store.inventory(),
      customer =
        Model.findEntry(customers, origins.customer.name) || Model.findEntry(customers, origins.customer.number),
      own = projects.filter(entry => entry.customerId === customer?.id),
      entry = Model.findEntry(own, origins.project.number) || Model.findEntry(own, origins.project.name);
    assignment = await saveAssignment(
      customer || origins.customer,
      entry || {...origins.project, bearbeiter: Model.cleanPerson(project.bearbeiter)}
    );
    project.projectId = assignment.project.id;
    syncAssignment();
    scheduleSave();
  }
  // Liefert true, wenn das Projekt geöffnet wurde.
  async function openProjectFile(file) {
    let data;
    try {
      data = await readProjectFile(file);
    } catch (err) {
      notifyError('Projekt konnte nicht geöffnet werden: ' + (err.message || 'Datei konnte nicht gelesen werden.'));
      return false;
    }
    try {
      await leaveProject();
    } catch (err) {
      notifyError('Aktuelles Projekt konnte nicht gespeichert werden; Import abgebrochen. ' + (err?.message || ''));
      return false;
    }
    try {
      const {
          pdfBase64,
          pdfName: label,
          version,
          revision,
          snapshotOf,
          automaticSnapshotAt,
          projectId,
          changedBy,
          bearbeiter,
          assignment: origins,
          ...next
        } = structuredClone(data),
        origin = data.sourceId || data.id,
        existing =
          origin && (await store.list()).find(item => !item.snapshotOf && [item.id, item.sourceId].includes(origin));
      let replace = false;
      if (existing) {
        const choice = await chooseInApp(
          'Projekt bereits vorhanden',
          `„${existing.name || 'Projekt'}“ stammt aus derselben Projektdatei. Soll der Import es ersetzen oder als Kopie danebenstehen?`,
          'Ersetzen',
          'Als Kopie'
        );
        if (!choice) return false;
        replace = choice === 'accept';
      }
      const holder = replace && store.shared ? await store.lock(existing.id) : null;
      if (holder) throw new RohrRunnerFolderStore.LockedError(holder);
      next.id = replace ? existing.id : 'rr-' + crypto.randomUUID();
      holders.delete(next.id);
      next.sourceId = origin || next.id;
      if (replace) next.projectId = existing.projectId || null;
      const person = Model.cleanPerson(bearbeiter) || (replace && existing.bearbeiter);
      if (person) next.bearbeiter = person;
      await switchProject(next, {
        assigned: next.projectId ? await store.assignment(next.projectId) : null,
        saved: replace,
        bytes: data.pdfBase64 ? fromBase64(data.pdfBase64).buffer : null,
        pdfLabel: data.pdfName || '',
        name: data.name || 'Importiertes Netz'
      });
      if (replace) revisions.set(next.id, existing.revision);
      if (!project.projectId) await adoptAssignment(Model.readAssignment(origins));
      hideOverview();
      toast(
        project.nodes.some(node => node.type === 'endpoint')
          ? 'Projekt importiert. Für aktuelle Werte neu berechnen.'
          : 'Projekt importiert.',
        null,
        project.nodes.some(node => node.type === 'endpoint')
          ? {label: 'Netz berechnen', run: () => runCalculation()}
          : null
      );
      return true;
    } catch (err) {
      notifyError('Import fehlgeschlagen; das bisherige Projekt bleibt geöffnet. ' + (err?.message || ''));
      return false;
    }
  }
  const isPdfFile = file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name),
    isProjectFile = file => /\.(rohrrunner|rohrtanplan|zip)$/i.test(file.name);
  // Öffnet eine abgelegte Datei als Grundriss oder Projekt; true bei Erfolg.
  async function openDroppedFile(files) {
    const file = [...files].find(item => isPdfFile(item) || isProjectFile(item));
    if (!file) {
      toast('Bitte eine PDF-Datei, eine .rohrrunner-Datei oder ein Projektpaket ablegen.');
      return false;
    }
    if (!isPdfFile(file)) return openProjectFile(file);
    try {
      await openPdfFile(file);
      return true;
    } catch (error) {
      notifyError('PDF konnte nicht geöffnet werden: ' + error.message);
      return false;
    }
  }
  $('projectsButton').onclick = () => showOverview();
  $('overviewClose').onclick = () => {
    hideOverview();
    $('projectsButton').focus();
  };
  overview.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || $('overviewClose').hidden) return;
    event.preventDefault();
    event.stopPropagation();
    if (overview.classList.contains('details-open')) overview.classList.remove('details-open');
    else $('overviewClose').click();
  });
  // Führt eine Aktion der Übersicht aus; true, wenn sie abgeschlossen ist.
  async function manageProject(action, {id, name: recordName, snapshotOf}, newName = '') {
    if (action === 'open') {
      await activateProject(id);
      return true;
    }
    try {
      if (id === project.id && readOnly() && ['rename', 'delete'].includes(action))
        throw new Error($('lockText').textContent);
      // Beim geöffneten Projekt gehören noch nicht gespeicherte Änderungen dazu.
      if (id === project.id && ['snapshot', 'export'].includes(action)) await persistProject();
      if (action === 'snapshot') {
        await store.snapshot(id);
        toast('Stand gesichert. Er steht in der Übersicht unter „Sicherungsstände“.');
      } else if (action === 'export') {
        const record = await store.get(id);
        if (!record) throw new Error('Projekt wurde nicht gefunden.');
        const assigned = record.projectId ? await store.assignment(record.projectId) : null;
        await exportFile(
          'Projektdatei',
          '.rohrrunner',
          'application/json',
          () => storedProjectFile(record, assigned),
          fileBase(record.name, assigned)
        );
        return true;
      } else if (action === 'rename') {
        if (!newName) {
          toast('Der Name darf nicht leer sein.');
          return false;
        }
        const revision = await store.rename(id, newName, currentPerson());
        if (id === project.id) {
          setProjectName(newName);
          revisions.set(id, revision);
        }
        channel?.postMessage({type: 'saved', id, windowId});
        return true;
      } else if (action === 'delete') {
        const what = snapshotOf ? 'Sicherungsstand' : 'Projekt',
          accepted = await confirmInApp(
            `${what} löschen`,
            store.shared
              ? `${what} „${recordName}“ für alle Bearbeiter löschen? ${snapshotOf ? 'Er' : 'Es'} wird in den Papierkorb des Projektordners verschoben${snapshotOf ? '' : ', samt allen Sicherungsständen'}.`
              : snapshotOf
                ? `„${recordName}“ dauerhaft aus diesem Browser löschen? Dies kann nicht rückgängig gemacht werden.`
                : `Projekt „${recordName}“ samt automatischen Sicherungsständen dauerhaft aus diesem Browser löschen? Selbst gesicherte Stände bleiben erhalten. Dies kann nicht rückgängig gemacht werden.`,
            store.shared ? 'In den Papierkorb' : 'Dauerhaft löschen'
          );
        if (!accepted) return false;
        const isOpen = id === project.id;
        if (isOpen) {
          resetProject();
          showOverview({canReturn: false});
        }
        await saveQueue.catch(() => {});
        await store.remove(id);
        if (isOpen && store.shared) await buffer.remove(folder.path, id);
      }
      await projectOverview.refresh();
      return true;
    } catch (error) {
      notifyError(error.message || 'Projekt konnte nicht verwaltet werden.');
      return false;
    }
  }
  const projectForm = RohrRunnerProjectForm.create({
    load: loadStock,
    me: currentPerson,
    known: () => (store.shared ? folderPeople : personProfile.known),
    readPlan,
    submit: submitProject,
    startEmpty: startWithoutDetails,
    async submitCustomer(customer) {
      await store.saveCustomer(customer, {revision: customer.revision});
      stockChanged();
      await reloadAssignment();
      await projectOverview.refresh();
    },
    async removeCustomer(customer) {
      if (!(await confirmInApp('Kunde löschen', `Kunden „${customer.name}“ löschen?`, 'Löschen'))) return false;
      await store.removeCustomer(customer.id);
      stockChanged();
      await projectOverview.refresh();
    }
  });
  const stockChanged = () => channel?.postMessage({type: 'stock', windowId});
  // Grundriss eines vorhandenen Rohrnetzes; sein Schriftfeld liefert die Vorschläge beim Zuordnen.
  async function planOf(record) {
    const own = record.id === project.id,
      bytes = own ? await projectPdfBytes() : (await store.get(record.id))?.pdfBytes;
    return bytes && {file: new File([bytes], (own ? pdfName : record.pdfName) || 'Grundriss.pdf')};
  }
  // Öffnet die Dialoge der Projektverwaltung aus Übersicht und Editor.
  async function manageStock(kind, payload = {}) {
    try {
      if (kind === 'assign' && payload.record.id === project.id && refuseEditing()) return;
      if (kind === 'customer') await projectForm.openCustomer(payload);
      else if (kind === 'remove') {
        const {name, id} = payload.project;
        if (!(await confirmInApp('Projekt löschen', `Leeres Projekt „${name}“ löschen?`, 'Löschen'))) return;
        await store.removeProject(id);
        stockChanged();
        await projectOverview.refresh();
      } else
        await projectForm.open({
          mode: kind,
          ...payload,
          ...(kind === 'assign' && !payload.record.projectId && (await planOf(payload.record)))
        });
    } catch (error) {
      notifyError(error.message || 'Projekt konnte nicht verwaltet werden.');
    }
  }
  // Legt Kunde und Projekt an oder aktualisiert sie; vorhandene Einträge bleiben, wie sie sind.
  async function saveAssignment(customer, entry, update = false) {
    const owner = customer.id ? customer : await store.saveCustomer(customer);
    const saved =
      entry.id && !update
        ? entry
        : await store.saveProject({...entry, customerId: owner.id}, {revision: entry.revision});
    stockChanged();
    return {customer: owner, project: saved};
  }
  async function submitProject({mode, customer, project: entry, plantName, plan, planFrom, record}) {
    if (mode === 'edit') {
      const next = await saveAssignment(customer, entry, true);
      if (project.projectId === entry.id) {
        assignment = next;
        syncAssignment();
      }
      if (overviewOpen()) await projectOverview.refresh(`p:${entry.id}`);
      toast('Angaben gespeichert.');
      return;
    }
    if (mode === 'assign') {
      const next = await saveAssignment(customer, entry),
        isOpen = record.id === project.id;
      if (isOpen) {
        project.projectId = next.project.id;
        project.bearbeiter = next.project.bearbeiter || project.bearbeiter;
        assignment = next;
        setProjectName(plantName);
        syncAssignment();
        await leaveProject();
      }
      const revision = await store.assign(record.id, next.project.id, {name: plantName, changedBy: currentPerson()});
      if (isOpen) revisions.set(record.id, revision);
      channel?.postMessage({type: 'saved', id: record.id, windowId});
      if (overviewOpen()) await projectOverview.refresh(`p:${next.project.id}`);
      toast(`Zugeordnet: ${next.customer.name}, ${Model.projectTitle(next.project)}.`);
      return;
    }
    await leaveProject();
    const next = await saveAssignment(customer, entry),
      source = planFrom ? await store.get(planFrom) : null;
    await switchProject(
      {
        ...fresh(),
        projectId: next.project.id,
        bearbeiter: next.project.bearbeiter || currentPerson(),
        calibration: source?.calibration || 0
      },
      {
        assigned: next,
        bytes: plan?.bytes || (source?.pdfBytes ? new Uint8Array(source.pdfBytes).buffer : null),
        pdfLabel: plan?.name || source?.pdfName || '',
        storedPdfKey: source?.pdfKey || null,
        name: plantName
      }
    );
    hideOverview();
    setTool('start');
    setInspectorTab('panelTerminals');
    await persistProject();
    toast(`${mode === 'plant' ? 'Anlage' : 'Projekt'} „${mode === 'plant' ? plantName : next.project.name}“ angelegt.`);
    return focusStage;
  }
  $('projectCrumb').onclick = () =>
    assignment
      ? manageStock('edit', {project: assignment.project})
      : manageStock('assign', {record: {...project, name: $('projectName').value.trim()}});
  function syncPersonButton() {
    const person = currentPerson();
    // Beide Kopfzeilen zeigen aus Platzgründen nur das Kürzel; den Namen nennt der Hinweis beim Überfahren.
    for (const button of document.querySelectorAll('[data-person-button]')) {
      button.classList.toggle('named', Boolean(person));
      button.querySelector('[data-person-short]').textContent = person?.kuerzel || '–';
      button.querySelector('[data-person-label]').textContent = person?.name || 'Name eintragen';
      button.title = person
        ? `Bearbeiter ${person.name} · Name ändern oder Bearbeiter wechseln`
        : 'Eigenen Namen eintragen';
      button.setAttribute('aria-label', button.title);
    }
    refreshOverview();
  }
  let kuerzelTyped = false;
  function suggestPersonKuerzel() {
    if (kuerzelTyped) return;
    const name = $('personName').value,
      known = Model.personNamed(personProfile, name),
      current = currentPerson();
    $('personKuerzel').value =
      known?.kuerzel ||
      Model.suggestKuerzel(
        name,
        personProfile.known.filter(person => person !== current).map(person => person.kuerzel)
      );
  }
  function showPersonDialog() {
    const person = currentPerson();
    kuerzelTyped = false;
    $('personName').value = person?.name || '';
    $('personKuerzel').value = person?.kuerzel || '';
    $('personError').textContent = '';
    $('personHint').textContent = person
      ? '„Name ändern“ berichtigt den eigenen Eintrag. „Bearbeiter wechseln“ trägt eine andere Person ein.'
      : 'Der Name steht in der Kopfzeile und wird bei jedem neuen Projekt als Bearbeiter eingetragen.';
    $('personSave').textContent = person ? 'Name ändern' : 'Speichern';
    $('personCancel').textContent = person ? 'Abbrechen' : 'Später';
    $('personSwitch').hidden = !person;
    $('personDialog').showModal();
    $('personName').focus();
    $('personName').select();
  }
  async function applyPerson(rename) {
    const before = currentPerson();
    $('personError').textContent = '';
    let next;
    try {
      if (before && !rename && Model.personNamed(personProfile, $('personName').value) === before)
        throw new Error('Bitte den Namen der anderen Person eingeben.');
      next = Model.withPerson(
        personProfile,
        // Ein nur vorgeschlagenes Kürzel darf dem Modell bei Belegung ausweichen.
        {name: $('personName').value, kuerzel: kuerzelTyped ? $('personKuerzel').value : ''},
        {rename: rename && Boolean(before)}
      );
      if (store.shared) {
        const wanted = Model.currentPerson(next),
          entry =
            rename && before
              ? await store.updatePerson(wanted.id, {name: wanted.name, kuerzel: wanted.kuerzel})
              : await store.ensurePerson(wanted);
        next = Model.adoptPerson(next, entry);
        folderPeople = await store.people();
      }
    } catch (error) {
      $('personError').textContent = error.message;
      $('personName').focus();
      return;
    }
    personProfile = next;
    const person = currentPerson();
    // Ein leeres neues Projekt und eines, das vor der ersten Namenseingabe entstand, erhalten den Namen nachträglich.
    if (nothingToSave()) project.bearbeiter = person;
    else if ((!before && project.bearbeiter === null) || project.bearbeiter?.id === person.id) {
      project.bearbeiter = person;
      scheduleSave();
    }
    $('personDialog').close();
    syncPersonButton();
    try {
      storePersonProfile();
      toast(`Bearbeiter: ${person.name} (${person.kuerzel})`);
    } catch {
      notifyError('Der Name konnte nicht gespeichert werden und gilt nur bis zum Schließen.');
    }
  }
  const storePersonProfile = () => localStorage.setItem(PERSON_STORAGE, JSON.stringify(personProfile));
  for (const button of document.querySelectorAll('[data-person-button]')) button.onclick = showPersonDialog;
  $('personName').oninput = suggestPersonKuerzel;
  $('personKuerzel').oninput = () => {
    kuerzelTyped = Boolean($('personKuerzel').value.trim());
  };
  $('personForm').onsubmit = event => {
    event.preventDefault();
    applyPerson(true);
  };
  $('personSwitch').onclick = () => applyPerson(false);
  // Ein anderes Fenster derselben Installation hat den Namen geändert.
  window.addEventListener('storage', event => {
    if (event.key !== PERSON_STORAGE) return;
    personProfile = readPersonProfile();
    if (nothingToSave()) project.bearbeiter = currentPerson();
    syncPersonButton();
  });
  // Gemeinsamer Projektordner, nur in der Desktop-App.
  const FOLDER_STORAGE = 'rohrrunner.ordner.v1';
  let folder = {path: '', state: 'local'};
  function readFolder() {
    try {
      return JSON.parse(localStorage.getItem(FOLDER_STORAGE));
    } catch {
      return null;
    }
  }
  function setFolder(path, state) {
    folder = {path, state};
    const button = $('overviewFolder'),
      [, label, detail] = [...button.children];
    button.hidden = !folderFiles;
    button.classList.toggle('connected', state === 'connected');
    button.classList.toggle('lost', state === 'lost');
    // Das Zeichen hält die Schreibrichtung, während die Anzeige den Anfang langer Pfade kürzt.
    label.textContent = path ? `\u200e${path}` : 'Nur dieser Rechner';
    detail.textContent = {connected: 'verbunden', lost: 'nicht erreichbar', opening: 'verbindet …'}[state] || '';
    button.title = path ? `Projektordner ${path}` : 'Gemeinsamen Projektordner einrichten';
  }
  const folderStore = () => RohrRunnerFolderStore.create(folderFiles, {summarize, person: currentPerson, session});
  // Auf diesem Rechner gesicherte Rohrnetze, die noch nicht im Projektordner stehen; ohne das geöffnete.
  let keptEntries = [];
  async function refreshKept() {
    const entries = store.shared ? await buffer.list(folder.path).catch(() => []) : [];
    keptEntries = entries
      .filter(entry => entry.id !== project.id)
      .map(({id, record, savedAt}) => ({id, name: record.name, savedAt}));
  }
  // Holt nach, was während einer Unterbrechung nur lokal gesichert wurde. Was eine Entscheidung braucht, bleibt liegen
  // und erscheint in der Übersicht.
  async function transferKept() {
    await refreshKept();
    let copied = 0;
    for (const {id} of [...keptEntries]) {
      if (id === project.id) continue;
      try {
        if (!(await buffer.transfer(store, folder.path, id))) copied++;
      } catch (error) {
        console.warn('Übertragung in den Projektordner ist fehlgeschlagen.', error);
      }
    }
    await refreshKept();
    if (copied)
      toast(
        `${copied} ${copied === 1 ? 'lokal gesichertes Rohrnetz' : 'lokal gesicherte Rohrnetze'} in den Projektordner übertragen.`
      );
    if (copied || keptEntries.length) refreshOverview();
  }
  function folderLost(error) {
    if (!store.shared || folder.state === 'lost') return;
    console.warn('Projektordner ist nicht erreichbar.', error);
    setFolder(folder.path, 'lost');
  }
  function folderFound() {
    if (!store.shared || folder.state === 'connected') return;
    setFolder(folder.path, 'connected');
    transferKept();
  }
  async function openFolder(next, path, options) {
    await next.connect(path, options);
    if (currentPerson()) {
      personProfile = Model.adoptPerson(personProfile, await next.ensurePerson(currentPerson()));
      storePersonProfile();
    }
    folderPeople = await next.people();
  }
  // Nach einem Wechsel des Bestands gehört das geöffnete Rohrnetz nicht mehr dazu.
  function useStore(next) {
    store = next;
    revisions.clear();
    resetProject();
    hideToast();
    showOverview({canReturn: false});
    syncPersonButton();
  }
  async function connectFolder(path, {create, copy, copied}) {
    await leaveProject();
    await releaseLock();
    const next = folderStore(),
      before = folder;
    let result = null;
    try {
      await openFolder(next, path, {create});
      if (copy) result = await next.importFrom(localStore, copied);
    } catch (error) {
      // Der bisherige Ordner bleibt in Gebrauch.
      if (before.state === 'connected') await folderFiles.open(before.path, false).catch(() => {});
      else await folderFiles.close().catch(() => {});
      throw error;
    }
    localStorage.setItem(FOLDER_STORAGE, JSON.stringify({path}));
    setFolder(path, 'connected');
    useStore(next);
    await transferKept();
    if (result?.copied)
      toast(`${result.copied} ${result.copied === 1 ? 'Rohrnetz' : 'Rohrnetze'} in den Projektordner kopiert.`);
  }
  async function leaveFolder() {
    await leaveProject();
    await releaseLock();
    await refreshKept();
    const waiting = keptEntries.length;
    await folderFiles.close();
    localStorage.setItem(FOLDER_STORAGE, JSON.stringify({path: ''}));
    folderPeople = [];
    setFolder('', 'local');
    useStore(localStore);
    if (waiting)
      toast(
        `${waiting} ${waiting === 1 ? 'Rohrnetz ist' : 'Rohrnetze sind'} noch nicht im Projektordner. Die Übertragung folgt, sobald er wieder verbunden ist.`
      );
  }
  // Solange der Ordner fehlt, wird nichts heimlich im lokalen Bestand gespeichert.
  async function reconnectFolder(path = folder.path, quiet = false) {
    if (!store.shared) store = folderStore();
    const target = store;
    if (!quiet) setFolder(path, 'opening');
    try {
      await openFolder(target, path, {create: false});
      if (store !== target) return;
      folderFound();
      if (scheduleSave.timer) flushSave();
    } catch (error) {
      if (store !== target) return;
      if (!quiet) folderLost(error);
    }
    syncPersonButton();
  }
  // Lebenszeichen für die Sperre des geöffneten Rohrnetzes.
  async function keepLock() {
    const {id} = project,
      target = store;
    if (!target.shared || folder.state !== 'connected' || !projectHasBeenSaved || readOnly() || conflictId === id)
      return;
    try {
      const holder = await target.lock(id);
      if (project.id !== id || store !== target) {
        if (!holder) await target.unlock(id);
      } else if (!holder) lockedId = id;
      else if (scheduleSave.timer || (await buffer.get(folder.path, id))) showConflict({holder});
      else becomeReader(holder);
    } catch (error) {
      if (store === target) folderLost(error);
    }
  }
  // Sieht nach, ob eine nur gelesene oder von jemand anderem übernommene Anlage wieder frei ist.
  async function followHolder() {
    const {id} = project,
      target = store,
      waiting = conflictId === id && conflict.holder;
    if (!readOnly() && !waiting) return;
    const status = await target.status(id);
    if (project.id !== id || store !== target) return;
    if (waiting) {
      if (status?.holder && !status.holder.own && !status.holder.stale) return;
      clearConflict();
      await flushSave();
      return;
    }
    const access = holders.get(id);
    if (!access) return;
    holders.set(id, {...access, holder: status?.holder || null, seen: status?.revision, removed: !status});
    drawLockNotice();
  }
  let watching = false;
  async function watchFolder() {
    if (!store.shared || watching || folder.state === 'opening') return;
    watching = true;
    try {
      const lost = folder.state === 'lost';
      if (lost) await reconnectFolder(folder.path, true);
      if (folder.state !== 'connected') return;
      await followHolder();
      // Andere Arbeitsplätze ändern den Bestand, ohne sich zu melden.
      const idle = !document.hidden && !document.querySelector('dialog[open]') && !projectOverview.busy();
      if (overviewOpen() && idle) await projectOverview.refresh(null, !lost);
    } catch (error) {
      folderLost(error);
    } finally {
      watching = false;
    }
  }
  const folderSetup = RohrRunnerFolderSetup.create({
    inspect: path => folderFiles.inspect(path),
    pick: () => desktopInvoke('folder_pick'),
    current: () => folder.path,
    localCount: async () => (await localStore.list()).filter(record => !record.snapshotOf).length,
    me: currentPerson,
    use: connectFolder,
    leave: leaveFolder,
    people: () => store.people(),
    async showPerson(id, aktiv) {
      await store.updatePerson(id, {aktiv});
      refreshOverview();
    }
  });
  $('overviewFolder').onclick = () => folderSetup.open();
  setInterval(watchFolder, 15000);
  setInterval(keepLock, 30000);
  // Die Desktop-App wartet mit dem Schließen, bis die letzten Änderungen gespeichert sind.
  window.addEventListener('rohrrunner-close', async () => {
    commitField();
    if (scheduleSave.timer) await flushSave();
    await saveQueue.catch(() => {});
    if (scheduleSave.timer || conflictId === project.id) {
      await desktopInvoke('cancel_close');
      const kept = store.shared && (await buffer.get(folder.path, project.id).catch(() => null)),
        close = await confirmInApp(
          kept ? 'Noch nicht im Projektordner' : 'Änderungen nicht gespeichert',
          kept
            ? `Ihre letzten Änderungen an „${project.name}“ sind auf diesem Rechner gesichert, aber noch nicht im Projektordner. Andere sehen sie erst, wenn RohrRunner hier wieder mit dem Ordner verbunden ist.`
            : 'Die letzten Änderungen konnten nicht gespeichert werden. Beim Schließen gehen sie verloren. Über „Exportieren“ lassen sie sich vorher als Datei sichern.',
          kept ? 'Schließen' : 'Trotzdem schließen'
        );
      if (!close) return;
    }
    // Die Freigabe darf das Schließen nicht aufhalten; ohne sie läuft die Sperre nach fünf Minuten ab.
    await Promise.race([releaseLock(), new Promise(resolve => setTimeout(resolve, 3000))]);
    await desktopInvoke('finish_close');
  });
  $('resetProject').onclick = () => manageStock('create');
  $('resetSizing').onclick = resetSizing;
  $('exportProject').onclick = exportProject;
  $('exportCsv').onclick = exportCsv;
  $('exportMaterialsCsv').onclick = exportMaterialCsv;
  $('calculate').onclick = () => calculate();
  $('deleteSelection').onclick = onDelete;
  $('duplicateSelection').onclick = duplicateSelection;
  $('undo').onclick = undo;
  $('redo').onclick = redo;
  $('overviewNew').onclick = () => manageStock('create', {customer: projectOverview.customer()});
  // Die versteckten Dateifelder liegen im gesperrten Bereich hinter der Übersicht und brauchen kurz Zugriff.
  function chooseFile(input) {
    input.closest('[inert]').inert = false;
    input.click();
    syncOverviewModal();
  }
  $('overviewPdf').onclick = () => chooseFile($('pdfFile'));
  $('overviewOpen').onclick = () => chooseFile($('projectFile'));
  try {
    if (sessionStorage.getItem('rohrrunner.narrow.ok') === '1') $('narrowNotice').hidden = true;
  } catch {}
  $('dismissNarrowNotice').onclick = () => {
    $('narrowNotice').hidden = true;
    try {
      sessionStorage.setItem('rohrrunner.narrow.ok', '1');
    } catch {}
  };
  function syncOverviewModal() {
    const open = overviewOpen();
    for (const el of [document.querySelector('.topbar'), document.querySelector('main.shell')]) if (el) el.inert = open;
    if (open && !overview.contains(document.activeElement) && !document.querySelector('dialog[open]'))
      $('overviewSearch').focus();
  }
  syncOverviewModal();
  document.addEventListener('close', () => setTimeout(syncOverviewModal), true);
  const carriesFiles = e => [...e.dataTransfer.types].includes('Files');
  for (const name of ['dragenter', 'dragover'])
    overview.addEventListener(name, e => {
      if (!carriesFiles(e)) return;
      e.preventDefault();
      if (name === 'dragover') e.dataTransfer.dropEffect = 'copy';
      overview.classList.add('is-file-over');
    });
  overview.addEventListener('dragleave', e => {
    if (!overview.contains(e.relatedTarget)) overview.classList.remove('is-file-over');
  });
  overview.addEventListener('drop', async e => {
    if (!carriesFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    overview.classList.remove('is-file-over');
    await openDroppedFile(e.dataTransfer.files);
  });
  document.querySelectorAll('.inspector-tab').forEach((button, index, buttons) => {
    button.onclick = () => setInspectorTab(button.dataset.panel);
    button.onkeydown = e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? buttons.length - 1
            : (index + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].focus();
      setInspectorTab(buttons[next].dataset.panel);
    };
  });
  function cancelRiserJob() {
    const dialog = $('riserDialog'),
      request = pending.get(dialog._jobId);
    if (request) {
      pending.delete(dialog._jobId);
      request.callback(null);
    }
    dialog._jobId = null;
  }
  function resetRiserCheck() {
    const dialog = $('riserDialog');
    dialog._runId = (dialog._runId || 0) + 1;
    cancelRiserJob();
    clearInterval(dialog._statusTimer);
    clearTimeout(dialog._checkTimer);
    dialog._checked = null;
    $('riserApply').disabled = $('riserConfirm').disabled = true;
  }
  for (const id of ['riserSize', 'riserSmallSize', 'riserLargeSize'])
    $(id).addEventListener('change', () => {
      resetRiserCheck();
      checkRiserDialog();
    });
  for (const [id, other] of [
    ['riserTabSingle', 'riserTabDouble'],
    ['riserTabDouble', 'riserTabSingle']
  ]) {
    const select = tab => {
      if ($(tab).getAttribute('aria-selected') === 'true') return;
      setRiserTab(tab === 'riserTabDouble');
      resetRiserCheck();
      checkRiserDialog();
    };
    $(id).addEventListener('click', () => select(id));
    $(id).addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const next = e.key === 'Home' ? 'riserTabSingle' : e.key === 'End' ? 'riserTabDouble' : other;
      $(next).focus();
      select(next);
    });
  }
  // Beim Tippen erst nach kurzer Pause rechnen.
  $('riserLength').addEventListener('input', () => {
    resetRiserCheck();
    $('riserLength').setAttribute('aria-invalid', 'false');
    drawRiserFigure('pending', 'Steigleitung wird geprüft …');
    $('riserDialog')._checkTimer = setTimeout(checkRiserDialog, 350);
  });
  $('riserApply').addEventListener('click', () => applyRiserDialog());
  $('riserConfirm').addEventListener('click', () => applyRiserDialog(true));
  $('riserReset').addEventListener('click', resetRiserDialog);
  $('riserRemove').addEventListener('click', removeRiser);
  $('riserDialog').addEventListener('close', resetRiserCheck);

  for (const button of document.querySelectorAll('[data-tool]')) button.onclick = () => setTool(button.dataset.tool);
  document.querySelectorAll('[data-setting]').forEach(el =>
    el.addEventListener('change', () => {
      rememberSetting(el.dataset.setting);
      if (el.dataset.setting === 'fluid') applyFluidDefaults(currentSettings.fluid, el.value);
      if (el.dataset.setting === 'secondaryPipeSeries') {
        const series = RohrKatalog.series.find(item => item.id === el.value);
        if (series?.roughnessMicroM)
          document.querySelector('[data-setting="secondaryRoughnessMicroM"]').value = series.roughnessMicroM;
      }
      if (['mode', 'fluid', 'secondaryFluid', 'secondaryPipeSeries'].includes(el.dataset.setting))
        syncCalculationMode();
      else if (
        ['glycolConcentrationMassPercent', 'supplyTemperatureC', 'returnTemperatureC'].includes(el.dataset.setting)
      )
        updateFreezeTemperature();
      currentSettings = settingsFromUI();
      invalidate();
      renderEdges();
      updateLengthDisplays();
    })
  );
  // Schnelle Folgen am selben Feld, etwa über die Pfeiltasten, ergeben einen einzigen Undo-Schritt.
  function rememberSetting(key) {
    const now = Date.now();
    if (rememberSetting.key !== key || now - rememberSetting.time > 800) remember();
    rememberSetting.key = key;
    rememberSetting.time = now;
  }
  // Eigene Werte bleiben beim Kältemittelwechsel stehen. Nur R744 braucht andere Druck- und
  // Temperaturvorgaben; dann werden sie ersetzt und genannt.
  function applyFluidDefaults(before, after) {
    if ((before === 'R744') === (after === 'R744')) return;
    const values = standardFor(after),
      labels = {condensationC: ['Verflüssigung', '°C'], designPressureBar: ['Auslegungsdruck', 'bar Ü']};
    for (const key of Object.keys(labels)) document.querySelector(`[data-setting="${key}"]`).value = values[key];
    toast(
      `Vorgaben für ${after} übernommen: ${Object.entries(labels)
        .map(([key, [label, unit]]) => `${label} ${format(values[key], 0)} ${unit}`)
        .join(', ')}. Rückgängig mit Strg+Z.`
    );
  }
  document
    .querySelector('[data-setting="glycolConcentrationMassPercent"]')
    .addEventListener('input', updateFreezeTemperature);
  $('freezeTemperatureDisplay').addEventListener('input', updateGlycolConcentrationFromFreeze);
  $('freezeTemperatureDisplay').addEventListener('change', () => {
    rememberSetting('glycolConcentrationMassPercent');
    currentSettings = settingsFromUI();
    invalidate();
  });
  $('projectName').addEventListener('input', scheduleSave);
  $('projectName').addEventListener('change', () => {
    const name = $('projectName').value.trim() || 'Neues Rohrnetz';
    if (name === currentName) return;
    remember();
    setProjectName(name);
    scheduleSave();
  });
  $('scaleInput').addEventListener('change', () => {
    const value = Editor.parseDecimal($('scaleInput').value);
    if (value > 0) {
      if (value === project.calibration) return;
      remember();
      project.calibration = value;
      updateScale();
      invalidate();
    } else {
      updateScale();
      toast('Maßstab muss größer als 0 sein.');
    }
  });
  $('fitView').onclick = () => resetView();
  const applyPlanDim = on => {
    stage.classList.toggle('plan-dimmed', on);
    $('dimPlan').setAttribute('aria-pressed', String(on));
    $('dimPlan').classList.toggle('active', on);
  };
  let planDimmed = false;
  try {
    planDimmed = localStorage.getItem('rohrrunner.planDim.v1') === '1';
  } catch {}
  applyPlanDim(planDimmed);
  $('dimPlan').onclick = () => {
    planDimmed = !planDimmed;
    applyPlanDim(planDimmed);
    try {
      localStorage.setItem('rohrrunner.planDim.v1', planDimmed ? '1' : '0');
    } catch {}
  };
  let gridHidden = false;
  try {
    gridHidden = localStorage.getItem('rohrrunner.gridHidden.v1') === '1';
  } catch {}
  const applyGrid = () => {
    stage.classList.toggle('grid-hidden', gridHidden);
    $('toggleGrid').setAttribute('aria-pressed', String(!gridHidden));
    $('toggleGrid').classList.toggle('active', !gridHidden);
  };
  applyGrid();
  $('toggleGrid').onclick = () => {
    gridHidden = !gridHidden;
    applyGrid();
    try {
      localStorage.setItem('rohrrunner.gridHidden.v1', gridHidden ? '1' : '0');
    } catch {}
  };
  $('zoomIn').onclick = () =>
    setZoom(
      zoomTarget * 1.2,
      stage.getBoundingClientRect().left + stage.clientWidth / 2,
      stage.getBoundingClientRect().top + stage.clientHeight / 2
    );
  $('zoomOut').onclick = () =>
    setZoom(
      zoomTarget / 1.2,
      stage.getBoundingClientRect().left + stage.clientWidth / 2,
      stage.getBoundingClientRect().top + stage.clientHeight / 2
    );
  $('zoomLabel').onclick = () => resetView();
  $('resetSettings').onclick = () => {
    if (refuseEditing()) return;
    remember();
    const mode = document.querySelector('[data-setting="mode"]').value;
    for (const [k, v] of Object.entries({
      ...standardFor(document.querySelector('[data-setting="fluid"]').value),
      mode
    })) {
      const el = document.querySelector(`[data-setting="${k}"]`);
      if (el) el.value = v;
    }
    const series = RohrKatalog.series.find(
      item => item.id === document.querySelector('[data-setting="secondaryPipeSeries"]').value
    );
    if (series?.roughnessMicroM && !ownStandard())
      document.querySelector('[data-setting="secondaryRoughnessMicroM"]').value = series.roughnessMicroM;
    syncCalculationMode();
    currentSettings = settingsFromUI();
    renderEdges();
    updateLengthDisplays();
    invalidate();
  };
  function syncStandardState() {
    const own = Boolean(ownStandard());
    $('standardState').textContent = own ? 'EIGENE WERTE' : 'WERKSVORGABEN';
    $('clearStandard').disabled = !own;
  }
  $('saveStandard').onclick = () => {
    const settings = settingsFromUI(),
      // Nur die Eingaben prüfen; das Netz selbst spielt für den Standard keine Rolle.
      problem = RohrRunnerEngine.precheck({nodes: [], edges: []}, 1, settings).find(item => item.field);
    if (problem) {
      const input = document.querySelector(`[data-setting="${problem.field}"]`),
        group = input?.closest('details:not([open])');
      if (group) group.open = true;
      toast(`Standard nicht gesetzt: ${problem.message}`, input);
      input?.focus();
      return;
    }
    try {
      localStorage.setItem(STANDARD_STORAGE, JSON.stringify(settings));
    } catch {
      notifyError('Standardwerte konnten in diesem Browser nicht gespeichert werden.');
      return;
    }
    syncStandardState();
    toast('Aktuelle Werte als Standard gesetzt. Sie gelten für neue Projekte und „Zurücksetzen“.');
  };
  $('clearStandard').onclick = () => {
    try {
      localStorage.removeItem(STANDARD_STORAGE);
    } catch {}
    syncStandardState();
    toast('Es gelten wieder die Werksvorgaben. Die Werte dieses Projekts sind unverändert.', null, {
      label: 'Auch hier übernehmen',
      run: () => $('resetSettings').click()
    });
  };
  // Der Standard kann in einem anderen Fenster geändert worden sein.
  window.addEventListener('storage', syncStandardState);
  syncStandardState();
  function resetView() {
    cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
    zoom = zoomTarget = 1;
    pan = panTarget = {x: 0, y: 0};
    applyView();
    drawNetwork();
    if (pdf) renderPdfSharp();
  }
  function setZoom(value, clientX, clientY) {
    const next = Math.max(0.25, Math.min(8, value)),
      rect = stage.getBoundingClientRect(),
      cx = rect.width / 2,
      cy = rect.height / 2,
      sx = clientX === undefined ? cx : clientX - rect.left,
      sy = clientY === undefined ? cy : clientY - rect.top,
      wx = (sx - cx - panTarget.x) / zoomTarget,
      wy = (sy - cy - panTarget.y) / zoomTarget;
    zoomTarget = next;
    panTarget = {x: sx - cx - wx * next, y: sy - cy - wy * next};
    if (!zoomFrame) {
      zoomTime = 0;
      zoomFrame = requestAnimationFrame(animateZoom);
    }
  }
  function animateZoom(time) {
    if (!zoomTime) zoomTime = time;
    const delta = Math.min(50, time - zoomTime);
    zoomTime = time;
    const blend = 1 - Math.exp(-delta / 55);
    zoom += (zoomTarget - zoom) * blend;
    pan.x += (panTarget.x - pan.x) * blend;
    pan.y += (panTarget.y - pan.y) * blend;
    if (
      Math.abs(zoomTarget - zoom) < 0.001 &&
      Math.abs(panTarget.x - pan.x) < 0.1 &&
      Math.abs(panTarget.y - pan.y) < 0.1
    ) {
      zoom = zoomTarget;
      pan = {...panTarget};
      zoomFrame = 0;
      applyView();
      drawNetwork();
      if (pdf) renderPdfSharp();
      return;
    }
    applyView();
    updateLabelPositions();
    zoomFrame = requestAnimationFrame(animateZoom);
  }
  function centerOnSelection() {
    const node = selection?.kind === 'node' ? project.nodes.find(item => item.id === selection.id) : null,
      edge = selection?.kind === 'edge' ? project.edges.find(item => item.id === selection.id) : null,
      points = edge?.points || [],
      position =
        node || points.length
          ? node || {
              x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
              y: points.reduce((sum, p) => sum + p.y, 0) / points.length
            }
          : null;
    if (!position) return;
    const dims = renderViewport || {width: 1200, height: 800};
    pan = panTarget = {
      x: (dims.width / 2 - position.x) * baseScale * zoom,
      y: (dims.height / 2 - position.y) * baseScale * zoom
    };
    applyView();
  }
  function applyView() {
    const dims = renderViewport || {width: 1200, height: 800},
      w = dims.width * baseScale,
      h = dims.height * baseScale;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.style.left = '50%';
    canvas.style.top = '50%';
    canvas.style.transform = `translate(-50%,-50%) translate(${pan.x}px,${pan.y}px) scale(${zoom})`;
    canvas.style.transformOrigin = 'center center';
    net.style.width = `${w * zoom}px`;
    net.style.height = `${h * zoom}px`;
    net.style.left = `calc(50% + ${pan.x}px)`;
    net.style.top = `calc(50% + ${pan.y}px)`;
    net.style.transform = 'translate(-50%,-50%)';
    net.style.transformOrigin = 'center center';
    updateNetworkAppearance();
    $('zoomLabel').textContent = `${Math.round(zoom * 100)}%`;
  }
  function fitSurface() {
    const dims = renderViewport || {width: 1200, height: 800};
    baseScale = Math.min(stage.clientWidth / dims.width, stage.clientHeight / dims.height);
    applyView();
    drawNetwork();
    if (pdf) renderPdfSharp();
  }
  stage.addEventListener(
    'wheel',
    e => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? stage.clientHeight : 1;
      setZoom(zoomTarget * Math.exp(-e.deltaY * unit * 0.0015), e.clientX, e.clientY);
    },
    {passive: false}
  );
  stage.addEventListener('pointerdown', e => {
    const background = e.target === stage || e.target === net || e.target === canvas;
    if (e.button === 1 || spaceDown || (e.button === 0 && tool === 'select' && background)) {
      cancelAnimationFrame(zoomFrame);
      zoomFrame = 0;
      zoom = zoomTarget;
      pan = {...panTarget};
      dragPan = {x: e.clientX - pan.x, y: e.clientY - pan.y, startX: e.clientX, startY: e.clientY};
      panTarget = {...pan};
      panMoved = false;
      stage.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    }
  });
  stage.addEventListener('pointermove', e => {
    if (moveNetworkDrag(e)) return;
    if (dragPan) {
      if (Math.hypot(e.clientX - dragPan.startX, e.clientY - dragPan.startY) > 3) panMoved = true;
      if (panMoved) {
        pan = {x: e.clientX - dragPan.x, y: e.clientY - dragPan.y};
        panTarget = {...pan};
        applyView();
      }
      return;
    }
    if (calibrationPending && calibrationPoints.length === 1) {
      calibrationHover = svgPoint(e);
      drawNetwork();
      return;
    }
    snapDisabled = e.altKey;
    if (['start', 'endpoint'].includes(tool) || (tool === 'pipe' && !pipeStart)) {
      const overNode = e.target.closest?.('[data-node]');
      showSnapMarker(overNode ? null : edgeAt(svgPoint(e))?.point);
    }
    if (tool === 'pipe' && pipeStart) {
      const pointer = svgPoint(e),
        target =
          project.nodes.find(n => n.id === e.target.closest?.('[data-node]')?.dataset.node) ||
          project.nodes.find(n => near(n, pointer, 2)),
        hit = target ? null : edgeAt(pointer);
      const end =
        hit &&
        [hit.edge.from, hit.edge.to].map(id => project.nodes.find(n => n.id === id)).find(n => near(n, hit.point, 2));
      pipeHover = target || end || hit?.point || pointer;
      showSnapMarker(hit?.point);
      $('selectionInfo').textContent = target
        ? 'Anschluss: ' + (target.name || target.id)
        : hit
          ? 'Klick verbindet mit dieser Leitung'
          : 'Freies Leitungsende · Kreuzungen ohne Verbindung';
      const cursor = net.querySelector('[data-pipe-cursor]'),
        preview = Editor.finishPipeRoute(pipePoints, pipeHover, pipeAxis, project);
      if (cursor) cursor.setAttribute('points', preview.map(ptScreen).join(' '));
    }
  });
  stage.addEventListener('pointerleave', () => {
    showSnapMarker(null);
    pipeHover = null;
    if (calibrationHover) {
      calibrationHover = null;
      drawNetwork();
    }
    const cursor = net.querySelector('[data-pipe-cursor]');
    if (cursor) cursor.setAttribute('points', pipePoints.map(ptScreen).join(' '));
  });
  stage.addEventListener('pointerup', e => {
    if (networkDrag && networkDrag.pointerId !== e.pointerId) return;
    if (finishNetworkDrag()) return;
    const wasPanning = Boolean(dragPan) && panMoved;
    dragPan = null;
    panMoved = false;
    if (wasPanning) {
      ignoreCanvasClick = true;
      setTimeout(() => (ignoreCanvasClick = false), 0);
    }
  });
  stage.addEventListener('pointercancel', () => {
    if (!finishNetworkDrag(true)) dragPan = null;
    panMoved = false;
  });
  stage.addEventListener('lostpointercapture', () => {
    finishNetworkDrag(true);
    dragPan = null;
    panMoved = false;
  });
  window.addEventListener('blur', () => {
    finishNetworkDrag(true);
    dragPan = null;
    panMoved = false;
  });
  window.addEventListener('keydown', e => {
    if (
      e.code === 'Space' &&
      e.target !== stage &&
      !e.target.closest?.('button,input,select,textarea,dialog,[role="button"],[contenteditable]')
    ) {
      spaceDown = true;
      stage.classList.add('panning');
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', e => {
    if (e.code === 'Space') {
      spaceDown = false;
      stage.classList.remove('panning');
    }
  });
  window.addEventListener('blur', () => {
    spaceDown = false;
    stage.classList.remove('panning');
  });
  async function importPdfFile(file) {
    if (file.size > MAX_PDF_BYTES) throw new Error('PDF ist zu groß (maximal 25 MiB).');
    const previous = renderViewport,
      hadPlan = Boolean(pdf);
    await loadPdfBytes(await file.arrayBuffer(), file.name);
    const baseName = file.name.replace(/\.pdf$/i, '').trim();
    if (baseName && ['', 'Neues Rohrnetz'].includes($('projectName').value.trim())) setProjectName(baseName);
    invalidate();
    const resized =
      !previous ||
      Math.abs(previous.width - renderViewport.width) > 1 ||
      Math.abs(previous.height - renderViewport.height) > 1;
    if ((project.nodes.length || project.calibration) && resized)
      toast(
        `${hadPlan ? 'Der neue Plan hat eine andere Blattgröße.' : 'Plan geladen.'} Maßstab und Lage des Netzes prüfen.`
      );
    else if (!assignment)
      toast('Plan geladen. Kunde und Projekt lassen sich aus dem Schriftfeld vorschlagen.', null, {
        label: 'Kunde zuordnen',
        run: () => $('projectCrumb').click()
      });
  }
  // In der Übersicht beginnt ein Grundriss ein neues Projekt, im Editor gehört er zum geöffneten.
  const openPdfFile = file => (overviewOpen() ? manageStock('create', {file}) : importPdfFile(file));
  // Prüft eine PDF für das Projektformular und zeichnet dort ihre erste Seite.
  async function readPlan(file) {
    if (file.size > MAX_PDF_BYTES) throw new Error('PDF ist zu groß (maximal 25 MiB).');
    const {bytes, pdf: plan, page, viewport} = await preparePdfDocument(await file.arrayBuffer()),
      {width, height} = viewport;
    let items = [];
    try {
      items = RohrRunnerTitleBlock.fromPdf(await page.getTextContent(), viewport);
    } catch (error) {
      // Der Grundriss bleibt nutzbar; es fehlen nur die Vorschläge.
      console.warn('Text der PDF ist nicht lesbar.', error);
    }
    const render = async (target, scale, {x0, y0, x1, y1}) => {
      target.width = Math.ceil((x1 - x0) * scale);
      target.height = Math.ceil((y1 - y0) * scale);
      await page.render({
        canvasContext: target.getContext('2d', {alpha: false}),
        viewport: page.getViewport({scale, offsetX: -x0 * scale, offsetY: -y0 * scale})
      }).promise;
    };
    return {
      name: file.name,
      bytes,
      width,
      height,
      details: RohrRunnerTitleBlock.read({items, width, height}, file.name),
      close: () => plan.destroy(),
      draw: target => render(target, Math.min(900 / width, 520 / height), {x0: 0, y0: 0, x1: width, y1: height}),
      drawRegion: (target, region) =>
        render(target, Math.min(900 / (region.x1 - region.x0), 640 / (region.y1 - region.y0), 8), region)
    };
  }
  stage.addEventListener('dragover', e => {
    if ([...e.dataTransfer.types].includes('Files')) {
      e.preventDefault();
      $('dropHint').classList.remove('hidden');
    }
  });
  stage.addEventListener('dragleave', e => {
    if (!stage.contains(e.relatedTarget)) $('dropHint').classList.add('hidden');
  });
  stage.addEventListener('drop', async e => {
    e.preventDefault();
    $('dropHint').classList.add('hidden');
    await openDroppedFile(e.dataTransfer.files);
  });
  let pdfPage = null,
    pdfRenderVersion = 0;
  async function renderPdfSharp() {
    if (!pdfPage) return;
    const version = ++pdfRenderVersion,
      previous = pdfRenderTask;
    previous?.cancel();
    if (previous)
      try {
        await previous.promise;
      } catch {}
    if (version !== pdfRenderVersion) return;
    const scale = Math.max(0.75, baseScale * (window.devicePixelRatio || 1) * zoom),
      requested = pdfPage.getViewport({scale}),
      limit = Math.min(
        1,
        8192 / requested.width,
        8192 / requested.height,
        Math.sqrt(24e6 / (requested.width * requested.height))
      ),
      viewport = pdfPage.getViewport({scale: scale * limit}),
      buffer = document.createElement('canvas');
    buffer.width = Math.ceil(viewport.width);
    buffer.height = Math.ceil(viewport.height);
    const bufferContext = buffer.getContext('2d', {alpha: false});
    bufferContext.fillStyle = '#fff';
    bufferContext.fillRect(0, 0, buffer.width, buffer.height);
    const task = pdfPage.render({canvasContext: bufferContext, viewport});
    pdfRenderTask = task;
    try {
      await task.promise;
      if (version !== pdfRenderVersion) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      ctx.drawImage(buffer, 0, 0);
    } catch (error) {
      if (error?.name !== 'RenderingCancelledException') console.error(error);
    } finally {
      if (pdfRenderTask === task) pdfRenderTask = null;
    }
  }
  // Liefert PDF.js die Bilddecoder aus dem mitgelieferten Skript, sobald eine PDF sie braucht.
  class PdfDecoderFactory {
    async fetch({kind, filename}) {
      if (kind !== 'wasmUrl') throw new Error(`PDF-Zusatzdaten nicht verfügbar: ${filename}`);
      if (!window.RohrRunnerPdfDecoders) await loadScript('../vendor/pdfjs/pdf.decoders.js');
      const data = window.RohrRunnerPdfDecoders?.[filename];
      if (!data) throw new Error(`PDF-Decoder fehlt: ${filename}`);
      return fromBase64(data);
    }
  }
  async function preparePdfDocument(bytes) {
    if (bytes.byteLength > MAX_PDF_BYTES) throw new Error('PDF ist zu groß (maximal 25 MiB).');
    if (!window.pdfjsLib) throw new Error('PDF.js konnte nicht geladen werden.');
    // Unter file:// darf der Browser keinen Worker starten; PDF.js nutzt dann das geladene Skript direkt.
    if (location.protocol === 'file:' && !window.pdfjsWorker) await loadScript('../vendor/pdfjs/pdf.worker.min.js');
    const nextBytes = bytes.slice(0),
      task = pdfjsLib.getDocument({data: new Uint8Array(nextBytes.slice(0)), BinaryDataFactory: PdfDecoderFactory}),
      nextPdf = await Promise.race([
        task.promise,
        new Promise((resolve, reject) =>
          setTimeout(
            () => reject(new Error('Der PDF-Dienst antwortet nicht. Seite neu laden und erneut versuchen.')),
            30000
          )
        )
      ]);
    nextPdf.destroy = () => task.destroy();
    try {
      const page = await nextPdf.getPage(1),
        viewport = page.getViewport({scale: 1});
      if (
        !Number.isFinite(viewport.width) ||
        !Number.isFinite(viewport.height) ||
        viewport.width <= 0 ||
        viewport.height <= 0 ||
        viewport.width > 10000 ||
        viewport.height > 10000
      )
        throw new Error('PDF-Seite überschreitet die zulässigen Abmessungen.');
      return {bytes: nextBytes instanceof ArrayBuffer ? nextBytes : nextBytes.buffer, pdf: nextPdf, page, viewport};
    } catch (error) {
      await nextPdf.destroy();
      throw error;
    }
  }
  async function loadPdfBytes(bytes, name = 'Grundriss.pdf') {
    const prepared = await preparePdfDocument(bytes);
    pdfRenderTask?.cancel();
    pdfStates.set(pdfId, currentPdfState());
    remember();
    pdfBytes = prepared.bytes;
    pdfKey = uid('pdf');
    pdfName = name;
    pdf = prepared.pdf;
    pdfPage = prepared.page;
    renderViewport = prepared.viewport;
    pdfId = Math.max(...pdfStates.keys()) + 1;
    pdfStates.set(pdfId, currentPdfState());
    cancelAnimationFrame(zoomFrame);
    zoomFrame = 0;
    zoom = zoomTarget = 1;
    pan = panTarget = {x: 0, y: 0};
    $('pageLabel').textContent = `${name} · Seite 1`;
    drawNetwork();
    fitSurface();
  }
  $('openPdf').onclick = () => $('pdfFile').click();
  $('pdfFile').onchange = async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      await openPdfFile(file);
    } catch (error) {
      notifyError('PDF konnte nicht geöffnet werden: ' + error.message);
    }
    e.target.value = '';
  };
  new ResizeObserver(fitSurface).observe(stage);
  // Beschriftungslayout für einen anderen Maßstab als den der Zeichenfläche.
  function layoutLabelsAt(scale, bounds) {
    const saved = [baseScale, zoom];
    try {
      [baseScale, zoom] = [scale, 1];
      return layoutNetworkLabels(bounds);
    } finally {
      [baseScale, zoom] = saved;
    }
  }
  // part: 'plan' für das Rohrnetz, 'report' für die Berechnung
  const pdfDocument = part =>
    RohrRunnerPlanPdf.create(
      {
        part,
        project,
        details: projectDetails(),
        renderViewport,
        pdfPage,
        hasPlan: Boolean(pdfBytes),
        currentResult: !project.resultStale && !dirty ? project.lastResult : null,
        resultState: RiserReview.assess(project.edges, project.lastResult).state,
        version: appVersion()
      },
      {
        sourceBytes: projectPdfBytes,
        edgePoints,
        riserMarkers,
        layoutLabels: layoutLabelsAt,
        format,
        calculationRows: () => calculationCsv(true),
        materialRows: () => materialCsv(true),
        settingText: key =>
          document.querySelector(`select[data-setting="${key}"]`)?.selectedOptions[0]?.textContent.trim()
      }
    );
  $('exportPlanPdf').onclick = exportPlanPdf;
  $('exportReportPdf').onclick = exportReportPdf;
  $('calibrate').onclick = () => {
    if ($('calDialog').open) $('calDialog').close('cancel');
    $('calDialog').returnValue = '';
    calibrationPending = true;
    calibrationPoints = [];
    $('calPrompt').textContent = 'Zwei Punkte mit bekannter Entfernung auf dem Plan anklicken.';
    $('calError').textContent = '';
    setTool('calibrate');
  };
  $('calForm').addEventListener('submit', e => {
    e.preventDefault();
    if (calibrationPoints.length !== 2) return;
    const dist = Math.hypot(
        calibrationPoints[1].x - calibrationPoints[0].x,
        calibrationPoints[1].y - calibrationPoints[0].y
      ),
      meters = Editor.parseDecimal($('knownDistance').value);
    if (!(meters > 0)) {
      $('calError').textContent = 'Bitte eine positive Länge eingeben, z. B. 5,00.';
      $('knownDistance').focus();
      return;
    }
    remember();
    project.calibration = meters / dist;
    delete project.calibrationGuide;
    updateScale();
    invalidate();
    calibrationPoints = [];
    $('calDialog').close('saved');
    setTool('select');
  });
  $('calDialog').addEventListener('close', () => {
    calibrationPending = false;
    calibrationPoints = [];
    drawNetwork();
    if (tool === 'calibrate') setTool('select');
  });
  // Eine Tabelle für alle Tastenkürzel; der Hilfedialog zeigt dieselben Einträge.
  const zoomCenter = factor => {
    const rect = stage.getBoundingClientRect();
    setZoom(zoomTarget * factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
  };
  const SHORTCUTS = [
    {keys: ['s'], show: 'S', text: 'Auswahl und Verschieben', run: () => setTool('select')},
    {keys: ['a'], show: 'A', text: 'Anlagenstart setzen', run: () => setTool('start')},
    {keys: ['k'], show: 'K', text: 'Kühlstellen setzen', run: () => setTool('endpoint')},
    {keys: ['l'], show: 'L', text: 'Leitungen zeichnen', run: () => setTool('pipe')},
    {keys: ['m'], show: 'M', text: 'Maßstab festlegen', run: () => $('calibrate').click()},
    {show: 'F', text: 'Leitung an der Tastaturposition beenden'},
    {show: 'Alt + Klick', text: 'Setzen, ohne an einer Leitung zu fangen'},
    {keys: ['escape'], show: 'Esc', text: 'Aktion abbrechen', run: () => setTool('select')},
    {keys: ['delete', 'backspace'], show: 'Entf', text: 'Auswahl löschen', run: () => onDelete()},
    {keys: ['+', '='], show: '+', text: 'Vergrößern', run: () => zoomCenter(1.2)},
    {keys: ['-'], show: '−', text: 'Verkleinern', run: () => zoomCenter(1 / 1.2)},
    {keys: ['0'], show: '0', text: 'Ansicht einpassen', run: () => resetView()},
    {keys: ['z'], ctrl: true, show: 'Strg + Z', text: 'Rückgängig', run: () => undo()},
    {keys: ['y'], ctrl: true, show: 'Strg + Y', text: 'Wiederholen', run: () => redo()},
    {keys: ['z'], ctrl: true, shift: true, show: 'Strg + Umschalt + Z', text: 'Wiederholen', run: () => redo()},
    {keys: ['d'], ctrl: true, show: 'Strg + D', text: 'Auswahl duplizieren', run: () => duplicateSelection()},
    {
      keys: ['k'],
      ctrl: true,
      anywhere: true,
      overview: true,
      show: 'Strg + K',
      text: 'Projekte suchen',
      run: () => showOverview()
    },
    {keys: ['s'], ctrl: true, anywhere: true, show: 'Strg + S', text: 'Projekt speichern', run: () => saveNow()},
    {
      keys: ['enter'],
      ctrl: true,
      anywhere: true,
      show: 'Strg + Enter',
      text: 'Netz berechnen',
      run: () => runCalculation()
    },
    {keys: ['?'], show: '?', text: 'Diese Übersicht', run: () => showShortcuts()}
  ];
  // Übernimmt zuerst einen noch nicht bestätigten Feldinhalt.
  const commitField = () => {
    if (document.activeElement?.matches?.('input,select,textarea')) document.activeElement.blur();
  };
  async function saveNow() {
    if (refuseEditing()) return;
    commitField();
    stopSaveTimers();
    try {
      const done = await persistProject();
      toast(
        !done
          ? 'Noch nichts zu speichern.'
          : store.shared && folder.state === 'lost'
            ? 'Auf diesem Rechner gesichert. Der Projektordner ist gerade nicht erreichbar.'
            : 'Projekt gespeichert.'
      );
    } catch {
      notifyError('Speicherung fehlgeschlagen.');
    }
  }
  function runCalculation() {
    commitField();
    if (!$('calculate').disabled) calculate();
  }
  function showShortcuts() {
    const list = $('shortcutList');
    list.replaceChildren();
    for (const {show, text} of SHORTCUTS) {
      const key = document.createElement('dt'),
        description = document.createElement('dd');
      key.textContent = show;
      description.textContent = text;
      list.append(key, description);
    }
    $('shortcutsDialog').showModal();
  }
  $('shortcutsButton').onclick = showShortcuts;
  window.addEventListener('keydown', e => {
    const ctrl = e.ctrlKey || e.metaKey,
      key = e.key.toLowerCase(),
      entry = SHORTCUTS.find(
        item =>
          item.keys?.includes(key) && Boolean(item.ctrl) === ctrl && (!item.ctrl || Boolean(item.shift) === e.shiftKey)
      );
    if (!entry || e.altKey || e.defaultPrevented) return;
    if (document.querySelector('dialog[open]') || (overviewOpen() && !entry.overview)) {
      if (entry.anywhere) e.preventDefault();
      return;
    }
    // In Eingabefeldern gehören Buchstaben und Undo dem Feld; Löschen gilt nicht auf Schaltflächen.
    if (!entry.anywhere && e.target.closest?.('input,select,textarea,[contenteditable]')) return;
    if (entry.keys.includes('delete') && e.target.closest?.('button,summary')) return;
    e.preventDefault();
    entry.run();
  });
  for (const id of ['projectName', 'pageLabel'])
    $(id).addEventListener('mouseenter', event => {
      event.currentTarget.title = event.currentTarget.value ?? event.currentTarget.textContent;
    });
  startEmpty();
  updateScale();
  setTool('select');
  renderAll();
  fitSurface();
  updateHistoryButtons();
  restoreProjects();
  syncPersonButton();
  syncAssignment();
  setFolder('', 'local');
  const rememberedFolder = folderFiles && readFolder();
  if (rememberedFolder?.path) reconnectFolder(rememberedFolder.path);
  if (!currentPerson()) showPersonDialog();
  // Beim ersten Start der Desktop-App folgt auf den Namen die Frage nach dem gemeinsamen Ordner.
  if (folderFiles && !rememberedFolder) {
    localStorage.setItem(FOLDER_STORAGE, JSON.stringify({path: ''}));
    if ($('personDialog').open) $('personDialog').addEventListener('close', () => folderSetup.open(), {once: true});
    else folderSetup.open();
  }
  RohrStoffdaten.load()
    .then(updateFreezeTemperature)
    .catch(() => {});
})();
