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
  assert.match(issue.message, /^Doppelte Steigleitung T-1 ↔ Start: Läuft nur Klein/);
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
  assert.equal(full.partLoadVelocityMS, undefined, 'ohne Spielraum nach unten gibt es keine Teillast');
  assert.ok(Math.abs(half.partLoadVelocityMS / full.riserVelocityMinMS - 0.5) < 0.01);
  assert.ok(Math.abs(third.partLoadVelocityMS / full.riserVelocityMinMS - 0.3) < 0.01);
  assert.ok(Math.abs(third.partLoadKW - 7.2) < 1e-9);
  // 4 von 24 kW entsprechen dem Einzelbetrieb der kleinen Kühlstelle.
  assert.ok(Math.abs(suctionRow(at(100 * 4 / 24)).partLoadVelocityMS / suctionRow(context.solve(tree())).partLoadVelocityMS - 1) < 0.01);
  const single = at(30), issue = single.issues.find(item => item.type === 'oil-return');
  assert.equal(single.valid, false);
  assert.equal(single.notices.length, 0);
  assert.equal(issue.severity, 'check');
  assert.equal(issue.targetId, undefined);
  assert.match(issue.message, /^Steigleitung T-1 ↔ Start: Bei minimaler Teillast von 30 % \(7,2 kW\) sinkt die Geschwindigkeit auf 4,\d m\/s \(Mindestwert 7 m\/s\)/);
  assert.ok(single.model.assumptions.some(text => /kleinsten Verbundleistung von 30 % der Gesamtleistung/.test(text)));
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
  assert.match(weak.issues[0].message, /^Doppelte Steigleitung T-1 ↔ Start: Bei minimaler Teillast von 10 % \(2,4 kW\) erreicht die kleine Leitung allein/);
});

// 40 kW: Der Hauptstrang m trägt alles, am Zwischenstrang z hängen K2 bis K4, k1 ist ein Kühlstellenanschluss.
const branched = (loads = [26, 3, 5, 6]) => {
  const at = (x, y) => ({ x, y }), pipe = (id, from, to, a, b, riser) => ({ id, from, to, points: [a, b], ...(riser ? { suctionRiser: true, riserLengthM: 4 } : {}) });
  const s = at(0, 0), t1 = at(10, 0), t2 = at(20, 0), t3 = at(30, 0), ends = [at(10, 10), at(20, 10), at(30, 10), at(40, 0)];
  return {
    nodes: [{ id: 's', type: 'start', name: 'Start', ...s }, ...[t1, t2, t3].map((point, i) => ({ id: `t${i + 1}`, type: 'junction', name: `T-${i + 1}`, ...point })),
      ...ends.map((point, i) => ({ id: `k${i + 1}`, type: 'endpoint', name: `K${i + 1}`, coolingKW: loads[i], ...point }))],
    edges: [pipe('m', 's', 't1', s, t1, true), pipe('z', 't1', 't2', t1, t2, true), pipe('y', 't2', 't3', t2, t3), pipe('e1', 't1', 'k1', t1, ends[0], true),
      pipe('e2', 't2', 'k2', t2, ends[1]), pipe('e3', 't3', 'k3', t3, ends[2]), pipe('e4', 't3', 'k4', t3, ends[3])]
  };
};
const partLoads = (loads, settings) => {
  const result = context.solve(branched(loads), settings);
  return Object.fromEntries(['m', 'z', 'e1'].map(id => [id, result.rows.find(row => row.edgeId === id && row.type === 'suction').partLoadKW]));
};

test('kleinste Verbundleistung gilt am Hauptstrang und begrenzt Zwischenstränge nur nach unten', () => {
  const minPartLoadPercent = 25;
  // Hauptstrang 25 % von 40 kW; im Zwischenstrang liefe allein K2 mit 3 kW, weniger als 10 kW gibt es aber nicht.
  assert.deepEqual(partLoads(undefined, { minPartLoadPercent }), { m: 10, z: 10, e1: undefined });
  // Ohne Vorgabe läuft jeweils nur die kleinste Kühlstelle.
  assert.deepEqual(partLoads(undefined, {}), { m: 3, z: 3, e1: undefined });
  // Größere Kühlstellen laufen mit 100 %; nur am Hauptstrang gilt der Prozentwert auch dann.
  assert.deepEqual(partLoads([12, 12, 12, 12], { minPartLoadPercent }), { m: 12, z: 12, e1: undefined });
  assert.deepEqual(partLoads([16, 14, 12, 18], { minPartLoadPercent: 10 }), { m: 6, z: 12, e1: undefined });
  // Hängt am Strang weniger als die kleinste Verbundleistung, läuft er immer voll.
  assert.deepEqual(partLoads([32, 2, 3, 3], { minPartLoadPercent }), { m: 10, z: undefined, e1: undefined });
});

test('kleinste Verbundleistung hängt nicht von der Gleichzeitigkeit ab und lässt Kühlstellen unverändert', () => {
  for (const simultaneity of [1, 0.6]) assert.equal(partLoads(undefined, { minPartLoadPercent: 25, simultaneity }).m, 10);
  for (const simultaneity of [1, 0.5, 0]) {
    const plain = context.solve(branched(), { simultaneity }), given = context.solve(branched(), { simultaneity, minPartLoadPercent: 25 });
    assert.deepEqual(given.endpoints, plain.endpoints, 'Kühlstellenwerte');
    assert.deepEqual(given.rows.map(row => [row.sizeId, row.velocityMS, row.temperatureDropK]), plain.rows.map(row => [row.sizeId, row.velocityMS, row.temperatureDropK]), 'Rohrwahl');
  }
  // Lastfälle unter der kleinsten Verbundleistung zählen für die Steigleitung nicht: Bei Gleichzeitigkeit 0 liefe sonst K2 mit 3 kW.
  const main = settings => context.solve(branched(), { simultaneity: 0, ...settings }).rows.find(row => row.edgeId === 'm' && row.type === 'suction').riserVelocityMinMS;
  assert.ok(Math.abs(main({ minPartLoadPercent: 25 }) / main({}) - 26 / 3) < 0.3);
});

test('minimale Teillast wird auf ihren Bereich geprüft', () => {
  for (const value of [0, 101, -5]) {
    assert.throws(() => context.solve(tree(), { minPartLoadPercent: value }), error => error.field === 'minPartLoadPercent' && /1 bis 100/.test(error.message));
    assert.ok(engine.precheck(tree(), 1, { ...defaults, minPartLoadPercent: value }).some(item => item.field === 'minPartLoadPercent'));
  }
  assert.equal(engine.precheck(tree(), 1, { ...defaults, minPartLoadPercent: null }).length, 0);
  assert.equal(engine.precheck(tree(), 1, { ...defaults, minPartLoadPercent: 25 }).length, 0);
});

const issuesAt = (result, type) => result.issues.filter(issue => issue.type === type && issue.edgeId === 'm');
const withRiser = extra => { const project = tree(); Object.assign(project.edges[0], extra); return project; };

// Eine Engstelle von 1 m genügt für die Überschreitung. Länger fiele der Druck so weit, dass statt der Stoffwerttabellen
// CoolProp rechnet: Das dauert je Netz rund 10 s und prüft hier nichts zusätzlich.
test('zu schnelle Steigleitung ist ein eigener Mangel, die Rohrstrecke zeigt nur ihr eigenes Rohr', () => {
  const free = context.solve(tree()), result = context.solve(withRiser({ riserSizeId: '22x1', riserLengthM: 1 }), { suctionLimitK: 4 }), row = suctionRow(result);
  const [issue, ...others] = issuesAt(result, 'riser-velocity');
  assert.equal(others.length, 0);
  assert.deepEqual([result.valid, result.issues.length], [false, 1], 'einziger Mangel');
  assert.equal(issue.severity, 'critical');
  assert.equal(issue.targetIds, undefined, 'Kühlstellen dahinter werden nicht markiert');
  assert.equal(issue.value, row.riserVelocityMaxMS);
  assert.ok(row.riserVelocityMaxMS > defaults.maxVelocityMS && row.riserVelocityMaxMS >= row.riserVelocityMinMS);
  assert.match(issue.message, /^Steigleitung T-1 ↔ Start: Sauggasgeschwindigkeit [\d,]+ m\/s überschreitet 30 m\/s\.$/);
  assert.match(issue.detail, /^Volllast [\d,]+ m\/s, über 30 m\/s$/);
  assert.equal(issuesAt(result, 'velocity').length, 0, 'das Saugrohr selbst ist nicht zu schnell');
  assert.ok(row.velocityMS < defaults.maxVelocityMS);
  assert.ok(suctionRow(free).riserVelocityMaxMS <= defaults.maxVelocityMS);
  // Umgekehrt meldet ein zu enges Saugrohr weiterhin die Rohrstrecke.
  const narrow = tree();
  delete narrow.edges[0].suctionRiser;
  narrow.nodes.forEach(node => { if (node.x >= 10) node.x -= 9; });
  narrow.edges.forEach(edge => edge.points.forEach(point => { if (point.x >= 10) point.x -= 9; }));
  narrow.edges[0].thermal = { suction: { mode: 'manual', sizeId: '22x1' } };
  const pipe = context.solve(narrow, { suctionLimitK: 4 });
  assert.equal(issuesAt(pipe, 'velocity').length, 1);
  assert.match(issuesAt(pipe, 'velocity')[0].message, /^Leitung T-1 ↔ Start: /);
  assert.equal(issuesAt(pipe, 'riser-velocity').length, 0);
});

test('doppelte Steigleitung: Höchstgeschwindigkeit gilt für beide Leitungen und für die Teillast', () => {
  // Bei Volllast sind beide Leitungen langsam genug, allein ist die kleine zu schnell.
  const part = context.solve(doubled({ riserSmallSizeId: '15x1', riserLargeSizeId: '35x1.5' }), { minPartLoadPercent: 25 }), row = suctionRow(part);
  const [issue, ...others] = issuesAt(part, 'riser-velocity');
  assert.equal(others.length, 0);
  assert.equal(part.valid, false);
  assert.equal(issue.severity, 'check');
  assert.ok(row.riserVelocityMaxMS <= defaults.maxVelocityMS && row.partLoadVelocityMaxMS > defaults.maxVelocityMS);
  assert.match(issue.detail, /^Teillast \(6,0 kW\) [\d,]+ m\/s, über 30 m\/s$/);
  assert.match(issue.message, /in der kleinen Leitung auf [\d,]+ m\/s \(Höchstwert 30 m\/s\)/);
  assert.equal(part.notices.length, 0);
  // Beide Leitungen zu eng: gemeldet wird die schnellere.
  const full = context.solve(doubled({ riserSmallSizeId: '15x1', riserLargeSizeId: '18x1', riserLengthM: 1 }), { suctionLimitK: 4 }), fast = suctionRow(full);
  assert.equal(issuesAt(full, 'riser-velocity')[0].severity, 'critical');
  assert.equal(fast.riserVelocityMaxMS, Math.max(fast.riserSmallVelocityMaxMS, fast.riserLargeVelocityMaxMS));
  assert.match(issuesAt(full, 'riser-velocity')[0].message, /\(beide Leitungen offen\)/);
});

test('Lastfälle ohne Durchfluss verfälschen die Höchstgeschwindigkeit nicht', () => {
  for (const simultaneity of [0, 0.5]) {
    const result = context.solve(withRiser({ riserSizeId: '28x1.5' }), { simultaneity });
    assert.ok(result.rows.filter(row => row.riserLengthM > 0).every(row => row.riserVelocityMaxMS > 0), String(simultaneity));
    assert.ok(result.rows.every(row => row.velocityMS > 0));
  }
  const branch = tree();
  Object.assign(branch.edges[2], { suctionRiser: true, riserLengthM: 3 });
  const row = context.solve(branch, { simultaneity: 0 }).rows.find(item => item.edgeId === 'y' && item.type === 'suction');
  assert.ok(row.riserVelocityMaxMS > 0);
});

test('Größenvorschlag hält die Höchstgeschwindigkeit ein, wenn der Katalog es zulässt', () => {
  const proposal = (loads, settings) => {
    const project = doubled();
    [project.nodes[2].coolingKW, project.nodes[3].coolingKW] = loads;
    return context.solve(project, settings);
  };
  // Ohne Rücksicht auf die Höchstgeschwindigkeit lägen alle drei Vorschläge darüber.
  for (const [loads, maxVelocityMS, fluid] of [[[20, 4], 15, 'R513A'], [[100, 10], 20, 'R513A'], [[40, 5], 20, 'R448A']]) {
    const result = proposal(loads, { maxVelocityMS, fluid }), row = suctionRow(result);
    assert.equal(issuesAt(result, 'riser-velocity').length, 0, `${loads} kW: ${row.riserSizeId} + ${row.riserLargeSizeId} mit ${row.riserVelocityMaxMS} / ${row.partLoadVelocityMaxMS} m/s`);
    assert.equal(issuesAt(result, 'oil-return').length, 0, `${loads} kW`);
  }
  // Gibt es kein passendes Paar, bleibt es beim Vorschlag nach der Mindestgeschwindigkeit samt Meldung.
  const none = proposal([10, 3], { maxVelocityMS: 12 });
  assert.equal(issuesAt(none, 'riser-velocity').length, 1);
  assert.equal(issuesAt(none, 'oil-return').length, 0);
});

test('zu niedrige Höchstgeschwindigkeit wird gemeldet statt die Berechnung abzubrechen', () => {
  const project = tree();
  delete project.edges[0].suctionRiser;
  [project.nodes[2].coolingKW, project.nodes[3].coolingKW] = [60, 30];
  const result = context.solve(project, { maxVelocityMS: 12 });
  assert.equal(suctionRow(result).sizeId, '76.1x2', 'größte Größe des Katalogs');
  assert.equal(issuesAt(result, 'velocity').length, 1);
});
