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
