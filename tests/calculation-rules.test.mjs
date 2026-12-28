import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEngine, defaults } from './helpers/engine.mjs';

const context = await loadEngine(), engine = context.RohrRunnerEngine;
const line = (coolingKW, lengthM, liquidDeltaZ = 0) => ({
  nodes: [{ id: 's', type: 'start', name: 'Start', x: 0, y: 0 }, { id: 'k', type: 'endpoint', name: 'KS', coolingKW, x: lengthM, y: 0 }],
  edges: [{ id: 'e', from: 's', to: 'k', points: [{ x: 0, y: 0 }, { x: lengthM, y: 0 }], thermal: { liquid: { mode: 'auto', deltaZ: liquidDeltaZ } } }]
});
const tree = () => ({
  nodes: [{ id: 's', type: 'start', name: 'Start', x: 0, y: 0 }, { id: 't', type: 'junction', name: 'T-1', x: 10, y: 0 },
    { id: 'a', type: 'endpoint', name: 'Groß', coolingKW: 20, x: 20, y: 0 }, { id: 'b', type: 'endpoint', name: 'Klein', coolingKW: 4, x: 10, y: 10 }],
  edges: [{ id: 'm', from: 's', to: 't', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], suctionRiser: true, riserLengthM: 4 },
    { id: 'x', from: 't', to: 'a', points: [{ x: 10, y: 0 }, { x: 20, y: 0 }] }, { id: 'y', from: 't', to: 'b', points: [{ x: 10, y: 0 }, { x: 10, y: 10 }] }]
});
const liquidSize = result => result.rows.find(row => row.type === 'liquid').sizeId;

test('leere Pflichtfelder werden mit Feldname abgewiesen statt als 0 gerechnet', () => {
  for (const key of ['evaporationC', 'condensationC', 'superheatK', 'subcoolingK', 'simultaneity', 'minVelocityMS', 'roughnessMicroM', 'viscosityMarginPercent', 'designPressureBar'])
    for (const blank of [null, '', undefined])
      assert.throws(() => context.solve(line(5, 10), { [key]: blank }), error => error.field === key && /Bitte einen Wert eingeben/.test(error.message), `${key}=${blank}`);
  const secondary = { mode: 'secondary', secondaryFluid: 'WATER', supplyTemperatureC: 6, returnTemperatureC: 12, secondaryPipeSeries: 'viega-temponox', secondaryPressureLimitKPa: 50, secondaryMaxVelocityMS: 1.5 };
  assert.equal(context.solve(line(5, 10), secondary).valid, true);
  for (const key of ['supplyTemperatureC', 'returnTemperatureC', 'secondaryMaxVelocityMS'])
    assert.throws(() => context.solve(line(5, 10), { ...secondary, [key]: null }), error => error.field === key);
  assert.equal(context.solve(line(5, 10), { minVelocityMS: 0 }).valid, true, 'eine eingetragene 0 bleibt gültig');
});

test('Vorabprüfung nennt alle Mängel mit Fundstelle', () => {
  const project = tree();
  project.nodes.push({ id: 'q', type: 'junction', name: 'T-9', x: 50, y: 50 });
  project.nodes[3].coolingKW = 0;
  const problems = engine.precheck(project, 0, { ...defaults, evaporationC: null });
  assert.ok(problems.some(item => item.tool === 'calibrate'));
  assert.ok(problems.some(item => item.nodeId === 'q' && /T-9 ist nicht angeschlossen/.test(item.message)));
  assert.ok(problems.some(item => item.nodeId === 'b' && /Leistung/.test(item.message)));
  assert.ok(problems.some(item => item.field === 'evaporationC'));
  assert.equal(problems.length, 4);
  assert.equal(engine.precheck(tree(), 1, defaults).length, 0);
  assert.ok(engine.precheck({ nodes: [], edges: [] }, 1, defaults).some(item => item.tool === 'start'));
  const loop = tree();
  loop.edges.push({ id: 'z', from: 'a', to: 'b', points: [{ x: 20, y: 0 }, { x: 10, y: 10 }] });
  assert.ok(engine.precheck(loop, 1, defaults).some(item => /geschlossenen Kreis/.test(item.message)));
  assert.throws(() => engine.analyze(project, 1), /Nicht mit dem Start verbunden: T-9/);
});

test('Nutzüberhitzung bestimmt den Massenstrom, leer bleibt das bisherige Ergebnis', () => {
  const flow = usefulSuperheatK => context.solve(line(10, 25), { usefulSuperheatK }).rows[0].flowKgS;
  const all = flow(undefined);
  assert.equal(flow(null), all);
  assert.equal(flow(''), all);
  assert.ok(Math.abs(flow(25) / all - 1) < 1e-6);
  assert.ok(flow(6) / all > 1.13 && flow(6) / all < 1.16, String(flow(6) / all));
  assert.ok(flow(10) < flow(6) && flow(10) > all);
  assert.throws(() => context.solve(line(10, 25), { usefulSuperheatK: 26 }), /Nutzüberhitzung am Verdampfer/);
  assert.ok(context.solve(line(10, 25)).model.assumptions.some(text => /gesamte Sauggasüberhitzung von 25 K zählt als Nutzkälte/.test(text)));
});

test('Höhenunterschied vergrößert die Flüssigkeitsleitung nicht ohne Wirkung', () => {
  const level = context.solve(line(10, 25));
  for (const rise of [3, 5]) {
    const result = context.solve(line(10, 25, rise)), issue = result.issues.find(item => item.type === 'liquid');
    assert.equal(liquidSize(result), liquidSize(level), `${rise} m`);
    assert.equal(result.valid, false);
    assert.equal(issue.cause, 'height');
    assert.match(issue.message, /größere Rohre helfen nicht/);
  }
  const fall = context.solve(line(10, 25, -5));
  assert.equal(fall.valid, true);
  assert.ok(fall.endpoints[0].liquidK < 0);
  // Solange eine Kataloggröße die Grenze einhalten kann, wird sie weiterhin gewählt.
  const reachable = context.solve(line(10, 25, 2));
  assert.equal(reachable.valid, true);
  assert.ok(reachable.endpoints[0].liquidK <= defaults.liquidLimitK);
});

test('kleinster Einzelbetrieb einer Steigleitung erscheint als Hinweis ohne Einfluss auf die Bewertung', () => {
  const full = context.solve(tree());
  assert.equal(full.valid, true);
  assert.equal(full.notices.length, 1);
  assert.equal(full.notices[0].edgeId, 'm');
  assert.equal(full.notices[0].targetId, 'b');
  assert.ok(full.notices[0].value < defaults.minVelocityMS);
  // Bei Gleichzeitigkeit 0 deckt der Lastfall denselben Zustand ab und meldet ihn als Verstoß.
  const single = context.solve(tree(), { simultaneity: 0 });
  assert.equal(single.valid, false);
  assert.equal(single.notices.length, 0);
  assert.ok(Math.abs(single.rows[0].riserVelocityMinMS - full.notices[0].value) < 0.2);
  const plain = tree();
  delete plain.edges[0].suctionRiser;
  assert.equal(context.solve(plain).notices.length, 0);
});

test('jede Grenzwertmeldung trägt Einstufung, Zahlenwerte und deutsches Zahlenformat', () => {
  const manual = (suction, liquid) => {
    const project = line(10, 25);
    project.edges[0].thermal = { suction: { mode: 'manual', sizeId: suction }, liquid: { mode: 'manual', sizeId: liquid } };
    return project;
  };
  const issues = [...context.solve(manual('22x1', '10x1'), { suctionLimitK: 0.5, maxVelocityMS: 10.5 }).issues, ...context.solve(manual('42x1.5', '12x1'), { liquidLimitK: 0.05 }).issues];
  for (const type of ['suction', 'liquid', 'velocity']) assert.ok(issues.some(issue => issue.type === type), type);
  for (const issue of issues) {
    assert.equal(issue.severity, 'critical', issue.type);
    assert.doesNotMatch(issue.message, /\d\.\d/, issue.message);
    if (issue.type !== 'phase') assert.ok(issue.value > issue.limit && issue.unit);
  }
  // Knappe Überschreitung: Wert und Grenze dürfen nicht gleich aussehen.
  const actual = context.solve(line(10, 25)).endpoints[0].suctionK, limit = Math.floor(actual * 1000) / 1000;
  const project = line(10, 25), size = context.solve(line(10, 25)).rows[0].sizeId;
  project.edges[0].thermal.suction = { mode: 'manual', sizeId: size };
  const near = context.solve(project, { suctionLimitK: limit }).issues.find(issue => issue.type === 'suction');
  const [shown] = near.message.match(/SL ([\d,]+) K/).slice(1);
  assert.ok(Number(shown.replace(',', '.')) > limit, near.message);
});

test('Berechnung verändert die Projektdaten nicht', () => {
  const project = tree(), before = JSON.stringify(project);
  engine.analyze(project, 1);
  context.solve(project);
  assert.equal(JSON.stringify(project), before);
});

const suctionRow = result => result.rows.find(row => row.edgeId === 'm' && row.type === 'suction');
const doubled = (extra = {}) => {
  const project = tree();
  Object.assign(project.edges[0], { doubleRiser: true, ...extra });
  return project;
};

test('doppelte Steigleitung teilt den Gasstrom bei gleichem Druckverlust auf beide Leitungen auf', () => {
  const sizes = { riserSmallSizeId: '22x1', riserLargeSizeId: '35x1.5' }, inner = { small: 20, large: 32 };
  const result = context.solve(doubled(sizes)), row = suctionRow(result);
  assert.equal(row.riserDouble, true);
  assert.deepEqual([row.riserSizeId, row.riserLargeSizeId], ['22x1', '35x1.5']);
  assert.equal(row.lengthM, 14, 'die Steigleitungslänge zählt in der Trasse einmal');
  assert.equal(row.riserLengthM, 4);
  assert.equal(result.rows.find(item => item.edgeId === 'm' && item.type === 'liquid').lengthM, 10);
  // Volumenstrom beider Leitungen zusammen entspricht dem einer einfachen Steigleitung.
  const single = tree();
  single.edges[0].thermal = { suction: { mode: 'manual', sizeId: '42x1.5' } };
  const plain = suctionRow(context.solve(single)), total = row.riserSmallVelocityMS * inner.small ** 2 + row.riserLargeVelocityMS * inner.large ** 2;
  assert.ok(Math.abs(total / (plain.riserVelocityMinMS * 39 ** 2) - 1) < 0.03, String(total / (plain.riserVelocityMinMS * 39 ** 2)));
  // Gleicher Druckverlust: λ/d·v² stimmt überein, die engere Leitung ist deshalb langsamer.
  const ratio = row.riserLargeVelocityMS / row.riserSmallVelocityMS;
  assert.ok(ratio > (inner.large / inner.small) ** 0.5 && ratio < (inner.large / inner.small) ** 0.8, String(ratio));
  assert.equal(row.riserVelocityMinMS, row.riserSmallVelocityMS);
  // Zwei gleiche Leitungen führen je die Hälfte.
  const equal = suctionRow(context.solve(doubled({ riserSmallSizeId: '28x1.5', riserLargeSizeId: '28x1.5' })));
  assert.ok(Math.abs(equal.riserSmallVelocityMS / equal.riserLargeVelocityMS - 1) < 1e-6);
});

test('kleine Leitung trägt den kleinsten Einzelbetrieb allein und zählt zur Bewertung', () => {
  const sizes = { riserSmallSizeId: '22x1', riserLargeSizeId: '35x1.5' }, good = context.solve(doubled(sizes)), row = suctionRow(good);
  assert.equal(good.valid, true);
  assert.equal(good.notices.length, 0, 'der Teillasthinweis der einfachen Steigleitung entfällt');
  assert.equal(row.partLoadSmallOnly, true);
  assert.ok(row.partLoadVelocityMS >= defaults.minVelocityMS);
  assert.ok(good.model.assumptions.some(text => /Doppelte Steigleitung/.test(text)));
  // Zu große kleine Leitung: Volllast reicht, Teillast nicht.
  const weak = context.solve(doubled({ riserSmallSizeId: '28x1.5', riserLargeSizeId: '35x1.5' })), issue = weak.issues.find(item => item.type === 'oil-return');
  assert.equal(weak.valid, false);
  assert.equal(issue.severity, 'check');
  assert.equal(issue.edgeId, 'm');
  assert.ok(issue.value < issue.limit);
  assert.match(issue.message, /^Doppelte Steigleitung Start ↔ T-1: Läuft nur Klein/);
  // Zu große Leitungen zusammen: schon die Volllast ist zu langsam.
  const slow = context.solve(doubled({ riserSmallSizeId: '42x1.5', riserLargeSizeId: '54x1.5' })), full = slow.issues.filter(item => item.type === 'oil-return');
  assert.equal(full.length, 1);
  assert.match(full[0].message, /\(beide Leitungen offen\)/);
});

test('kleinere Lastfälle schließen die große Leitung erst unter der Mindestgeschwindigkeit', () => {
  const sizes = { riserSmallSizeId: '22x1', riserLargeSizeId: '35x1.5' };
  // Gleichzeitigkeit 0: Im Lastfall „Klein“ führt die kleine Leitung allein, im Lastfall „Groß“ sind beide offen.
  const result = context.solve(doubled(sizes), { simultaneity: 0 }), row = suctionRow(result);
  assert.equal(result.valid, true);
  assert.ok(row.riserVelocityMinMS < row.riserSmallVelocityMS);
  assert.ok(Math.abs(row.riserVelocityMinMS / row.partLoadVelocityMS - 1) < 0.02);
  // Als einfache Steigleitung wäre derselbe Lastfall ein Verstoß.
  assert.equal(context.solve(tree(), { simultaneity: 0 }).valid, false);
});

test('fehlende Größen der doppelten Steigleitung werden vorgeschlagen, unzulässige abgewiesen', () => {
  for (const simultaneity of [1, 0.7, 0]) {
    const result = context.solve(doubled(), { simultaneity }), row = suctionRow(result);
    assert.equal(result.valid, true, `Gleichzeitigkeit ${simultaneity}`);
    assert.ok(row.riserSizeId && row.riserLargeSizeId);
    assert.ok(parseFloat(row.riserSizeId) <= parseFloat(row.riserLargeSizeId) && parseFloat(row.riserLargeSizeId) <= parseFloat(row.sizeId));
  }
  assert.equal(suctionRow(context.solve(doubled({ riserSmallSizeId: '18x1' }))).riserSizeId, '18x1', 'eine gewählte Größe bleibt');
  assert.equal(suctionRow(context.solve(doubled({ riserLargeSizeId: '28x1.5' }))).riserLargeSizeId, '28x1.5');
  assert.throws(() => context.solve(doubled({ riserSmallSizeId: '35x1.5', riserLargeSizeId: '22x1' })), /kleine Steigleitung darf nicht größer als die große sein/);
  assert.throws(() => context.solve(doubled({ riserSmallSizeId: '1x1', riserLargeSizeId: '22x1' })), /nicht verfügbar/);
  const narrow = doubled({ riserSmallSizeId: '22x1', riserLargeSizeId: '42x1.5' });
  narrow.edges[0].thermal = { suction: { mode: 'manual', sizeId: '35x1.5' } };
  assert.throws(() => context.solve(narrow), /darf nicht größer als das Saugrohr sein/);
  // Ohne Länge gibt es keine Steigleitung, eine ungenutzte Größe der einfachen Ausführung stört nicht.
  assert.equal(suctionRow(context.solve(doubled({ riserLengthM: 0 }))).riserDouble, undefined);
  assert.equal(suctionRow(context.solve(doubled({ riserSizeId: '108x2.5' }))).riserDouble, true);
});

test('vorgegebene minimale Teillast in Prozent ersetzt den kleinsten Einzelbetrieb und zählt zur Bewertung', () => {
  const at = (percent, extra) => context.solve(extra ? doubled(extra) : tree(), { minPartLoadPercent: percent });
  // Leer bleibt das bisherige Ergebnis.
  for (const blank of [null, '', undefined]) assert.deepEqual(at(blank).rows, context.solve(tree()).rows);
  // Die Geschwindigkeit folgt dem Anteil der angeschlossenen Leistung.
  const full = suctionRow(at(100)), half = suctionRow(at(50)), third = suctionRow(at(30));
  assert.ok(Math.abs(full.partLoadVelocityMS / full.riserVelocityMinMS - 1) < 0.02);
  assert.ok(Math.abs(half.partLoadVelocityMS / full.partLoadVelocityMS - 0.5) < 0.01);
  assert.ok(Math.abs(third.partLoadVelocityMS / full.partLoadVelocityMS - 0.3) < 0.01);
  // 4 von 24 kW entsprechen dem Einzelbetrieb der kleinen Kühlstelle.
  assert.ok(Math.abs(suctionRow(at(100 * 4 / 24)).partLoadVelocityMS / suctionRow(context.solve(tree())).partLoadVelocityMS - 1) < 0.01);
  const single = at(30), issue = single.issues.find(item => item.type === 'oil-return');
  assert.equal(single.valid, false);
  assert.equal(single.notices.length, 0);
  assert.equal(issue.severity, 'check');
  assert.equal(issue.targetId, undefined);
  assert.match(issue.message, /^Steigleitung Start ↔ T-1: Bei minimaler Teillast von 30 % \(7,2 kW\) sinkt die Geschwindigkeit auf 4,\d m\/s \(Mindestwert 7 m\/s\)/);
  assert.ok(single.model.assumptions.some(text => /minimaler Teillast von 30 %/.test(text)));
  assert.equal(at(80).valid, true);
});

test('Vorschlag der doppelten Steigleitung richtet sich nach der vorgegebenen Teillast', () => {
  const small = percent => {
    const result = context.solve(doubled(), { minPartLoadPercent: percent }), row = suctionRow(result);
    assert.equal(result.valid, true, `${percent} %`);
    assert.ok(row.partLoadVelocityMS >= defaults.minVelocityMS, `${percent} %`);
    return parseFloat(row.riserSizeId);
  };
  assert.ok(small(10) < small(25) && small(25) < small(50));
  const weak = context.solve(doubled({ riserSmallSizeId: '22x1', riserLargeSizeId: '35x1.5' }), { minPartLoadPercent: 10 });
  assert.match(weak.issues[0].message, /^Doppelte Steigleitung Start ↔ T-1: Bei minimaler Teillast von 10 % \(2,4 kW\) erreicht die kleine Leitung allein/);
  // Auch eine einzige Kühlstelle hat mit Vorgabe eine Teillast.
  const alone = line(20, 10);
  Object.assign(alone.edges[0], { suctionRiser: true, riserLengthM: 4 });
  assert.equal(context.solve(alone).rows[0].partLoadVelocityMS, undefined);
  assert.ok(context.solve(alone, { minPartLoadPercent: 40 }).rows[0].partLoadVelocityMS > 0);
  // Höchstens der größte Durchfluss der Lastfälle.
  const capped = suctionRow(context.solve(doubled({ riserSmallSizeId: '22x1', riserLargeSizeId: '35x1.5' }), { minPartLoadPercent: 100, simultaneity: 0 }));
  assert.ok(capped.partLoadVelocityMS <= capped.riserSmallVelocityMS * 1.02);
});

test('minimale Teillast wird auf ihren Bereich geprüft', () => {
  for (const value of [0, 101, -5]) {
    assert.throws(() => context.solve(tree(), { minPartLoadPercent: value }), error => error.field === 'minPartLoadPercent' && /1 bis 100/.test(error.message));
    assert.ok(engine.precheck(tree(), 1, { ...defaults, minPartLoadPercent: value }).some(item => item.field === 'minPartLoadPercent'));
  }
  assert.equal(engine.precheck(tree(), 1, { ...defaults, minPartLoadPercent: null }).length, 0);
  assert.equal(engine.precheck(tree(), 1, { ...defaults, minPartLoadPercent: 25 }).length, 0);
});
