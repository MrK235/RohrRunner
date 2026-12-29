/* CSV-Ausgabe von Berechnung und Materialliste. Kennt weder Zeichenfläche noch Speicher; alles Nötige kommt über create(). */
(function (root) {
  'use strict';
  function create({
    getProject,
    getDetails = () => ({title: getProject().name || 'Neues Rohrnetz'}),
    catalog,
    version,
    resultEdgeOrder,
    displaySizeLabel,
    terminalRouteLength,
    materialsElement
  }) {
    const csvSafeLabel = value => {
      const text = String(value ?? '');
      return /^[\s\u0000-\u001f]*[=+\-@]/.test(text) ? `'${text}` : text;
    };
    const csvText = rows =>
      '﻿' +
      rows.map(row => row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(';')).join('\r\n');
    const csvNumber = (value, digits = 2) =>
      value === null || value === undefined || value === '' || !Number.isFinite(Number(value))
        ? ''
        : Number(value).toFixed(digits).replace('.', ',');
    const csvStamp = () => {
      const now = new Date(),
        pad = n => String(n).padStart(2, '0');
      return `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
    };
    // Angaben zu Kunde und Projekt erscheinen nur, soweit sie erfasst sind.
    const csvDetails = () => {
      const details = getDetails();
      return [
        ['Kunde', details.customer],
        ['Kundennummer', details.customerNumber],
        ['Projekt', details.name || details.title],
        ['Projektnummer', details.number],
        ['Standort', details.city],
        ['Anlage', details.plant],
        ['Bearbeiter', details.person]
      ]
        .filter(([, value]) => value)
        .map(([name, value]) => [name, csvSafeLabel(value)]);
    };
    const csvHead = title => [
      [title],
      ...csvDetails(),
      ['Stand', csvStamp()],
      ['Programm', `RohrRunner ${version()}`.trim()],
      [
        'Hinweis',
        'Technische Vorbemessung, stationäre Rechnung. Ergebnisse und Grenzen vor Ausführung durch die verantwortliche Fachplanung prüfen.'
      ],
      []
    ];
    const csvIssueState = (issues, match) => {
      const hits = issues.filter(match);
      return hits.some(issue => issue.severity === 'critical')
        ? 'Grenzwert überschritten'
        : hits.length
          ? 'Prüfen'
          : 'OK';
    };
    const csvIssues = (issues, notices = [], confirmed = []) => [
      ['Hinweise'],
      ...(issues.length || notices.length || confirmed.length
        ? [
            ['Bewertung', 'Meldung'],
            ...issues.map(issue => [
              issue.severity === 'critical' ? 'Kritisch' : 'Prüfen',
              csvSafeLabel(issue.message || '')
            ]),
            ...confirmed.map(issue => [
              'Geprüft',
              csvSafeLabel(root.RohrRunnerRiserReview.statement(issue.message || ''))
            ]),
            ...notices.map(notice => ['Hinweis', csvSafeLabel(notice.message || '')])
          ]
        : [['Keine Hinweise – alle Grenzwerte eingehalten.']])
    ];
    const csvSeries = id => {
        try {
          return catalog.series.find(item => item.id === id) || null;
        } catch {
          return null;
        }
      },
      csvSeriesName = id => csvSeries(id)?.label || id || '';
    function calculationCsv(raw = false) {
      const project = getProject();
      if (!project.lastResult || project.resultStale) return null;
      if (project.lastResult.mode === 'secondary') return secondaryCalculationCsv(project.lastResult, raw);
      const result = project.lastResult,
        settings = result.settings || {},
        // Vom Projektanten bestätigte Steigleitungen gelten als OK und bleiben als geprüfte Hinweise aufgeführt.
        {open: issues, confirmed, state} = root.RohrRunnerRiserReview.assess(project.edges, result),
        nodesById = new Map(project.nodes.map(node => [node.id, node])),
        rowsByEdge = new Map();
      for (const row of result.rows) {
        if (!rowsByEdge.has(row.edgeId)) rowsByEdge.set(row.edgeId, {});
        rowsByEdge.get(row.edgeId)[row.type] = row;
      }
      const {edgeNodes, orderedEdges} = resultEdgeOrder(),
        edgesById = new Map(project.edges.map(edge => [edge.id, edge])),
        endpoints = result.endpoints || [],
        hasRiser = result.rows.some(row => row.riserLengthM > 0),
        hasDoubleRiser = result.rows.some(row => row.riserDouble),
        partLoadGiven = Number(settings.minPartLoadPercent) > 0,
        showPartLoad = hasDoubleRiser || (hasRiser && partLoadGiven);
      const edgeState = id => csvIssueState(issues, issue => issue.edgeId === id || issue.edgeIds?.includes(id)),
        nodeState = id => csvIssueState(issues, issue => issue.targetId === id || issue.targetIds?.includes(id));
      const pipeLines = [];
      let number = 0,
        trasse = 0;
      for (const edge of orderedEdges) {
        const line = rowsByEdge.get(edge.id),
          sl = line?.suction,
          fl = line?.liquid;
        if (!sl && !fl) continue;
        number++;
        const relation = edgeNodes.get(edge.id),
          source = nodesById.get(relation?.parent || edge.from),
          target = nodesById.get(relation?.child || edge.to),
          length = sl?.lengthM ?? fl?.lengthM,
          liquidTemperature =
            fl?.liquidTemperatureC ??
            sl?.liquidTemperatureC ??
            Number(settings.condensationC) - Number(settings.subcoolingK);
        trasse += Number(length) || 0;
        pipeLines.push([
          String(number),
          csvSafeLabel(target?.name || edge.to),
          csvSafeLabel(source?.name || edge.from),
          csvNumber(length),
          csvNumber(edgesById.get(edge.id)?.extraLengthM || 0),
          ...(hasRiser ? [csvNumber(sl?.riserLengthM || 0)] : []),
          csvNumber(sl?.powerKW ?? fl?.powerKW),
          csvNumber(sl?.flowKgH ?? fl?.flowKgH, 1),
          sl ? displaySizeLabel(sl) : '—',
          sl ? (sl.manual ? 'manuell' : 'automatisch') : '',
          csvNumber(sl?.velocityMS),
          csvNumber(sl?.temperatureDropK, 3),
          csvNumber(sl?.pressureDropBar, 4),
          fl ? displaySizeLabel(fl) : '—',
          fl ? (fl.manual ? 'manuell' : 'automatisch') : '',
          csvNumber(fl?.velocityMS),
          csvNumber(fl?.temperatureDropK, 3),
          csvNumber(fl?.pressureDropBar, 4),
          csvNumber(sl?.evaporationTemperatureC ?? fl?.evaporationTemperatureC),
          csvNumber(liquidTemperature),
          ...(hasRiser
            ? [
                sl?.riserLengthM ? displaySizeLabel({...sl, sizeId: sl.riserSizeId}) : '',
                sl?.riserLengthM ? csvNumber(sl.riserVelocityMinMS) : '',
                sl?.riserLengthM ? csvNumber(sl.riserVelocityMaxMS) : ''
              ]
            : []),
          ...(hasDoubleRiser
            ? [
                sl?.riserLengthM ? (sl.riserDouble ? 'doppelt' : 'einfach') : '',
                sl?.riserDouble ? displaySizeLabel({...sl, sizeId: sl.riserLargeSizeId}) : ''
              ]
            : []),
          ...(showPartLoad
            ? sl?.riserLengthM
              ? [csvNumber(sl.partLoadKW), csvNumber(sl.partLoadVelocityMS)]
              : ['', '']
            : []),
          edgeState(edge.id)
        ]);
      }
      const maxOf = key =>
        endpoints.reduce(
          (max, end) => (Number.isFinite(Number(end[key])) ? Math.max(max, Number(end[key])) : max),
          -Infinity
        );
      const rows = [
        ...csvHead('RohrRunner · Berechnung Kältemittelkreis'),
        ['Auslegungsvorgaben'],
        ['Parameter', 'Wert', 'Einheit'],
        ['Kältemittel', result.fluid || settings.fluid || '', ''],
        ['Gesamtleistung', csvNumber(result.totalCoolingKW), 'kW'],
        ['Gleichzeitigkeit', csvNumber(settings.simultaneity), '–'],
        ['Verdampfungstemperatur', csvNumber(settings.evaporationC), '°C'],
        ['Verflüssigungstemperatur', csvNumber(settings.condensationC), '°C'],
        ['Sauggasüberhitzung', csvNumber(settings.superheatK), 'K'],
        ['davon Nutzüberhitzung am Verdampfer', csvNumber(settings.usefulSuperheatK ?? settings.superheatK), 'K'],
        ['Unterkühlung', csvNumber(settings.subcoolingK), 'K'],
        ['Druckverlust Saugleitung max.', csvNumber(settings.suctionLimitK), 'K'],
        ['Druckverlust Flüssigkeitsleitung max.', csvNumber(settings.liquidLimitK), 'K'],
        ['Sauggasgeschwindigkeit max.', csvNumber(settings.maxVelocityMS), 'm/s'],
        ['Steigleitung Mindestgeschwindigkeit', csvNumber(settings.minVelocityMS), 'm/s'],
        partLoadGiven
          ? ['Minimale Teillast', csvNumber(settings.minPartLoadPercent, 1), '% der Gesamtleistung']
          : ['Minimale Teillast', 'kleinste Kühlstelle allein', ''],
        ['Auslegungsdruck', csvNumber(settings.designPressureBar, 1), 'bar Ü'],
        ['Rohrrauheit', csvNumber(settings.roughnessMicroM, 1), 'µm'],
        ['Reibungszuschlag', csvNumber(settings.fittingsFactor), '–'],
        ['Viskositätszuschlag', csvNumber(settings.viscosityMarginPercent, 0), '%'],
        [],
        ['Ergebnisübersicht'],
        ['Kennwert', 'Wert', 'Einheit'],
        [
          'Status',
          {valid: 'Grenzwerte eingehalten', reviewed: 'Geprüft und bestätigt', open: 'Hinweise prüfen'}[state],
          ''
        ],
        ['Kühlstellen', String(endpoints.length), 'Stk.'],
        ['Rohrstrecken', String(number), 'Stk.'],
        ['Trassenlänge gesamt', csvNumber(trasse, 1), 'm'],
        ...(endpoints.length
          ? [
              ['Größter Druckverlust Saugleitung bis Kühlstelle', csvNumber(maxOf('suctionK')), 'K'],
              ['Größter Druckverlust Flüssigkeitsleitung bis Kühlstelle', csvNumber(maxOf('liquidK')), 'K']
            ]
          : []),
        ['Hinweise', String(issues.length + confirmed.length), 'Stk.'],
        ...(confirmed.length ? [['davon geprüft und bestätigt', String(confirmed.length), 'Stk.']] : []),
        [],
        ['Kühlstellen'],
        [
          'Kühlstelle',
          'Leistung [kW]',
          'Verdampfungstemperatur [°C]',
          'Druckverlust Saugleitung [K]',
          'Verbleibende Unterkühlung [K]',
          'Druckverlust Flüssigkeitsleitung [K]',
          'Leitungslänge bis Start [m]',
          'Status'
        ],
        ...endpoints.map(end => {
          const node = nodesById.get(end.id),
            length = node ? terminalRouteLength(node) : null;
          return [
            csvSafeLabel(end.name || node?.name || ''),
            csvNumber(end.coolingKW),
            csvNumber(end.evaporationC),
            csvNumber(end.suctionK),
            csvNumber(end.remainingSubcoolingK),
            csvNumber(end.liquidK),
            csvNumber(length, 1),
            nodeState(end.id)
          ];
        }),
        [],
        ['Rohrstrecken (von der Kühlstelle zum Start)'],
        [
          'Nr.',
          'Von',
          'Nach',
          'Länge [m]',
          'davon Zusatzlänge [m]',
          ...(hasRiser ? ['davon Steigleitung [m]'] : []),
          'Leistung [kW]',
          'Massenstrom [kg/h]',
          'Saugleitung',
          'Auswahl SL',
          'Geschwindigkeit SL [m/s]',
          'Druckverlust SL [K]',
          'Druckverlust SL [bar]',
          'Flüssigkeitsleitung',
          'Auswahl FL',
          'Geschwindigkeit FL [m/s]',
          'Druckverlust FL [K]',
          'Druckverlust FL [bar]',
          'Verdampfungstemperatur [°C]',
          'Flüssigkeitstemperatur [°C]',
          ...(hasRiser
            ? [
                'Steigleitung Rohr',
                'Steigleitung min. Geschwindigkeit [m/s]',
                'Steigleitung max. Geschwindigkeit [m/s]'
              ]
            : []),
          ...(hasDoubleRiser ? ['Steigleitung Ausführung', 'Steigleitung zweites Rohr'] : []),
          ...(showPartLoad ? ['Steigleitung Teillast [kW]', 'Steigleitung bei Teillast [m/s]'] : []),
          'Status'
        ],
        ...pipeLines,
        [],
        ...csvIssues(issues, result.notices, confirmed),
        ...(result.model?.assumptions?.length
          ? [[], ['Annahmen'], ...result.model.assumptions.map(text => [csvSafeLabel(text)])]
          : [])
      ];
      return raw ? rows : csvText(rows);
    }
    function secondaryCalculationCsv(result, raw = false) {
      const project = getProject();
      const s = result.secondary || {},
        settings = result.settings || {},
        issues = result.issues || [],
        nodesById = new Map(project.nodes.map(node => [node.id, node])),
        endpoints = result.endpoints || [];
      const lineState = row =>
        csvIssueState(
          issues,
          issue =>
            (issue.edgeId === row.edgeId && (!issue.lineType || issue.lineType === row.type)) ||
            issue.edgeIds?.includes(row.edgeId)
        );
      const rows = [
        ...csvHead('RohrRunner · Berechnung Kälteträgerkreis'),
        ['Auslegungsvorgaben'],
        ['Parameter', 'Wert', 'Einheit'],
        ['Medium', csvSafeLabel(result.fluid || ''), ''],
        ['Rohrsystem', csvSafeLabel(s.pipeSeries || csvSeriesName(settings.secondaryPipeSeries)), ''],
        ['Vorlauftemperatur', csvNumber(s.supplyC), '°C'],
        ['Rücklauftemperatur', csvNumber(s.returnC), '°C'],
        ['Konzentration', csvNumber(s.concentrationPercent), csvSafeLabel(s.concentrationBasis || '%')],
        ['Gleichzeitigkeit', csvNumber(settings.simultaneity), '–'],
        ['Max. Geschwindigkeit', csvNumber(settings.secondaryMaxVelocityMS), 'm/s'],
        ['Druckverlust ungünstigster Kreis max.', csvNumber(s.pressureDropLimitKPa), 'kPa'],
        [],
        ['Ergebnisübersicht'],
        ['Kennwert', 'Wert', 'Einheit'],
        ['Status', result.valid === false || issues.length ? 'Hinweise prüfen' : 'Grenzwerte eingehalten', ''],
        ['Leistung angeschlossen', csvNumber(result.totalCoolingKW), 'kW'],
        ['Auslegungsleistung', csvNumber(s.designCoolingKW), 'kW'],
        ['Volumenstrom gesamt', csvNumber(s.totalVolumeFlowM3H, 3), 'm³/h'],
        ['Rohrinnenvolumen gesamt', csvNumber(s.totalPipeVolumeL, 1), 'l'],
        ['Frostschutztemperatur', csvNumber(s.freezeTemperatureC, 1), '°C'],
        ...(s.glycolMassInPipesKg > 0 ? [['Glykolmenge im Rohrnetz', csvNumber(s.glycolMassInPipesKg), 'kg']] : []),
        ...(s.productMassInPipesKg > 0
          ? [[csvSafeLabel(`${s.productName}-Konzentrat im Rohrnetz`), csvNumber(s.productMassInPipesKg), 'kg']]
          : []),
        ['Druckverlust ungünstigster Kreis', csvNumber(s.worstCircuitPressureDropKPa), 'kPa'],
        ['Hinweise', String(issues.length), 'Stk.'],
        [],
        ['Kühlstellen'],
        [
          'Kühlstelle',
          'Leistung [kW]',
          'Volumenstrom [m³/h]',
          'Massenstrom [kg/s]',
          'Druckverlust Kreis [kPa]',
          'Status'
        ],
        ...endpoints.map(end => [
          csvSafeLabel(end.name || ''),
          csvNumber(end.coolingKW),
          csvNumber(end.flowM3H, 3),
          csvNumber(end.flowKgS, 3),
          csvNumber(end.pressureDropKPa),
          csvIssueState(issues, issue => issue.targetId === end.id)
        ]),
        [],
        ['Leitungen (Von und Nach in Fließrichtung)'],
        [
          'Nr.',
          'Von',
          'Nach',
          'Fließrichtung',
          'Rohrgröße',
          'Länge [m]',
          'Volumenstrom [m³/h]',
          'Massenstrom [kg/s]',
          'Geschwindigkeit [m/s]',
          'Druckverlust [kPa]',
          'Reynolds-Zahl',
          'Status'
        ]
      ];
      // Reihenfolge wie in der Ergebnisansicht. Die Zeichenrichtung einer Leitung sagt nichts über den Durchfluss:
      // Der Vorlauf fließt vom Start zur Kühlstelle, der Rücklauf zurück.
      const {edgeNodes, orderedEdges} = resultEdgeOrder(),
        edgesById = new Map(project.edges.map(edge => [edge.id, edge])),
        position = new Map(orderedEdges.map((edge, index) => [edge.id, index])),
        lines = [...result.rows].sort(
          (a, b) =>
            (position.get(a.edgeId) ?? Infinity) - (position.get(b.edgeId) ?? Infinity) ||
            (a.type === 'suction' ? 0 : 1) - (b.type === 'suction' ? 0 : 1)
        );
      lines.forEach((row, index) => {
        const edge = edgesById.get(row.edgeId),
          relation = edgeNodes.get(row.edgeId),
          near = relation?.parent || edge?.from,
          far = relation?.child || edge?.to,
          [from, to] = row.type === 'suction' ? [near, far] : [far, near];
        rows.push([
          String(index + 1),
          csvSafeLabel(nodesById.get(from)?.name || from || ''),
          csvSafeLabel(nodesById.get(to)?.name || to || ''),
          row.type === 'suction' ? 'Vorlauf' : 'Rücklauf',
          displaySizeLabel(row),
          csvNumber(row.lengthM),
          csvNumber(row.flowM3H, 3),
          csvNumber(row.flowKgS, 3),
          csvNumber(row.velocityMS),
          csvNumber(row.pressureDropKPa),
          csvNumber(row.reynolds, 0),
          lineState(row)
        ]);
      });
      rows.push([], ...csvIssues(issues));
      return raw ? rows : csvText(rows);
    }
    function materialCsv(raw = false) {
      const project = getProject();
      if (!project.lastResult || project.resultStale) return null;
      const items = [],
        totals = new Map();
      let position = 0;
      for (const section of materialsElement().querySelectorAll('.material-section')) {
        const group = section.querySelector('.material-section-heading b')?.textContent || '',
          unit = section.querySelector('.material-unit')?.textContent || '';
        for (const item of section.querySelectorAll('.material-row')) {
          const amount = item.querySelector('b')?.textContent || '',
            value = amount.endsWith(` ${unit}`) ? amount.slice(0, -unit.length - 1) : amount;
          position++;
          items.push([
            String(position),
            csvSafeLabel(group),
            csvSafeLabel(item.querySelector('span')?.textContent || ''),
            value,
            csvSafeLabel(unit)
          ]);
          const numeric = Number(String(value).replace(',', '.'));
          if (Number.isFinite(numeric)) {
            const key = `${group}\u0000${unit}`;
            totals.set(key, (totals.get(key) || 0) + numeric);
          }
        }
      }
      if (!items.length) return null;
      const result = project.lastResult,
        secondary = result.mode === 'secondary',
        settings = result.settings || {};
      const seriesId = secondary
          ? settings.secondaryPipeSeries
          : result.fluid === 'R744'
            ? 'k65-inch-120bar'
            : 'cuprofrio-metric',
        series = csvSeries(seriesId);
      const rows = [
        ...csvHead('RohrRunner · Materialliste'),
        ['Kältemittel / Medium', csvSafeLabel(result.fluid || '')],
        ['Rohrsystem', csvSafeLabel(series?.label || seriesId || '')],
        ...(series?.material ? [['Werkstoff', csvSafeLabel(series.material)]] : []),
        ...(series?.standard ? [['Norm', csvSafeLabel(series.standard)]] : []),
        [
          'Hinweis Mengen',
          'Rohrlängen ohne Verschnitt; Dämmschlauch nach Rohr-Außendurchmesser, Dämmstärke nicht berücksichtigt.'
        ],
        [],
        ['Pos.', 'Gruppe', 'Größe / Anschlussgrößen', 'Menge', 'Einheit'],
        ...items,
        [],
        ['Summen je Gruppe'],
        ['Gruppe', 'Menge', 'Einheit'],
        ...[...totals].map(([key, total]) => {
          const [group, unit] = key.split('\u0000');
          return [
            csvSafeLabel(group),
            unit === 'Stk.' ? String(Math.round(total)) : csvNumber(total, 1),
            csvSafeLabel(unit)
          ];
        })
      ];
      return raw ? rows : csvText(rows);
    }
    return {calculationCsv, materialCsv};
  }
  root.RohrRunnerCsv = {create};
})(typeof window !== 'undefined' ? window : globalThis);
