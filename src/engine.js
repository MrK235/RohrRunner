/* RohrRunner calculation core. SI units internally; graph traversal is iterative. */
(function (root) {
  'use strict';
  const G = 9.80665;
  const fluids = new Set(['R513A', 'R448A', 'R744', 'R134A', 'R404A', 'R407C', 'R449A', 'R452A']);
  const idOf = size => `${size.odMm}x${size.wallMm}`;
  const sizeLabelOf = size =>
    size.dn
      ? 'DN ' + size.dn + ' · ' + size.inch.trim().replace(/\s+/g, '-') + '"'
      : size.inch
        ? size.inch.trim().replace(/\s+/g, '-') + '"'
        : String(size.odMm).replace('.', ',') + ' × ' + String(size.wallMm).replace('.', ',') + ' mm';
  const diOf = size => (size.odMm - 2 * size.wallMm) / 1000;
  const fail = (message, details) => {
    throw Object.assign(new Error(message), details);
  };
  // Eingabefelder mit Beschriftung und zulässigem Bereich. Fehlende Werte sind Fehler, keine Nullen.
  const FIELDS = {
    simultaneity: ['Gleichzeitigkeit', 0, 1],
    evaporationC: ['Verdampfung', -60, 30],
    condensationC: ['Verflüssigung', -60, 70],
    superheatK: ['Sauggasüberhitzung', 0.1, 40],
    subcoolingK: ['Unterkühlung', 0.1, 40],
    suctionLimitK: ['Druckverlustgrenze SL', 0.01, 30],
    liquidLimitK: ['Druckverlustgrenze FL', 0.01, 30],
    maxVelocityMS: ['Sauggasgeschwindigkeit max.', 0.1, 40],
    minVelocityMS: ['Mindestgeschwindigkeit Steigleitung', 0, 30],
    designPressureBar: ['Auslegungsdruck', 1, 200],
    roughnessMicroM: ['Rohrrauheit', 0, 100],
    fittingsFactor: ['Reibungszuschlag', 1, 10],
    viscosityMarginPercent: ['Viskositätszuschlag', 0, 99],
    supplyTemperatureC: ['Vorlauftemperatur', -60, 100],
    returnTemperatureC: ['Rücklauftemperatur', -60, 100],
    secondaryMaxVelocityMS: ['Max. Geschwindigkeit Kälteträger', 0.1, 10],
    secondaryPressureLimitKPa: ['Druckverlustgrenze Kältekreis', 0.1, 10000],
    secondaryRoughnessMicroM: ['Rohrrauheit Kälteträger', 0, 100],
    glycolConcentrationMassPercent: ['Konzentration', 0, 100]
  };
  const isBlank = value => value === undefined || value === null || String(value).trim() === '';
  const usesUsefulSuperheat = settings => !isBlank(settings.usefulSuperheatK);
  // Kleinste Leistung des Verbunds. Leer: Es läuft nur die kleinste Kühlstelle hinter der Steigleitung.
  const PART_LOAD_FIELD = ['Minimale Teillast', 1, 100];
  const usesPartLoad = settings => !isBlank(settings.minPartLoadPercent);
  const formatNumber = value => String(value).replace('.', ',');
  const fixed = (value, digits) => value.toFixed(digits).replace('.', ',');
  // Knappe Überschreitungen erhalten zusätzliche Stellen, damit nicht zweimal derselbe Wert dasteht.
  function exceeded(value, limit, digits) {
    let places = digits;
    while (places < 6 && Number(value.toFixed(places)) <= limit) places++;
    return fixed(value, places);
  }
  function undercut(value, limit, digits) {
    let places = digits;
    while (places < 6 && Number(value.toFixed(places)) >= limit) places++;
    return fixed(value, places);
  }
  function setting(settings, key, [label, min, max] = FIELDS[key]) {
    if (isBlank(settings[key])) fail(`${label}: Bitte einen Wert eingeben.`, {field: key});
    const value = Number(settings[key]);
    if (!Number.isFinite(value)) fail(`${label}: Der Wert ist keine Zahl.`, {field: key});
    if (value < min || value > max)
      fail(`${label} ist außerhalb des zulässigen Bereichs (${formatNumber(min)} bis ${formatNumber(max)}).`, {
        field: key
      });
    return value;
  }
  function frictionFactor(re, roughness, d) {
    if (!(re > 0)) return 0;
    if (re < 2300) return 64 / re;
    const a = -1.8 * Math.log10(Math.pow(roughness / d / 3.7, 1.11) + 6.9 / re);
    return 1 / (a * a);
  }
  // Zwei parallele Leitungen gleicher Länge haben denselben Druckverlust. Gesucht ist der Anteil der ersten
  // Leitung am Massenstrom; der Verlust steigt mit dem Durchfluss, deshalb genügt eine Intervallhalbierung.
  function splitParallelFlow(lossFirst, lossSecond, flow) {
    let low = 0,
      high = 1;
    for (let i = 0; i < 48; i++) {
      const share = (low + high) / 2;
      if (lossFirst(flow * share) > lossSecond(flow * (1 - share))) high = share;
      else low = share;
    }
    return (low + high) / 2;
  }
  // Rohrgrößen einer doppelten Steigleitung für bekannte Volumenströme (m³/s). Die kleine Leitung trägt die
  // Teillast allein; die große ergänzt sie möglichst genau auf den Querschnitt einer einfachen Steigleitung,
  // solange beide bei Volllast die Mindestgeschwindigkeit erreichen. Paare unter der Höchstgeschwindigkeit haben
  // Vorrang; gibt es keines, zählt nur die Mindestgeschwindigkeit. Eine bereits gewählte Größe bleibt.
  function pickDoubleRiser({
    sizes,
    mainSize,
    smallSize,
    largeSize,
    fullFlowM3S,
    partFlowM3S,
    minVelocityMS,
    slowest,
    withinMaximum
  }) {
    const area = size => (Math.PI * diOf(size) ** 2) / 4,
      usable = sizes.filter(size => diOf(size) <= diOf(mainSize) + 1e-12),
      single = usable.filter(size => fullFlowM3S / area(size) >= minVelocityMS).at(-1) || usable[0],
      carriesPartLoad = usable.filter(size => partFlowM3S / area(size) >= minVelocityMS),
      smallSizes = smallSize
        ? [smallSize]
        : (carriesPartLoad.length ? carriesPartLoad : [usable[0]])
            .filter(size => !largeSize || diOf(size) <= diOf(largeSize))
            .reverse();
    if (!smallSizes.length) smallSizes.push(usable[0]);
    for (const limited of [true, false])
      for (const small of smallSizes) {
        const gap = size => Math.abs(area(small) + area(size) - area(single)),
          fast = (largeSize ? [largeSize] : usable).filter(
            size =>
              diOf(size) >= diOf(small) &&
              slowest(small, size) >= minVelocityMS &&
              (!limited || withinMaximum(small, size))
          );
        if (fast.length) return {small, large: fast.reduce((best, size) => (gap(size) < gap(best) ? size : best))};
      }
    return {small: smallSizes.at(-1), large: largeSize || smallSizes.at(-1)};
  }
  function analyze(project, calibration) {
    const nodes = project.nodes || [],
      source = project.edges || [],
      // Berechnete Längen gehören nicht in die Projektdaten; der Solver arbeitet auf Kopien.
      edges = Array.isArray(source)
        ? source.map(edge => (edge && typeof edge === 'object' ? {...edge} : edge))
        : source;
    if (
      !Array.isArray(nodes) ||
      !Array.isArray(edges) ||
      nodes.some(
        node =>
          !node ||
          !['start', 'junction', 'endpoint'].includes(node.type) ||
          typeof node.id !== 'string' ||
          !node.id ||
          !Number.isFinite(node.x) ||
          !Number.isFinite(node.y)
      ) ||
      edges.some(edge => !edge || typeof edge.id !== 'string' || !edge.id)
    )
      fail('Das Netz enthält ungültige Knoten oder Rohrstrecken.');
    const starts = nodes.filter(n => n.type === 'start'),
      terminals = nodes.filter(n => n.type === 'endpoint');
    if (starts.length !== 1) fail('Das Netz braucht genau einen Anlagenstart.');
    if (!terminals.length) fail('Füge mindestens eine Kühlstelle hinzu.');
    if (!Number.isFinite(calibration) || !(calibration > 0)) fail('Kalibriere den Plan mit einer bekannten Strecke.');
    const byId = new Map(nodes.map(n => [n.id, n]));
    if (byId.size !== nodes.length || new Set(edges.map(e => e.id)).size !== edges.length)
      fail('Knoten- oder Leitungs-IDs sind nicht eindeutig.');
    const adj = new Map(nodes.map(n => [n.id, []]));
    for (const e of edges) {
      if (!byId.has(e.from) || !byId.has(e.to) || e.from === e.to)
        fail('Ein Leitungsabschnitt verweist auf ungültige Knoten.');
      const pts = e.points || [byId.get(e.from), byId.get(e.to)];
      if (!Array.isArray(pts) || pts.length < 2) fail('Ein Leitungsabschnitt braucht mindestens zwei Punkte.');
      if (
        pts.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) ||
        Math.hypot(pts[0].x - byId.get(e.from).x, pts[0].y - byId.get(e.from).y) > 1e-5 ||
        Math.hypot(pts.at(-1).x - byId.get(e.to).x, pts.at(-1).y - byId.get(e.to).y) > 1e-5
      )
        fail(`${e.label || 'Leitung'}: Pfadpunkte und Anschlussknoten stimmen nicht überein.`);
      let units = 0;
      for (let i = 1; i < pts.length; i++) {
        const dx = Math.abs(pts[i].x - pts[i - 1].x),
          dy = Math.abs(pts[i].y - pts[i - 1].y);
        if (dx > 1e-5 && dy > 1e-5) fail('Leitungen müssen im Plan rechtwinklig verlaufen.');
        units += dx + dy;
      }
      const terminal =
        byId.get(e.to)?.type === 'endpoint'
          ? byId.get(e.to)
          : byId.get(e.from)?.type === 'endpoint'
            ? byId.get(e.from)
            : null;
      const rawTerminalExtra = terminal?.extraLengthM;
      const terminalExtra =
        rawTerminalExtra === undefined || rawTerminalExtra === null || rawTerminalExtra === ''
          ? 0
          : Number(rawTerminalExtra);
      if (!Number.isFinite(terminalExtra) || terminalExtra < 0)
        fail(`${terminal.name || 'Kühlstelle'}: zusätzliche Rohrleitung muss eine nichtnegative endliche Zahl sein.`);
      for (const [value, label] of [
        [e.extraLengthM, 'Zusatzlänge'],
        [e.zeta, 'Einzelwiderstand'],
        [e.pipeRiserLengthM, 'Steigleitungslänge'],
        [e.thermal?.suction?.deltaZ, 'Höhendifferenz SL'],
        [e.thermal?.liquid?.deltaZ, 'Höhendifferenz FL']
      ])
        if (
          value !== undefined &&
          (!Number.isFinite(Number(value)) ||
            (label !== 'Höhendifferenz SL' && label !== 'Höhendifferenz FL' && Number(value) < 0))
        )
          fail(`${e.label || 'Leitung'}: ${label} ist ungültig.`);
      e._drawnLengthM = units * calibration;
      if (
        e.suctionRiser &&
        e.riserLengthM !== undefined &&
        (!Number.isFinite(Number(e.riserLengthM)) || Number(e.riserLengthM) < 0)
      )
        fail(`${e.label || 'Steigleitung'}: Steigleitungslänge muss eine nichtnegative Zahl sein.`);
      e._lengthM = e._drawnLengthM + Math.max(0, Number(e.extraLengthM) || 0) + terminalExtra;
      adj.get(e.from).push(e);
      adj.get(e.to).push(e);
    }
    const parent = new Map(),
      parentEdgeId = new Map(),
      order = [starts[0].id],
      seen = new Set(order);
    for (let i = 0; i < order.length; i++)
      for (const e of adj.get(order[i])) {
        if (e.id === parentEdgeId.get(order[i])) continue;
        const next = e.from === order[i] ? e.to : e.from;
        if (seen.has(next)) fail('Das Netz enthält einen geschlossenen Kreis oder doppelte Verbindung.');
        seen.add(next);
        parent.set(next, {id: order[i], edge: e});
        parentEdgeId.set(next, e.id);
        order.push(next);
      }
    if (seen.size !== nodes.length || order.length !== edges.length + 1)
      fail(
        `Nicht mit dem Start verbunden: ${nodes
          .filter(node => !seen.has(node.id))
          .map(node => node.name || 'Knoten ohne Namen')
          .join(', ')}. Das Netz muss zusammenhängend und kreisfrei sein.`,
        {nodeId: nodes.find(node => !seen.has(node.id))?.id}
      );
    for (const n of terminals)
      if (!Number.isFinite(Number(n.coolingKW)) || !(Number(n.coolingKW) > 0))
        fail(`${n.name || 'Kühlstelle'}: Leistung muss größer als 0 kW sein.`);
    for (const n of nodes) {
      const degree = adj.get(n.id).length;
      if (n.type === 'endpoint' && degree !== 1)
        fail(`${n.name || 'Kühlstelle'} muss genau einen Leitungsanschluss haben.`);
      if (n.type === 'junction' && degree < 2)
        fail(`${n.name || 'Abzweig'} braucht mindestens zwei Leitungsanschlüsse.`);
      if (n.type === 'start' && degree < 1) fail('Der Anlagenstart ist noch nicht mit dem Netz verbunden.');
    }
    return {nodes, edges, starts, terminals, byId, adj, parent, order, start: starts[0]};
  }
  function calculateSecondary(project, calibration, settings, data, catalog) {
    const graph = analyze(project, calibration),
      n = (key, field) => setting(settings, key, field);
    const fluid = String(settings.secondaryFluid || 'WATER').toUpperCase(),
      fluidInfo = data.secondaryInfo(fluid);
    const concentration =
        fluid === 'WATER'
          ? 0
          : n('glycolConcentrationMassPercent', [`Konzentration (${fluidInfo.basis})`, fluidInfo.min, fluidInfo.max]),
      supplyC = n('supplyTemperatureC'),
      returnC = n('returnTemperatureC');
    if (!(returnC > supplyC)) fail('Die Rücklauftemperatur muss bei Kühlbetrieb über der Vorlauftemperatur liegen.');
    const deltaT = returnC - supplyC,
      simultaneity = n('simultaneity'),
      maxVelocity = n('secondaryMaxVelocityMS'),
      pressureLimit = n('secondaryPressureLimitKPa') * 1000;
    const series = catalog.series.find(item => item.id === settings.secondaryPipeSeries);
    if (!series || !series.sizes?.length) fail('Für dieses Rohrsystem fehlt ein gültiger Rohrkatalog.');
    const sizes = series.sizes.filter(size => diOf(size) > 0).sort((a, b) => diOf(a) - diOf(b));
    if (!sizes.length) fail('Das gewählte Rohrsystem enthält keine gültigen Rohrgrößen.');
    const concentrationForData = fluid === 'WATER' ? 0 : concentration;
    const supplyProps = data.secondaryPt(fluid, supplyC, concentrationForData),
      returnProps = data.secondaryPt(fluid, returnC, concentrationForData),
      freezeC = Math.max(supplyProps.freezeTemperatureC, returnProps.freezeTemperatureC);
    if (supplyC <= freezeC || returnC <= freezeC)
      fail(`Betriebstemperatur erreicht den Stoffdaten-Gefrierpunkt (${fixed(freezeC, 1)} °C).`);
    const meanCp = (supplyProps.specificHeatJKgK + returnProps.specificHeatJKgK) / 2,
      parentEdge = new Map(),
      children = new Map(graph.nodes.map(node => [node.id, []]));
    for (let i = 1; i < graph.order.length; i++) {
      const id = graph.order[i],
        parent = graph.parent.get(id);
      parentEdge.set(id, parent.edge);
      children.get(parent.id).push(id);
    }
    const downKW = new Map(),
      maxTerminalKW = new Map();
    for (let i = graph.order.length - 1; i >= 0; i--) {
      const id = graph.order[i],
        node = graph.byId.get(id);
      let total = node.type === 'endpoint' ? Number(node.coolingKW) : 0,
        largest = total;
      for (const child of children.get(id)) {
        total += downKW.get(child);
        largest = Math.max(largest, maxTerminalKW.get(child));
      }
      downKW.set(id, total);
      maxTerminalKW.set(id, largest);
    }
    const childByEdge = new Map([...parentEdge].map(([id, edge]) => [edge.id, id])),
      flowByEdge = new Map();
    for (const edge of graph.edges) {
      const child = childByEdge.get(edge.id),
        effectiveKW = simultaneity * downKW.get(child) + (1 - simultaneity) * maxTerminalKW.get(child);
      flowByEdge.set(edge.id, (effectiveKW * 1000) / (meanCp * deltaT));
    }
    const selected = new Map(),
      manual = new Map();
    for (const edge of graph.edges)
      for (const type of ['suction', 'liquid']) {
        const setting = edge.thermal?.[type],
          index = sizes.findIndex(size => `${size.odMm}x${size.wallMm}` === setting?.sizeId);
        if (setting?.mode === 'manual' && index < 0)
          fail(`${edge.label || 'Leitung'}: manuelle Rohrgröße ist für dieses Rohrsystem nicht verfügbar.`);
        manual.set(`${edge.id}:${type}`, setting?.mode === 'manual');
        selected.set(`${edge.id}:${type}`, index >= 0 && setting?.mode === 'manual' ? index : 0);
      }
    const roughnessMicroM =
        settings.secondaryRoughnessMicroM === undefined
          ? Number(series.roughnessMicroM) || 1.5
          : n('secondaryRoughnessMicroM'),
      roughness = roughnessMicroM * 1e-6,
      fittings = n('fittingsFactor'),
      viscosityMargin = 1 + n('viscosityMarginPercent') / 100;
    const pipeState = (edge, type) => {
      const size = sizes[selected.get(`${edge.id}:${type}`)],
        flow = flowByEdge.get(edge.id),
        props = type === 'suction' ? supplyProps : returnProps,
        d = diOf(size),
        area = (Math.PI * d * d) / 4,
        velocity = flow / (props.densityKgM3 * area),
        re = (props.densityKgM3 * velocity * d) / (props.viscosityPaS * viscosityMargin),
        ff = frictionFactor(re, roughness, d),
        dynamic = 0.5 * props.densityKgM3 * velocity * velocity,
        zeta = Math.max(0, Number(edge.zeta) || 0),
        drop = (((ff * edge._lengthM) / d) * fittings + zeta) * dynamic,
        child = childByEdge.get(edge.id);
      return {
        edgeId: edge.id,
        type,
        sizeId: idOf(size),
        sizeLabel: sizeLabelOf(size),
        diameterMm: size.odMm,
        wallMm: size.wallMm,
        lengthM: edge._lengthM,
        flowKgS: flow,
        flowM3H: (flow / props.densityKgM3) * 3600,
        velocityMS: velocity,
        reynolds: re,
        pressureDropPa: drop,
        pressureDropKPa: drop / 1000,
        pressureGradientPaM: edge._lengthM > 0 ? drop / edge._lengthM : 0,
        powerKW: downKW.get(child),
        manual: manual.get(`${edge.id}:${type}`),
        fluidTemperatureC: type === 'suction' ? supplyC : returnC,
        densityKgM3: props.densityKgM3,
        viscosityPaS: props.viscosityPaS
      };
    };
    const rowByKey = new Map();
    const routeTo = id => {
      const edges = [];
      let current = id;
      while (current !== graph.start.id) {
        const parent = graph.parent.get(current);
        if (!parent) break;
        edges.push(parent.edge);
        current = parent.id;
      }
      return edges;
    };
    let rows = [];
    const refresh = () => {
      rows = graph.edges.flatMap(edge => ['suction', 'liquid'].map(type => pipeState(edge, type)));
      rowByKey.clear();
      for (const row of rows) rowByKey.set(`${row.edgeId}:${row.type}`, row);
    };
    refresh();
    for (let iteration = 0; iteration < 400; iteration++) {
      let changed = false;
      for (const row of rows)
        if (row.velocityMS > maxVelocity * (1 + 1e-9)) {
          const key = `${row.edgeId}:${row.type}`,
            next = selected.get(key) + 1;
          if (!manual.get(key) && next < sizes.length) {
            selected.set(key, next);
            changed = true;
          }
        }
      if (changed) {
        refresh();
        continue;
      }
      const pathDrop = new Map([[graph.start.id, 0]]);
      for (let i = 1; i < graph.order.length; i++) {
        const id = graph.order[i],
          edge = parentEdge.get(id);
        pathDrop.set(
          id,
          pathDrop.get(graph.parent.get(id).id) +
            (rowByKey.get(`${edge.id}:suction`)?.pressureDropPa || 0) +
            (rowByKey.get(`${edge.id}:liquid`)?.pressureDropPa || 0)
        );
      }
      let criticalNode = null;
      for (const node of graph.terminals)
        if (!criticalNode || pathDrop.get(node.id) > pathDrop.get(criticalNode.id)) criticalNode = node;
      const critical = criticalNode && {
        node: criticalNode,
        edges: routeTo(criticalNode.id),
        drop: pathDrop.get(criticalNode.id)
      };
      if (!critical || critical.drop <= pressureLimit * (1 + 1e-9)) break;
      const candidates = critical.edges
        .flatMap(edge => ['suction', 'liquid'].map(type => ({edge, type, row: rowByKey.get(`${edge.id}:${type}`)})))
        .filter(
          item =>
            !manual.get(`${item.edge.id}:${item.type}`) &&
            selected.get(`${item.edge.id}:${item.type}`) < sizes.length - 1
        )
        .sort((a, b) => b.row.pressureDropPa - a.row.pressureDropPa);
      if (!candidates.length) break;
      const item = candidates[0],
        key = `${item.edge.id}:${item.type}`;
      selected.set(key, selected.get(key) + 1);
      refresh();
    }
    const totalCoolingKW = graph.terminals.reduce((sum, node) => sum + Number(node.coolingKW), 0),
      designCoolingKW =
        simultaneity * totalCoolingKW +
        (1 - simultaneity) * Math.max(...graph.terminals.map(node => Number(node.coolingKW))),
      endpoints = graph.terminals.map(node => {
        const edges = routeTo(node.id),
          drop = edges.reduce(
            (sum, edge) =>
              sum +
              (rowByKey.get(`${edge.id}:suction`)?.pressureDropPa || 0) +
              (rowByKey.get(`${edge.id}:liquid`)?.pressureDropPa || 0),
            0
          ),
          massFlow = (Number(node.coolingKW) * 1000) / (meanCp * deltaT);
        return {
          id: node.id,
          name: node.name,
          coolingKW: Number(node.coolingKW),
          flowKgS: massFlow,
          flowM3H: (massFlow / supplyProps.densityKgM3) * 3600,
          pressureDropKPa: drop / 1000,
          edgeIds: edges.map(edge => edge.id)
        };
      });
    const issues = [];
    for (const row of rows)
      if (row.velocityMS > maxVelocity * (1 + 1e-9))
        issues.push({
          type: 'velocity',
          severity: 'critical',
          edgeId: row.edgeId,
          lineType: row.type,
          targetId: childByEdge.get(row.edgeId),
          value: row.velocityMS,
          limit: maxVelocity,
          unit: 'm/s',
          message: `${row.type === 'suction' ? 'Vorlauf' : 'Rücklauf'}: Geschwindigkeit ${exceeded(row.velocityMS, maxVelocity, 2)} m/s überschreitet ${formatNumber(maxVelocity)} m/s.`
        });
    const worst = endpoints.reduce((a, b) => (b.pressureDropKPa > a.pressureDropKPa ? b : a), endpoints[0]);
    for (const end of [...endpoints]
      .filter(item => item.pressureDropKPa > (pressureLimit / 1000) * (1 + 1e-9))
      .sort((a, b) => b.pressureDropKPa - a.pressureDropKPa))
      issues.push({
        type: 'secondary-pressure',
        severity: 'critical',
        targetId: end.id,
        edgeIds: end.edgeIds,
        value: end.pressureDropKPa,
        limit: pressureLimit / 1000,
        unit: 'kPa',
        message: `${end === worst ? 'Ungünstigster Kreis' : 'Kreis'} ${end.name}: ${exceeded(end.pressureDropKPa, pressureLimit / 1000, 1)} kPa überschreiten die Druckverlustgrenze von ${formatNumber(pressureLimit / 1000)} kPa.`
      });
    const totalPipeVolumeM3 = rows.reduce((sum, row) => {
      const size = sizes.find(item => idOf(item) === row.sizeId),
        diameter = diOf(size);
      return sum + ((Math.PI * diameter * diameter) / 4) * row.lengthM;
    }, 0);
    const meanDensity = (supplyProps.densityKgM3 + returnProps.densityKgM3) / 2;
    const productMassInPipesKg = fluidInfo.manufacturer
      ? ((totalPipeVolumeM3 * concentration) / 100) * fluidInfo.concentrateDensityKgM3
      : 0;
    const glycolMassInPipesKg = fluidInfo.manufacturer ? 0 : (totalPipeVolumeM3 * meanDensity * concentration) / 100;
    return {
      valid: issues.length === 0,
      issues,
      rows,
      endpoints,
      fluid: fluidInfo.name,
      mode: 'secondary',
      totalCoolingKW,
      settings: {...settings},
      secondary: {
        fluid,
        productName: fluidInfo.name,
        concentrationPercent: concentration,
        concentrationBasis: fluidInfo.basis,
        concentrationMassPercent: fluidInfo.manufacturer ? null : concentration,
        deltaT,
        supplyC,
        returnC,
        meanCpJKgK: meanCp,
        designCoolingKW,
        totalMassFlowKgS: (designCoolingKW * 1000) / (meanCp * deltaT),
        totalVolumeFlowM3H: ((designCoolingKW * 1000) / (meanCp * deltaT) / supplyProps.densityKgM3) * 3600,
        totalPipeVolumeL: totalPipeVolumeM3 * 1000,
        glycolMassInPipesKg,
        productMassInPipesKg,
        freezeTemperatureC: freezeC,
        pressureDropLimitKPa: pressureLimit / 1000,
        worstCircuitPressureDropKPa: worst?.pressureDropKPa || 0,
        pipeSeries: series.label,
        fluidSource: supplyProps.source
      }
    };
  }
  function calculate(project, calibration, settings, data, catalog) {
    if (settings?.mode === 'secondary') return calculateSecondary(project, calibration, settings, data, catalog);
    const graph = analyze(project, calibration),
      f = settings.fluid;
    if (!fluids.has(f)) fail('Kältemittel nicht unterstützt.');
    const n = key => setting(settings, key);
    const simultaneity = n('simultaneity'),
      te = n('evaporationC'),
      tc = n('condensationC'),
      sh = n('superheatK'),
      sc = n('subcoolingK');
    const limS = n('suctionLimitK'),
      limL = n('liquidLimitK'),
      vmax = n('maxVelocityMS'),
      vmin = n('minVelocityMS'),
      ps = n('designPressureBar'),
      rough = n('roughnessMicroM') * 1e-6,
      fittings = n('fittingsFactor'),
      margin = 1 + n('viscosityMarginPercent') / 100;
    // Nur die im Verdampfer aufgenommene Überhitzung ist Nutzkälte. Ohne Angabe gilt wie bisher die gesamte.
    const useful = usesUsefulSuperheat(settings)
      ? setting(settings, 'usefulSuperheatK', ['Nutzüberhitzung am Verdampfer', 0.1, sh])
      : sh;
    if (f === 'R744' && tc + 273.15 >= 304.1282) fail('Transkritisches R744 wird in dieser Version nicht ausgelegt.');
    const partLoadPercent = usesPartLoad(settings) ? setting(settings, 'minPartLoadPercent', PART_LOAD_FIELD) : null;
    const sourceData = data;
    data = root.RohrnetzFastData?.create(data, settings) || data;
    const rootP = data.saturationAtTemperature(f, te + 273.15).dewPressurePa,
      liquidP = data.saturationAtTemperature(f, tc + 273.15).bubblePressurePa,
      liquidT = tc + 273.15 - sc;
    const liquidPhaseLimit = data.saturationAtTemperature(f, liquidT).bubblePressurePa;
    // PT-Stoffwerte sind am exakten Sättigungsdruck nicht eindeutig (Flüssigkeit/Dampf).
    const liquidPhaseGuard = liquidPhaseLimit * (1 + 1e-5);
    const series = catalog.series.find(s => s.id === (f === 'R744' ? 'k65-inch-120bar' : 'cuprofrio-metric'));
    if (!series) fail('Für diesen Kältemittelkreis fehlt ein Rohrkatalog.');
    const sizes = series.sizes
      .filter(s => (s.catalogBar ?? 120) >= ps + 1.01325 && diOf(s) > 0)
      .sort((a, b) => diOf(a) - diOf(b));
    if (!sizes.length) fail('Keine Rohrgröße erfüllt den Auslegungsdruck.');
    const parentEdge = new Map(),
      children = new Map(graph.nodes.map(x => [x.id, []]));
    for (let i = 1; i < graph.order.length; i++) {
      const id = graph.order[i],
        p = graph.parent.get(id),
        edge = p.edge;
      parentEdge.set(id, edge);
      children.get(p.id).push(id);
    }
    const down = new Map();
    for (let i = graph.order.length - 1; i >= 0; i--) {
      const id = graph.order[i],
        node = graph.byId.get(id);
      let q = node.type === 'endpoint' ? Number(node.coolingKW) * 1000 : 0;
      for (const c of children.get(id)) q += down.get(c);
      down.set(id, q);
    }
    const edges = graph.edges,
      selected = new Map(),
      terminalsByEdge = new Map(edges.map(e => [e.id, []]));
    for (const end of graph.terminals) for (const edgeId of pathTo(end.id)) terminalsByEdge.get(edgeId).push(end.id);
    for (const e of edges)
      for (const type of ['suction', 'liquid'])
        selected.set(
          `${e.id}:${type}`,
          e.thermal?.[type]?.mode === 'manual'
            ? sizes.find(s => idOf(s) === e.thermal[type].sizeId) ||
                fail(`${e.label || 'Leitung'}: manuelle Rohrgröße ist für den Auslegungsdruck nicht verfügbar.`)
            : sizes[0]
        );
    const h0v = data.state(f, 'H', 'P', rootP, 'T', data.saturationAtPressure(f, rootP).dewK + useful),
      h0l = data.state(f, 'H', 'P', liquidP, 'T', liquidT),
      baseLift = h0v - h0l;
    if (!(baseLift > 0)) fail('Verdampfer-Enthalpiedifferenz ist nicht positiv.');
    const baseGas = data.hydraulicPt(f, rootP, data.saturationAtPressure(f, rootP).dewK + sh),
      maxTerminalFlow = new Map();
    for (let i = graph.order.length - 1; i >= 0; i--) {
      const id = graph.order[i],
        node = graph.byId.get(id);
      let flow = node.type === 'endpoint' ? (Number(node.coolingKW) * 1000) / baseLift : 0;
      for (const c of children.get(id)) flow = Math.max(flow, maxTerminalFlow.get(c));
      maxTerminalFlow.set(id, flow);
    }
    for (const e of edges) {
      const child = graph.order.find(id => parentEdge.get(id)?.id === e.id),
        total = down.get(child) / baseLift,
        maxFlow = simultaneity * total + (1 - simultaneity) * maxTerminalFlow.get(child);
      if (e.thermal?.suction?.mode !== 'manual') {
        const first = sizes.find(size => maxFlow / ((baseGas.densityKgM3 * Math.PI * diOf(size) ** 2) / 4) <= vmax);
        // Reicht keine Größe, beginnt die Rechnung mit der größten und meldet die Überschreitung. Mit der kleinsten
        // liefe der Druck aus dem Gültigkeitsbereich der Stoffwerte.
        selected.set(`${e.id}:suction`, first || sizes.at(-1));
      }
    }
    const hasRiser = edge => Boolean(edge.suctionRiser) && Number(edge.riserLengthM) > 0,
      sizeById = id => sizes.find(size => idOf(size) === id),
      // Doppelte Steigleitungen mit ihren beiden Rohrgrößen. Fehlt eine Größe, rechnet der erste Durchgang die
      // Strecke als einfache Steigleitung; daraus folgen die Größen für den zweiten.
      doubleRisers = new Map(),
      unsizedDoubles = [];
    for (const edge of edges) {
      if (!hasRiser(edge) || !edge.doubleRiser) continue;
      delete edge.riserSizeId;
      if (!edge.riserSmallSizeId || !edge.riserLargeSizeId) {
        unsizedDoubles.push(edge);
        continue;
      }
      const small = sizeById(edge.riserSmallSizeId),
        large = sizeById(edge.riserLargeSizeId);
      if (!small || !large)
        fail(
          `${edge.label || 'Doppelte Steigleitung'}: Rohrgröße der Steigleitung ist für den Auslegungsdruck nicht verfügbar.`
        );
      if (diOf(small) > diOf(large))
        fail(`${edge.label || 'Doppelte Steigleitung'}: Die kleine Steigleitung darf nicht größer als die große sein.`);
      doubleRisers.set(edge.id, {small, large});
    }
    for (const edge of edges)
      if (hasRiser(edge) && (edge.riserSizeId || doubleRisers.has(edge.id))) {
        const riser = doubleRisers.get(edge.id)?.large || sizeById(edge.riserSizeId);
        if (!riser)
          fail(
            `${edge.label || 'Steigleitung'}: Rohrgröße der Steigleitung ist für den Auslegungsdruck nicht verfügbar.`
          );
        const key = `${edge.id}:suction`;
        if (diOf(selected.get(key)) < diOf(riser)) {
          if (edge.thermal?.suction?.mode === 'manual')
            fail(`${edge.label || 'Steigleitung'}: Steigleitung darf nicht größer als das Saugrohr sein.`);
          selected.set(key, riser);
        }
      }
    const flowsFor = target => {
      const q = new Map();
      for (let i = graph.order.length - 1; i >= 0; i--) {
        const id = graph.order[i],
          nd = graph.byId.get(id);
        let watts = nd.type === 'endpoint' ? Number(nd.coolingKW) * 1000 * (id === target ? 1 : simultaneity) : 0;
        for (const c of children.get(id)) watts += q.get(c) * baseLift;
        q.set(id, watts / baseLift);
      }
      return q;
    };
    function fluidProps(type, p) {
      try {
        const sat = data.saturationAtPressure(f, p);
        if (type === 'suction') return data.hydraulicPt(f, p, sat.dewK + sh);
        return data.hydraulicPt(f, p, liquidT);
      } catch (error) {
        throw new Error(`${error.message} (${type}, ${Number(p).toPrecision(5)} Pa)`);
      }
    }
    // smallOnly: Der Ölsiphon verschließt die große Leitung einer doppelten Steigleitung, nur die kleine ist offen.
    function segment(edge, type, flow, p, size, withHeight = true, smallOnly = false) {
      if (flow <= 0) return {drop: 0, v: 0, vMin: 0, pOut: p, props: fluidProps(type, p)};
      const riserLength = type === 'suction' && edge.suctionRiser ? Number(edge.riserLengthM) || 0 : 0,
        len = edge._lengthM + riserLength,
        zeta = Number(edge.zeta) || 0;
      const double = riserLength > 0 ? doubleRisers.get(edge.id) : null,
        riserSize =
          double?.small || (edge.riserSizeId ? sizes.find(candidate => idOf(candidate) === edge.riserSizeId) : size);
      if (riserLength > 0 && !riserSize)
        fail(
          `${edge.label || 'Steigleitung'}: Rohrgröße der Steigleitung ist für den Auslegungsdruck nicht verfügbar.`
        );
      const parts =
        riserLength > 0
          ? [
              {length: riserLength, size: riserSize, second: smallOnly ? null : double?.large, riser: true},
              ...(edge._lengthM > 0 ? [{length: edge._lengthM, size, riser: false}] : [])
            ]
          : [{length: len, size, riser: false}];
      let pressure = p,
        drop = 0,
        vmaxSeen = 0,
        vminSeen = Infinity,
        mainVMax = 0,
        riserVMin = Infinity,
        riserVMax = 0,
        riserSmallVMin = Infinity,
        riserSmallVMax = 0,
        riserLargeVMin = Infinity,
        riserLargeVMax = 0,
        latest,
        phaseRisk = false;
      for (const part of parts) {
        const steps = type === 'suction' ? 8 : 4,
          share = len > 0 ? part.length / len : 1;
        for (let j = 0; j < steps; j++) {
          latest = fluidProps(type, pressure);
          const rho = latest.densityKgM3,
            mu = latest.viscosityPaS * margin;
          if (!(rho > 0 && mu > 0)) fail('Ungültige Stoffwerte im Rohrabschnitt.');
          const loss = (partFlow, d) => {
            const area = (Math.PI * d * d) / 4,
              velocity = partFlow / (rho * area),
              re = (rho * velocity * d) / mu,
              ff = frictionFactor(re, rough, d),
              dynamic = 0.5 * rho * velocity * velocity;
            return {
              velocity,
              friction: (((ff * part.length) / steps / d) * fittings + (zeta * share) / steps) * dynamic
            };
          };
          const d = diOf(part.size),
            d2 = part.second && diOf(part.second),
            smallShare = d2
              ? splitParallelFlow(
                  m => loss(m, d).friction,
                  m => loss(m, d2).friction,
                  flow
                )
              : 1,
            {velocity, friction} = loss(flow * smallShare, d),
            secondVelocity = d2 ? loss(flow * (1 - smallShare), d2).velocity : velocity;
          const dz = withHeight ? ((Number(edge.thermal?.[type]?.deltaZ) || 0) * share) / steps : 0;
          const dp = friction + rho * G * dz;
          drop += dp;
          vmaxSeen = Math.max(vmaxSeen, velocity, secondVelocity);
          vminSeen = Math.min(vminSeen, velocity, secondVelocity);
          if (part.riser) {
            riserVMin = Math.min(riserVMin, velocity, secondVelocity);
            riserVMax = Math.max(riserVMax, velocity, secondVelocity);
            riserSmallVMin = Math.min(riserSmallVMin, velocity);
            riserSmallVMax = Math.max(riserSmallVMax, velocity);
            if (d2) {
              riserLargeVMin = Math.min(riserLargeVMin, secondVelocity);
              riserLargeVMax = Math.max(riserLargeVMax, secondVelocity);
            }
          } else mainVMax = Math.max(mainVMax, velocity);
          const nextPressure = pressure - dp;
          if (type === 'liquid' && nextPressure <= liquidPhaseGuard) {
            pressure = liquidPhaseGuard;
            phaseRisk = true;
            break;
          }
          if (nextPressure <= 1000) {
            pressure = 1000;
            phaseRisk = true;
            break;
          }
          pressure = nextPressure;
        }
        if (phaseRisk) break;
      }
      return {
        drop,
        v: vmaxSeen,
        vMin: vminSeen,
        mainVMax,
        riserVMin,
        riserVMax,
        riserSmallVMin,
        riserSmallVMax,
        riserLargeVMin,
        riserLargeVMax,
        smallOnly: Boolean(double) && smallOnly,
        pOut: pressure,
        props: latest,
        phaseRisk
      };
    }
    const scenarios = [];
    // Bei Gleichzeitigkeit 1 sind alle Endpunkt-Lastfälle hydraulisch identisch; der Netzzustand
    // wird dann einmal gelöst und je Endpunkt ausgewertet.
    const sharedLoadCase = simultaneity === 1;
    // Im Lastfall mit dem größten Durchfluss sind beide Leitungen einer doppelten Steigleitung offen. In kleineren
    // Lastfällen bleibt die große nur offen, wenn beide die Mindestgeschwindigkeit erreichen; sonst läuft ihr
    // Ölsiphon voll und die kleine führt das Gas allein. Umgeschaltet wird nur in diese Richtung.
    const largestLoadKW = new Map(
      [...doubleRisers.keys()].map(id => [
        id,
        Math.max(...terminalsByEdge.get(id).map(end => Number(graph.byId.get(end).coolingKW)))
      ])
    );
    const isFullLoad = (edgeId, target) =>
      sharedLoadCase ||
      (terminalsByEdge.get(edgeId).includes(target) &&
        Number(graph.byId.get(target).coolingKW) >= largestLoadKW.get(edgeId));
    function solveNetwork(target) {
      const closed = new Set();
      for (;;) {
        const state = solveLoadCase(target, closed),
          slow = [...doubleRisers.keys()].filter(
            id =>
              !closed.has(id) &&
              !isFullLoad(id, target) &&
              state.lineResults.get(`${id}:suction`)?.riserVMin < vmin - 1e-6
          );
        if (!slow.length) return state;
        for (const id of slow) closed.add(id);
      }
    }
    function solveLoadCase(target, closed) {
      let massByNode = flowsFor(target),
        suctionP = new Map([[graph.start.id, rootP]]),
        liquidPByNode = new Map([[graph.start.id, liquidP]]),
        lineResults = new Map(),
        converged = false;
      for (let iteration = 0; iteration < 12; iteration++) {
        for (let i = graph.order.length - 1; i >= 0; i--) {
          const id = graph.order[i],
            node = graph.byId.get(id);
          if (node.type !== 'endpoint')
            massByNode.set(
              id,
              children.get(id).reduce((sum, c) => sum + massByNode.get(c), 0)
            );
        }
        const liquidPByNode = new Map([[graph.start.id, liquidP]]),
          suc = new Map([[graph.start.id, rootP]]),
          line = new Map();
        for (let i = 1; i < graph.order.length; i++) {
          const id = graph.order[i],
            edge = parentEdge.get(id),
            pid = graph.parent.get(id).id,
            flow = massByNode.get(id),
            size = selected.get(`${edge.id}:liquid`),
            p = liquidPByNode.get(pid);
          const r = segment(edge, 'liquid', flow, p, size);
          liquidPByNode.set(id, r.pOut);
          line.set(`${edge.id}:liquid`, {...r, flow, pIn: p});
        }
        for (let i = 1; i < graph.order.length; i++) {
          const id = graph.order[i],
            edge = parentEdge.get(id),
            pid = graph.parent.get(id).id,
            flow = massByNode.get(id),
            size = selected.get(`${edge.id}:suction`),
            out = suc.get(pid);
          let pin = Math.max(1001, out * 1.001),
            r;
          for (let j = 0; j < 18; j++) {
            r = segment(edge, 'suction', flow, pin, size, true, closed.has(edge.id));
            const residual = pin - r.drop - out;
            if (Math.abs(residual) < Math.max(0.5, pin * 1e-8)) break;
            pin = Math.max(1001, pin - residual * 0.75);
          }
          r = segment(edge, 'suction', flow, pin, size, true, closed.has(edge.id));
          if (Math.abs(pin - r.drop - out) > Math.max(5, pin * 1e-5))
            fail(`${edge.label || 'Saugleitung'}: Druckrückrechnung konvergiert nicht.`);
          suc.set(id, pin);
          line.set(`${edge.id}:suction`, {...r, flow, pIn: pin, pOut: out});
        }
        let diff = 0;
        for (const end of graph.terminals) {
          const pS = suc.get(end.id),
            pL = liquidPByNode.get(end.id);
          let hs, hl;
          try {
            hs = data.state(f, 'H', 'P', pS, 'T', data.saturationAtPressure(f, pS).dewK + useful);
            hl = data.state(f, 'H', 'P', pL, 'T', liquidT);
          } catch (error) {
            fail(`${end.name}: Stoffwerte am Endpunkt konnten nicht bestimmt werden: ${error.message}`);
          }
          const lift = hs - hl;
          if (!(lift > 0)) fail(`${end.name}: Enthalpiedifferenz nicht positiv.`);
          const next = ((Number(end.coolingKW) * 1000) / lift) * (end.id === target ? 1 : simultaneity);
          diff = Math.max(diff, Math.abs(next - massByNode.get(end.id)) / Math.max(next, 1e-12));
          massByNode.set(end.id, next);
        }
        suctionP = suc;
        lineResults = line;
        if (diff < 1e-5) {
          converged = true;
          break;
        }
      }
      if (!converged) fail(`${graph.byId.get(target).name}: Massenstrom und Druckzustand konvergieren nicht.`);
      const liquidEnd = new Map([[graph.start.id, liquidP]]);
      for (let i = 1; i < graph.order.length; i++) {
        const id = graph.order[i],
          edge = parentEdge.get(id),
          pid = graph.parent.get(id).id,
          pIn = liquidEnd.get(pid),
          r = segment(edge, 'liquid', massByNode.get(id), pIn, selected.get(`${edge.id}:liquid`));
        liquidEnd.set(id, r.pOut);
        lineResults.set(`${edge.id}:liquid`, {...r, flow: massByNode.get(id), pIn});
      }
      for (let i = 1; i < graph.order.length; i++) {
        const id = graph.order[i],
          edge = parentEdge.get(id),
          pid = graph.parent.get(id).id,
          out = suctionP.get(pid),
          flow = massByNode.get(id);
        let pin = Math.max(1001, out + 100),
          r;
        for (let j = 0; j < 25; j++) {
          r = segment(edge, 'suction', flow, pin, selected.get(`${edge.id}:suction`), true, closed.has(edge.id));
          const err = pin - r.drop - out;
          if (Math.abs(err) < Math.max(0.5, pin * 1e-8)) break;
          pin = Math.max(1001, pin - err * 0.7);
        }
        r = segment(edge, 'suction', flow, pin, selected.get(`${edge.id}:suction`), true, closed.has(edge.id));
        if (Math.abs(pin - r.drop - out) > Math.max(5, pin * 1e-5))
          fail(`${edge.label || 'Saugleitung'}: Druckrückrechnung konvergiert nicht.`);
        suctionP.set(id, pin);
        lineResults.set(`${edge.id}:suction`, {...r, flow, pIn: pin, pOut: out});
      }
      return {lineResults, massByNode, suctionP, liquidEnd};
    }
    function endpointScenario(target, {lineResults, massByNode, suctionP, liquidEnd}) {
      const endpoint = graph.byId.get(target),
        psEnd = suctionP.get(target),
        plEnd = liquidEnd.get(target),
        sK = data.saturationAtPressure(f, psEnd).dewK - data.saturationAtPressure(f, rootP).dewK,
        lK = data.saturationAtPressure(f, liquidP).bubbleK - data.saturationAtPressure(f, plEnd).bubbleK;
      const phaseRisk = pathTo(target).some(id => lineResults.get(`${id}:liquid`)?.phaseRisk);
      const remaining = phaseRisk ? 0 : data.saturationAtPressure(f, plEnd).bubbleK - liquidT;
      return {
        targetId: target,
        name: endpoint.name,
        evaporationC: data.saturationAtPressure(f, psEnd).dewK - 273.15,
        coolingKW: Number(endpoint.coolingKW) || 0,
        suctionK: sK,
        liquidK: lK,
        remainingSubcoolingK: remaining,
        suctionPressurePa: psEnd,
        liquidPressurePa: plEnd,
        lineResults,
        massByNode,
        suctionP,
        liquidEnd
      };
    }
    // Deterministic upgrade loop: grow the pipe with the greatest weighted reduction on the
    // path of the worst endpoint issue. Endpoint cases are re-solved lazily: after an upgrade
    // the previous issue values of the other cases serve as upper bounds (larger pipes do not
    // increase losses), and a case is re-solved only when it would decide the next step.
    const manual = new Set(
      edges.flatMap(e => ['suction', 'liquid'].filter(t => e.thermal?.[t]?.mode === 'manual').map(t => `${e.id}:${t}`))
    );
    const edgeById = new Map(edges.map(e => [e.id, e])),
      edgeOfKey = key => key.slice(0, key.lastIndexOf(':'));
    const lineKeys = edges.flatMap(e => ['suction', 'liquid'].map(t => `${e.id}:${t}`));
    // Flüssigkeitsweg einer Kühlstelle mit frei wählbaren Größen, mit oder ohne Höhenanteil.
    function liquidPath(s, sizeFor, withHeight) {
      const drops = new Map();
      let pressure = liquidP,
        phase = false,
        lossPa = 0;
      for (const nodeId of nodesTo(s.targetId)) {
        const edge = parentEdge.get(nodeId),
          key = `${edge.id}:liquid`,
          r = segment(edge, 'liquid', s.massByNode.get(nodeId), pressure, sizeFor(key), withHeight);
        drops.set(key, r.drop);
        lossPa += r.drop;
        pressure = r.pOut;
        phase = phase || r.phaseRisk;
      }
      const limited = Math.max(liquidPhaseGuard, liquidP - lossPa);
      return {
        drops,
        phase,
        lossK: data.saturationAtPressure(f, liquidP).bubbleK - data.saturationAtPressure(f, limited).bubbleK
      };
    }
    // Der Höhenanteil hängt nicht vom Durchmesser ab. Reicht selbst die größte Rohrreihe nicht aus,
    // wird die Leitung nur noch nach ihrem Reibungsanteil ausgelegt und der Verstoß gemeldet.
    const heightLimited = new Map();
    function isHeightLimited(s) {
      if (!heightLimited.has(s.targetId)) {
        const rises = pathTo(s.targetId).some(id => Number(edgeById.get(id).thermal?.liquid?.deltaZ) > 0);
        const best = rises && liquidPath(s, key => (manual.has(key) ? selected.get(key) : sizes.at(-1)), true);
        heightLimited.set(s.targetId, Boolean(best && (best.phase || best.lossK > limL)));
      }
      return heightLimited.get(s.targetId);
    }
    function scenarioIssues(s, index) {
      const out = [],
        path = new Set(pathTo(s.targetId));
      if (s.suctionK > limS)
        out.push({
          type: 'suction',
          target: s.targetId,
          excess: s.suctionK / limS - 1,
          path,
          scenario: s,
          group: 0,
          index,
          local: 0
        });
      if (s.liquidK > limL || s.remainingSubcoolingK <= 0) {
        const friction = isHeightLimited(s) ? liquidPath(s, key => selected.get(key), false) : null;
        if (!friction || friction.phase || friction.lossK > limL)
          out.push({
            type: 'liquid',
            target: s.targetId,
            excess: friction
              ? Math.max(friction.lossK / limL - 1, friction.phase ? 1 : 0)
              : Math.max(s.liquidK / limL - 1, s.remainingSubcoolingK <= 0 ? 1 : 0),
            drops: friction?.drops,
            path,
            scenario: s,
            group: 0,
            index,
            local: 1
          });
      }
      for (const issue of out) {
        if (issue.type !== 'suction') continue;
        let worst = 0;
        for (const edgeId of path) worst = Math.max(worst, s.lineResults.get(`${edgeId}:suction`)?.v || 0);
        if (worst > vmax) issue.excess = Math.max(issue.excess, worst / vmax - 1);
      }
      // velocity limits are checked on each full-load target scenario.
      let local = 0;
      for (const [key, r] of s.lineResults) {
        if (!key.endsWith(':suction')) continue;
        const edgeId = edgeOfKey(key),
          velocity = edgeById.get(edgeId)?.riserSizeId || doubleRisers.has(edgeId) ? r.mainVMax : r.v;
        if (!(velocity > vmax)) continue;
        const affected = terminalsByEdge.get(edgeId)?.filter(id => s.massByNode.get(id) > 0) || [];
        if (affected.length)
          out.push({
            type: 'suction',
            target: affected[0],
            excess: velocity / vmax - 1,
            path: new Set([edgeId]),
            scenario: s,
            group: 1,
            index,
            local: local++
          });
      }
      return out;
    }
    const terminalCount = graph.terminals.length,
      current = new Array(terminalCount),
      stale = new Array(terminalCount).fill(true),
      issuesByScenario = Array.from({length: terminalCount}, () => []);
    function refresh(index) {
      if (sharedLoadCase) {
        const state = solveNetwork(graph.terminals[0].id);
        graph.terminals.forEach((end, i) => {
          current[i] = endpointScenario(end.id, state);
          issuesByScenario[i] = scenarioIssues(current[i], i);
          stale[i] = false;
        });
        return;
      }
      current[index] = endpointScenario(graph.terminals[index].id, solveNetwork(graph.terminals[index].id));
      issuesByScenario[index] = scenarioIssues(current[index], index);
      stale[index] = false;
    }
    const refreshAll = () => {
      for (let i = 0; i < terminalCount; i++) if (stale[i]) refresh(i);
    };
    // Same order as a stable sort by descending excess over all cases.
    const ranksBefore = (a, b) =>
      a.excess > b.excess ||
      (a.excess === b.excess && (a.group - b.group || a.index - b.index || a.local - b.local) < 0);
    // Bound the upgrade search by all possible catalog transitions in the network.
    const maxUpgradePasses = Math.max(1, edges.length * 2 * (sizes.length - 1));
    refreshAll();
    for (let pass = 0; pass < maxUpgradePasses; pass++) {
      let worstIssue;
      for (;;) {
        worstIssue = null;
        for (const list of issuesByScenario)
          for (const issue of list) if (!worstIssue || ranksBefore(issue, worstIssue)) worstIssue = issue;
        if (!worstIssue) {
          if (stale.some(Boolean)) {
            refreshAll();
            continue;
          }
          break;
        }
        if (stale[worstIssue.index]) {
          refresh(worstIssue.index);
          continue;
        }
        break;
      }
      if (!worstIssue) break;
      let best = null;
      for (const key of lineKeys) {
        if (!key.endsWith(worstIssue.type) || !worstIssue.path.has(edgeOfKey(key)) || manual.has(key)) continue;
        const current = selected.get(key),
          ix = sizes.indexOf(current);
        if (ix < 0 || ix >= sizes.length - 1) continue;
        const drop = worstIssue.drops?.get(key) ?? worstIssue.scenario.lineResults.get(key)?.drop ?? 0;
        const length = edgeById.get(edgeOfKey(key))._lengthM || 1;
        const score = drop / Math.max(length, 0.1) / (diOf(sizes[ix + 1]) ** 2 / diOf(current) ** 2 - 1);
        if (!best || score > best.score) best = {key, score, ix};
      }
      if (!best) break;
      const factor = Math.max(1.05, Math.pow(1 + worstIssue.excess, 0.2)),
        targetDiameter = diOf(sizes[best.ix]) * factor;
      let targetIndex = best.ix + 1;
      while (targetIndex < sizes.length - 1 && diOf(sizes[targetIndex]) < targetDiameter) targetIndex++;
      selected.set(best.key, sizes[targetIndex]);
      stale.fill(true);
    }
    refreshAll();
    const finalScenarios = current;
    if (unsizedDoubles.length) {
      const picks = new Map(unsizedDoubles.map(edge => [edge.id, doubleRiserSizes(edge)]));
      return calculate(
        {
          ...project,
          edges: project.edges.map(edge => (picks.has(edge.id) ? {...edge, ...picks.get(edge.id)} : edge))
        },
        calibration,
        settings,
        sourceData,
        catalog
      );
    }
    // Teillast einer Steigleitung. Kühlstellen laufen immer mit 100 %, deshalb gibt es sie nur auf gemeinsamen
    // Strecken: die kleinste Kühlstelle allein. Die Vorgabe ist die kleinste Leistung des Verbunds, bezogen auf alle
    // Kühlstellen und unabhängig von der Gleichzeitigkeit. Sie gilt am Hauptstrang immer und begrenzt die Teillast
    // der Zwischenstränge nach unten. Ist dort weniger angeschlossen, läuft der Strang immer voll (full).
    function partLoadOf(edge) {
      const behind = terminalsByEdge.get(edge.id).map(id => finalScenarios.find(s => s.targetId === id));
      if (behind.length < 2) return null;
      const ownFlow = s => s.massByNode.get(s.targetId),
        flowOf = s => s.lineResults.get(`${edge.id}:suction`).flow,
        smallest = behind.reduce((a, b) => (b.coolingKW < a.coolingKW ? b : a)),
        inletPa = smallest.lineResults.get(`${edge.id}:suction`).pIn,
        alone = {
          flow: ownFlow(smallest),
          kW: smallest.coolingKW,
          inletPa,
          targetId: smallest.targetId,
          cause: `Läuft nur ${smallest.name},`
        };
      if (partLoadPercent === null) return alone;
      const share = partLoadPercent / 100,
        plantFlow = share * finalScenarios.reduce((sum, s) => sum + ownFlow(s), 0),
        kW = share * finalScenarios.reduce((sum, s) => sum + s.coolingKW, 0),
        fullFlow = Math.max(...behind.map(flowOf));
      if (behind.length < finalScenarios.length && alone.kW >= kW) return alone;
      // Massenströme stimmen nur bis zur Konvergenzgrenze der Netzrechnung überein.
      if (plantFlow >= fullFlow * (1 - 1e-4)) return {flow: fullFlow, inletPa, full: true};
      return {
        flow: plantFlow,
        kW,
        inletPa,
        cause: `Bei minimaler Teillast von ${formatNumber(partLoadPercent)} % (${fixed(kW, 1)} kW)`
      };
    }
    const riserLoads = new Map(edges.filter(hasRiser).map(edge => [edge.id, partLoadOf(edge)])),
      // Lastfälle unterhalb der kleinsten Verbundleistung kommen in der Steigleitung nicht vor.
      belowPlantMinimum = (edgeId, r) =>
        partLoadPercent !== null && r.flow < (riserLoads.get(edgeId)?.flow ?? 0) * (1 - 1e-4);
    // Volllast und Teillast der Strecke, bewertet mit der Gasdichte am Eintritt. Ohne vorgegebene Teillast und ohne
    // kleineren Einzelbetrieb nimmt nur dieser Vorschlag die halbe Volllast als Teillast an.
    function doubleRiserSizes(edge) {
      const key = `${edge.id}:suction`,
        behind = finalScenarios.filter(s => terminalsByEdge.get(edge.id).includes(s.targetId)),
        full = behind.reduce((a, b) => (b.lineResults.get(key).flow > a.lineResults.get(key).flow ? b : a)),
        line = full.lineResults.get(key),
        load = partLoadOf(edge),
        partFlow =
          partLoadPercent !== null && load && !load.full ? load.flow : Math.min(load?.flow ?? Infinity, line.flow / 2),
        props = fluidProps('suction', line.pIn),
        rho = props.densityKgM3,
        mu = props.viscosityPaS * margin,
        length = Number(edge.riserLengthM),
        // Am Austritt ist das Gas am dünnsten und damit am schnellsten.
        rhoOut = fluidProps('suction', line.pOut).densityKgM3,
        velocityOf = (flow, d, density = rho) => flow / ((density * Math.PI * d * d) / 4),
        friction = (flow, d) => {
          const velocity = velocityOf(flow, d);
          return ((frictionFactor((rho * velocity * d) / mu, rough, d) * length) / d) * velocity * velocity;
        },
        shareOf = (a, b) =>
          splitParallelFlow(
            m => friction(m, diOf(a)),
            m => friction(m, diOf(b)),
            line.flow
          );
      const {small, large} = pickDoubleRiser({
        sizes,
        mainSize: selected.get(key),
        smallSize: sizeById(edge.riserSmallSizeId),
        largeSize: sizeById(edge.riserLargeSizeId),
        fullFlowM3S: line.flow / rho,
        partFlowM3S: partFlow / rho,
        minVelocityMS: vmin,
        slowest: (a, b) => {
          const share = shareOf(a, b);
          return Math.min(velocityOf(line.flow * share, diOf(a)), velocityOf(line.flow * (1 - share), diOf(b)));
        },
        withinMaximum: (a, b) => {
          const share = shareOf(a, b);
          return (
            Math.max(
              velocityOf(partFlow, diOf(a), rhoOut),
              velocityOf(line.flow * share, diOf(a), rhoOut),
              velocityOf(line.flow * (1 - share), diOf(b), rhoOut)
            ) <= vmax
          );
        }
      });
      return {riserSmallSizeId: idOf(small), riserLargeSizeId: idOf(large)};
    }
    const issues = [],
      velocityByEdge = new Map(),
      riserMinimumByEdge = new Map(),
      riserMaximumByEdge = new Map();
    const directEdgeIds = (s, type, limit) =>
      pathTo(s.targetId).filter(id => {
        const r = s.lineResults.get(`${id}:${type}`);
        return (
          r &&
          Math.abs(
            data.saturationAtPressure(f, r.pIn)[type === 'liquid' ? 'bubbleK' : 'dewK'] -
              data.saturationAtPressure(f, r.pOut)[type === 'liquid' ? 'bubbleK' : 'dewK']
          ) >
            limit + 1e-6
        );
      });
    for (const s of finalScenarios) {
      const targetPath = new Set(pathTo(s.targetId));
      if (s.suctionK > limS + 1e-6)
        issues.push({
          targetId: s.targetId,
          type: 'suction',
          severity: 'critical',
          edgeIds: directEdgeIds(s, 'suction', limS),
          value: s.suctionK,
          limit: limS,
          unit: 'K',
          message: `${s.name}: Druckverlust SL ${exceeded(s.suctionK, limS, 2)} K überschreitet ${formatNumber(limS)} K.`
        });
      const byHeight = (s.liquidK > limL + 1e-6 || s.remainingSubcoolingK <= 0) && isHeightLimited(s),
        heightHint = byHeight
          ? ' Ursache ist der Höhenunterschied; größere Rohre helfen nicht. Höhe, Unterkühlung und Grenzwert prüfen.'
          : '';
      if (s.liquidK > limL + 1e-6)
        issues.push({
          targetId: s.targetId,
          type: 'liquid',
          severity: 'critical',
          cause: byHeight ? 'height' : undefined,
          edgeIds: directEdgeIds(s, 'liquid', limL),
          value: s.liquidK,
          limit: limL,
          unit: 'K',
          message: `${s.name}: Druckverlust FL ${exceeded(s.liquidK, limL, 2)} K überschreitet ${formatNumber(limL)} K.${heightHint}`
        });
      if (s.remainingSubcoolingK <= 0)
        issues.push({
          targetId: s.targetId,
          type: 'phase',
          severity: 'critical',
          cause: byHeight ? 'height' : undefined,
          edgeIds: pathTo(s.targetId).filter(id => s.lineResults.get(`${id}:liquid`)?.phaseRisk),
          message: `${s.name}: Flüssigkeit erreicht die Phasengrenze.${heightHint}`
        });
      for (const [key, r] of s.lineResults) {
        if (!key.endsWith(':suction')) continue;
        const edgeId = edgeOfKey(key),
          // Rohrstrecke und Steigleitung haben eigene Rohrgrößen und werden getrennt bewertet.
          velocity = hasRiser(edgeById.get(edgeId)) ? r.mainVMax : r.v;
        if (velocity > vmax + 1e-6) {
          const current = velocityByEdge.get(edgeId) || {velocity: 0, targetIds: new Set()};
          current.velocity = Math.max(current.velocity, velocity);
          if (targetPath.has(edgeId)) current.targetIds.add(s.targetId);
          velocityByEdge.set(edgeId, current);
        }
        if (!hasRiser(edgeById.get(edgeId)) || belowPlantMinimum(edgeId, r)) continue;
        if (r.riserVMax > (riserMaximumByEdge.get(edgeId)?.velocity ?? vmax + 1e-6))
          riserMaximumByEdge.set(edgeId, {velocity: r.riserVMax, smallOnly: r.smallOnly});
        if (targetPath.has(edgeId) && r.riserVMin < (riserMinimumByEdge.get(edgeId)?.velocity ?? vmin - 1e-6))
          riserMinimumByEdge.set(edgeId, {velocity: r.riserVMin, smallOnly: r.smallOnly});
      }
    }
    // Eine zu langsame oder zu schnelle Steigleitung ist ein Mangel der Rohrstrecke, nicht der Kühlstellen dahinter:
    // je Strecke eine Meldung mit dem ungünstigsten Wert aller Lastfälle. detail ist die Kurzform ohne Namen.
    const nodeName = id => graph.byId.get(id)?.name || id,
      // Sauggas strömt von der Kühlstelle zum Start; so heißen die Strecken auch in den Listen.
      edgeLabel = edge => {
        const child = parentEdge.get(edge.from) === edge ? edge.from : edge.to;
        return edge.label || `${nodeName(child)} ↔ ${nodeName(child === edge.from ? edge.to : edge.from)}`;
      },
      riserName = (edge, smallOnly) =>
        doubleRisers.has(edge.id)
          ? `Doppelte Steigleitung ${edgeLabel(edge)} (${smallOnly ? 'nur kleine Leitung offen' : 'beide Leitungen offen'})`
          : `Steigleitung ${edgeLabel(edge)}`,
      fullLoad = simultaneity === 1 ? 'Volllast' : 'Auslegung',
      belowMinimum = velocity => `${undercut(velocity, vmin, 1)} m/s, unter ${formatNumber(vmin)} m/s`,
      aboveMaximum = velocity => `${exceeded(velocity, vmax, 1)} m/s, über ${formatNumber(vmax)} m/s`;
    for (const [edgeId, {velocity, smallOnly}] of riserMinimumByEdge) {
      const critical = velocity < 5 - 1e-6;
      issues.push({
        edgeId,
        type: 'oil-return',
        severity: critical ? 'critical' : 'check',
        value: velocity,
        limit: vmin,
        unit: 'm/s',
        detail: `${fullLoad} ${belowMinimum(velocity)}: Ölrückführung ${critical ? 'kritisch' : 'prüfen'}`,
        message: `${riserName(edgeById.get(edgeId), smallOnly)}: ${undercut(velocity, vmin, 1)} m/s – Ölrückführung ${critical ? 'kritisch (unter 5 m/s)' : `prüfen (unter ${formatNumber(vmin)} m/s)`}.`
      });
    }
    for (const [edgeId, {velocity, smallOnly}] of riserMaximumByEdge)
      issues.push({
        edgeId,
        type: 'riser-velocity',
        severity: 'critical',
        value: velocity,
        limit: vmax,
        unit: 'm/s',
        detail: `${fullLoad} ${aboveMaximum(velocity)}`,
        message: `${riserName(edgeById.get(edgeId), smallOnly)}: Sauggasgeschwindigkeit ${exceeded(velocity, vmax, 1)} m/s überschreitet ${formatNumber(vmax)} m/s.`
      });
    for (const [edgeId, {velocity, targetIds}] of velocityByEdge) {
      const edge = edgeById.get(edgeId);
      issues.push({
        edgeId,
        targetIds: [...targetIds],
        type: 'velocity',
        severity: 'critical',
        value: velocity,
        limit: vmax,
        unit: 'm/s',
        message: `${edge.label || `Leitung ${edgeLabel(edge)}`}: Sauggasgeschwindigkeit ${exceeded(velocity, vmax, 1)} m/s überschreitet ${formatNumber(vmax)} m/s.`
      });
    }
    const rows = [];
    for (const edge of edges)
      for (const type of ['suction', 'liquid']) {
        const runs = finalScenarios.map(s => ({s, r: s.lineResults.get(`${edge.id}:${type}`)})).filter(x => x.r);
        const r = runs.reduce((best, x) => (x.r.drop > best.drop ? x.r : best), runs[0]?.r);
        if (!r) continue;
        const size = selected.get(`${edge.id}:${type}`),
          pUp = Math.max(1000, r.pIn),
          pDown = Math.max(1000, r.pOut);
        const double = type === 'suction' ? doubleRisers.get(edge.id) : null,
          slowest = (key, match = () => true) =>
            Math.min(
              ...runs
                .filter(x => pathTo(x.s.targetId).includes(edge.id) && !belowPlantMinimum(edge.id, x.r) && match(x))
                .map(x => x.r[key] ?? Infinity)
            ),
          fastest = (key, match = () => true) =>
            Math.max(...runs.filter(x => !belowPlantMinimum(edge.id, x.r) && match(x)).map(x => x.r[key] ?? 0));
        const saturationKey = type === 'liquid' ? 'bubbleK' : 'dewK',
          dT = Math.abs(
            data.saturationAtPressure(f, pUp)[saturationKey] - data.saturationAtPressure(f, pDown)[saturationKey]
          );
        rows.push({
          edgeId: edge.id,
          type,
          sizeId: idOf(size),
          sizeLabel: sizeLabelOf(size),
          diameterMm: diOf(size) * 1000,
          lengthM: edge._lengthM + (edge.suctionRiser && type === 'suction' ? Number(edge.riserLengthM) || 0 : 0),
          riserLengthM: edge.suctionRiser && type === 'suction' ? Number(edge.riserLengthM) || 0 : 0,
          riserSizeId: edge.suctionRiser && type === 'suction' ? edge.riserSizeId || idOf(size) : null,
          riserVelocityMinMS: type === 'suction' && edge.suctionRiser ? slowest('riserVMin') : null,
          riserVelocityMaxMS: type === 'suction' && hasRiser(edge) ? fastest('riserVMax') : null,
          ...(double
            ? {
                riserDouble: true,
                riserSizeId: idOf(double.small),
                riserLargeSizeId: idOf(double.large),
                riserSmallVelocityMS: slowest('riserSmallVMin', x => !x.r.smallOnly),
                riserSmallVelocityMaxMS: fastest('riserSmallVMax', x => !x.r.smallOnly),
                riserLargeVelocityMS: slowest('riserLargeVMin', x => !x.r.smallOnly),
                riserLargeVelocityMaxMS: fastest('riserLargeVMax', x => !x.r.smallOnly)
              }
            : {}),
          flowKgS: r.flow,
          flowKgH: r.flow * 3600,
          powerKW: (r.flow * baseLift) / 1000,
          evaporationTemperatureC: data.saturationAtPressure(f, r.pIn).dewK - 273.15,
          liquidTemperatureC: liquidT - 273.15,
          // Ohne die Steigleitung: Deren Geschwindigkeiten stehen in den Feldern riserVelocity….
          velocityMS: type === 'suction' && hasRiser(edge) ? r.mainVMax : r.v,
          pressureDropPa: r.drop,
          pressureDropBar: r.drop / 1e5,
          temperatureDropK: dT,
          manual: manual.has(`${edge.id}:${type}`),
          psBar: size.catalogBar ?? 120,
          branchCount: runs.length
        });
      }
    // Teillast je Steigleitung. Ohne Vorgabe ist sie bei einfachen Steigleitungen ein Hinweis außerhalb der
    // eingestellten Lastfälle. Eine vorgegebene Teillast ist ein Auslegungskriterium und zählt zur Bewertung,
    // ebenso jede Teillast einer doppelten Steigleitung, deren Zweck sie ist.
    const notices = [];
    for (const edge of edges) {
      const load = riserLoads.get(edge.id);
      if (!load || load.full) continue;
      const double = doubleRisers.has(edge.id),
        alone = smallOnly =>
          segment(edge, 'suction', load.flow, load.inletPa, selected.get(`${edge.id}:suction`), true, smallOnly),
        row = rows.find(item => item.edgeId === edge.id && item.type === 'suction');
      let r = alone(false);
      if (double) {
        if (r.riserVMin < vmin - 1e-6) r = alone(true);
        row.partLoadSmallOnly = r.smallOnly;
      }
      row.partLoadVelocityMS = r.riserVMin;
      row.partLoadVelocityMaxMS = r.riserVMax;
      row.partLoadKW = load.kW;
      const partLoad = `Teillast (${fixed(load.kW, 1)} kW)`,
        tooSlow = r.riserVMin < vmin - 1e-6 && row.riserVelocityMinMS >= vmin - 1e-6,
        slow = `${undercut(r.riserVMin, vmin, 1)} m/s (Mindestwert ${formatNumber(vmin)} m/s). Ölrückführung prüfen.`;
      if (tooSlow && (double || partLoadPercent !== null))
        issues.push({
          edgeId: edge.id,
          type: 'oil-return',
          severity: 'check',
          partLoad: true,
          value: r.riserVMin,
          limit: vmin,
          unit: 'm/s',
          detail: `${partLoad} ${belowMinimum(r.riserVMin)}: Ölrückführung prüfen`,
          message: double
            ? `Doppelte Steigleitung ${edgeLabel(edge)}: ${load.cause} erreicht die kleine Leitung allein ${slow}`
            : `Steigleitung ${edgeLabel(edge)}: ${load.cause} sinkt die Geschwindigkeit auf ${slow}`
        });
      else if (tooSlow)
        notices.push({
          edgeId: edge.id,
          ...(load.targetId ? {targetId: load.targetId} : {}),
          type: 'part-load',
          severity: 'info',
          value: r.riserVMin,
          limit: vmin,
          unit: 'm/s',
          detail: `${partLoad} ${belowMinimum(r.riserVMin)}: Ölrückführung prüfen`,
          message: `Teillast an ${edge.label || `Steigleitung ${edgeLabel(edge)}`}: ${load.cause} sinkt die Geschwindigkeit auf ${slow}`
        });
      // Nur die kleine Leitung allein kann bei Teillast schneller sein als im Auslegungsfall.
      if (double && r.riserVMax > vmax + 1e-6 && r.riserVMax > row.riserVelocityMaxMS + 1e-6)
        issues.push({
          edgeId: edge.id,
          type: 'riser-velocity',
          severity: 'check',
          partLoad: true,
          value: r.riserVMax,
          limit: vmax,
          unit: 'm/s',
          detail: `${partLoad} ${aboveMaximum(r.riserVMax)}`,
          message: `Doppelte Steigleitung ${edgeLabel(edge)}: ${load.cause} steigt die Geschwindigkeit in der kleinen Leitung auf ${exceeded(r.riserVMax, vmax, 1)} m/s (Höchstwert ${formatNumber(vmax)} m/s).`
        });
    }
    const valid = issues.length === 0;
    return {
      valid,
      issues,
      notices,
      rows,
      endpoints: finalScenarios.map(s => ({
        id: s.targetId,
        name: s.name,
        evaporationC: s.evaporationC,
        coolingKW: s.coolingKW,
        suctionK: s.suctionK,
        liquidK: s.liquidK,
        remainingSubcoolingK: s.remainingSubcoolingK,
        suctionPressureBar: s.suctionPressurePa / 1e5,
        liquidPressureBar: s.liquidPressurePa / 1e5
      })),
      totalCoolingKW: graph.terminals.reduce((a, e) => a + Number(e.coolingKW), 0),
      fluid: f,
      settings: {...settings},
      model: {
        name: 'RohrRunner stationär',
        refrigerant: f,
        assumptions: [
          'Einphasige, stationäre Strömung',
          ...(['R134A', 'R404A', 'R407C', 'R449A', 'R452A'].includes(f)
            ? ['CoolProp 8.0.0 Modellwerte ohne produktbezogene Viskositätsvalidierung']
            : []),
          usesUsefulSuperheat(settings)
            ? `Nutzkälte mit ${formatNumber(useful)} K Überhitzung am Verdampfer, Stoffwerte der Saugleitung mit ${formatNumber(sh)} K`
            : `Die gesamte Sauggasüberhitzung von ${formatNumber(sh)} K zählt als Nutzkälte`,
          partLoadPercent === null
            ? 'Teillast nur für die eingestellte Gleichzeitigkeit; kleinster Einzelbetrieb von Steigleitungen als Hinweis'
            : `Teillast nur für die eingestellte Gleichzeitigkeit; Steigleitungen gemeinsamer Strecken zusätzlich bei der kleinsten Verbundleistung von ${formatNumber(partLoadPercent)} % der Gesamtleistung. Kühlstellen laufen immer mit 100 %`,
          ...(doubleRisers.size
            ? [
                'Doppelte Steigleitung: gleicher Druckverlust in beiden Leitungen; bei Teillast schließt der Ölsiphon die große Leitung. Umschaltpunkt, Ölmenge im Siphon und Zwischenlasten sind nicht berechnet'
              ]
            : []),
          'Nicht eingetragene Höhendifferenzen werden als 0 m angenommen',
          'Flüssigkeitstemperatur bleibt entlang des Strangs konstant',
          'Unterkritisches R744; keine Druckgasleitung',
          'Gleichzeitigkeit als eigener Endpunkt-Lastfall',
          'Automatische Rohrwahl ist eine begrenzte Heuristik, kein globales Kostenoptimum',
          'Herstellerdaten und Einbauverantwortung separat prüfen'
        ]
      }
    };
    function pathTo(id) {
      const out = [];
      while (id !== graph.start.id) {
        const p = graph.parent.get(id);
        out.push(p.edge.id);
        id = p.id;
      }
      return out;
    }
    // Knoten vom Start zur Kühlstelle, ohne den Start selbst.
    function nodesTo(id) {
      const out = [];
      while (id !== graph.start.id) {
        out.push(id);
        id = graph.parent.get(id).id;
      }
      return out.reverse();
    }
  }
  // Sammelt alle erkennbaren Eingabefehler, statt beim ersten abzubrechen.
  function precheck(project, calibration, settings) {
    const problems = [],
      nodes = project.nodes || [],
      edges = project.edges || [],
      add = (message, target = {}) => problems.push({message, ...target}),
      starts = nodes.filter(node => node.type === 'start'),
      degree = new Map(nodes.map(node => [node.id, 0]));
    for (const edge of edges)
      for (const id of [edge.from, edge.to]) if (degree.has(id)) degree.set(id, degree.get(id) + 1);
    if (!starts.length) add('Der Anlagenstart fehlt.', {tool: 'start'});
    if (starts.length > 1) add('Das Netz hat mehr als einen Anlagenstart.', {nodeId: starts[1].id});
    if (!nodes.some(node => node.type === 'endpoint')) add('Es gibt noch keine Kühlstelle.', {tool: 'endpoint'});
    if (!(calibration > 0)) add('Der Plan hat noch keinen Maßstab.', {tool: 'calibrate'});
    const reached = new Set();
    if (starts.length === 1) {
      const neighbours = new Map(nodes.map(node => [node.id, []]));
      for (const edge of edges) {
        neighbours.get(edge.from)?.push(edge.to);
        neighbours.get(edge.to)?.push(edge.from);
      }
      const queue = [starts[0].id];
      while (queue.length) {
        const id = queue.pop();
        if (reached.has(id)) continue;
        reached.add(id);
        queue.push(...neighbours.get(id));
      }
      const connectedEdges = edges.filter(edge => reached.has(edge.from)).length;
      if (connectedEdges > reached.size - 1)
        add('Das Netz enthält einen geschlossenen Kreis oder eine doppelte Verbindung.');
    }
    for (const node of nodes) {
      const name = node.name || 'Knoten ohne Namen',
        connections = degree.get(node.id);
      if (node.type === 'endpoint' && !(Number(node.coolingKW) > 0))
        add(`${name}: Leistung fehlt oder ist nicht größer als 0 kW.`, {nodeId: node.id});
      if (node.type === 'endpoint' && connections > 1)
        add(`${name}: Eine Kühlstelle hat genau einen Leitungsanschluss.`, {nodeId: node.id});
      if (!connections) add(`${name} ist nicht angeschlossen.`, {nodeId: node.id});
      else if (reached.size && !reached.has(node.id))
        add(`${name} ist nicht mit dem Start verbunden.`, {nodeId: node.id});
      else if (node.type === 'junction' && connections < 2)
        add(`${name}: Die Leitung endet ohne Anschluss.`, {nodeId: node.id});
    }
    const secondary = settings.mode === 'secondary',
      common = ['simultaneity', 'fittingsFactor', 'viscosityMarginPercent'],
      keys = secondary
        ? [
            ...(settings.secondaryFluid === 'WATER' ? [] : ['glycolConcentrationMassPercent']),
            'supplyTemperatureC',
            'returnTemperatureC',
            'secondaryMaxVelocityMS',
            'secondaryPressureLimitKPa',
            'secondaryRoughnessMicroM'
          ]
        : [
            'evaporationC',
            'condensationC',
            'superheatK',
            'subcoolingK',
            'suctionLimitK',
            'liquidLimitK',
            'maxVelocityMS',
            'minVelocityMS',
            'designPressureBar',
            'roughnessMicroM'
          ],
      check = (key, field) => {
        try {
          setting(settings, key, field);
        } catch (error) {
          add(error.message, {field: error.field});
        }
      };
    for (const key of [...keys, ...common]) check(key);
    if (!secondary && usesUsefulSuperheat(settings) && Number(settings.superheatK) >= 0.1)
      check('usefulSuperheatK', ['Nutzüberhitzung am Verdampfer', 0.1, Number(settings.superheatK)]);
    if (!secondary && usesPartLoad(settings)) check('minPartLoadPercent', PART_LOAD_FIELD);
    return problems;
  }
  root.RohrRunnerEngine = {calculate, analyze, precheck, frictionFactor, diameter: diOf, sizeLabel: sizeLabelOf};
})(typeof self !== 'undefined' ? self : globalThis);
