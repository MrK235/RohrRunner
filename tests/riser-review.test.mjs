import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { loadEngine } from './helpers/engine.mjs';

const window = {};
runInNewContext(readFileSync(new URL('../src/riser-review.js', import.meta.url), 'utf8'), { window });
const { record, covers, assess, statement } = window.RohrRunnerRiserReview;
const slow = (value = 5.9, more = {}) => ({ type: 'oil-return', edgeId: 'e', severity: 'check', value, limit: 7, ...more });
const fast = (value = 31, more = {}) => ({ type: 'riser-velocity', edgeId: 'e', severity: 'critical', value, limit: 30, ...more });
const row = { edgeId: 'e', type: 'suction', riserSizeId: '28x1.5', riserLengthM: 4 };
const result = (issues, more = {}) => ({ valid: !issues.length, rows: [{ ...row, ...more }], issues });

test('Bestätigung gilt für dieselbe Steigleitung und nicht schlechtere Werte', () => {
  const review = record('e', result([slow()]));
  const holds = (issues, more) => covers(review, 'e', result(issues, more));
  assert.equal(holds([slow()]), true);
  assert.equal(holds([slow(6.4)]), true, 'besser als bestätigt');
  assert.equal(holds([slow(5.8)]), true, 'kleine Verschiebung durch Änderungen an anderer Stelle');
  assert.equal(holds([slow(5.7)]), false, 'langsamer als bestätigt');
  assert.equal(holds([slow(5.9, { limit: 8 })]), false, 'strengerer Mindestwert');
  assert.equal(holds([slow(5.9, { limit: 6 })]), true, 'milderer Mindestwert');
  assert.equal(holds([slow(5.9, { severity: 'critical' })]), false, 'inzwischen kritisch');
  assert.equal(holds([slow(), fast()]), false, 'ein weiterer Mangel ist nicht bestätigt');
  assert.equal(holds([slow()], { riserSizeId: '35x1.5' }), false, 'andere Rohrgröße');
  assert.equal(holds([slow()], { riserLengthM: 6 }), false, 'andere Länge');
  assert.equal(holds([slow()], { riserDouble: true, riserLargeSizeId: '35x1.5' }), false, 'andere Ausführung');
  assert.equal(covers(review, 'andere', result([slow()])), false);
});

test('Bestätigung einer zu schnellen Steigleitung und einer Teillast', () => {
  const quick = record('e', result([fast()]));
  assert.equal(covers(quick, 'e', result([fast(30.5)])), true);
  assert.equal(covers(quick, 'e', result([fast(31.3)])), false);
  assert.equal(covers(quick, 'e', result([fast(31, { limit: 25 })])), false, 'strengerer Höchstwert');
  const part = record('e', result([slow(5.9, { partLoad: true })]));
  assert.equal(covers(part, 'e', result([slow(5.9, { partLoad: true })])), true);
  assert.equal(covers(part, 'e', result([slow(5.9)])), false, 'nur die Teillast war bestätigt, nicht der Auslegungsfall');
});

test('Ohne Meldung gibt es nichts zu bestätigen, fehlerhafte Angaben gelten nicht', () => {
  assert.equal(record('e', result([])), null);
  assert.equal(record('fehlt', result([slow()])), null);
  assert.equal(covers(record('e', result([slow()])), 'e', result([])), false);
  for (const review of [undefined, null, true, {}, { issues: 'x' }, { sizeId: '28x1.5', lengthM: 4, issues: [null, {}, { type: 'oil-return' }] }])
    assert.equal(covers(review, 'e', result([slow()])), false, JSON.stringify(review));
});

test('Gesamtstand trennt offene und bestätigte Meldungen', () => {
  const both = { valid: false, rows: [row, { ...row, edgeId: 'f' }], issues: [slow(), slow(6, { edgeId: 'f' })] };
  const e = { id: 'e', riserReview: record('e', both) }, f = { id: 'f' };
  let state = assess([e, f], both);
  assert.deepEqual([state.state, state.open.length, state.confirmed.length], ['open', 1, 1]);
  state = assess([e, { ...f, riserReview: record('f', both) }], both);
  assert.deepEqual([state.state, state.open.length, state.confirmed.length], ['reviewed', 0, 2]);
  // Andere Grenzverletzungen derselben Strecke lassen sich damit nicht bestätigen.
  const pipe = { type: 'velocity', edgeId: 'e', severity: 'critical', value: 33, limit: 30 };
  state = assess([e], { ...result([slow(), pipe]) });
  assert.equal(state.state, 'open'); assert.equal(state.open[0], pipe);
  assert.equal(assess([e], result([])).state, 'valid');
  assert.equal(assess(undefined, { valid: false }).state, 'open', 'älteres Ergebnis ohne Meldungen');
  assert.equal(assess([e], null).state, 'valid');
});

test('Bestätigte Meldungen fordern nicht mehr zum Prüfen auf', () => {
  assert.equal(statement('Volllast 5,9 m/s, unter 7 m/s: Ölrückführung prüfen'), 'Volllast 5,9 m/s, unter 7 m/s');
  assert.equal(statement('Volllast 4,9 m/s, unter 7 m/s: Ölrückführung kritisch'), 'Volllast 4,9 m/s, unter 7 m/s: Ölrückführung kritisch');
  assert.equal(statement('Steigleitung A ↔ B: 5,9 m/s – Ölrückführung prüfen (unter 7 m/s).'), 'Steigleitung A ↔ B: 5,9 m/s (unter 7 m/s).');
  assert.equal(statement('… sinkt auf 5,9 m/s (Mindestwert 7 m/s). Ölrückführung prüfen.'), '… sinkt auf 5,9 m/s (Mindestwert 7 m/s).');
});

test('Bestätigung übersteht eine Neuberechnung und erlischt bei schlechterem Betriebspunkt', async () => {
  const { solve } = await loadEngine();
  const project = (kW, sizeId = '42x1.5') => ({
    nodes: [{ id: 's', type: 'start', name: 'Start', x: 0, y: 0 }, { id: 't', type: 'junction', name: 'T-1', x: 10, y: 0 },
      { id: 'a', type: 'endpoint', name: 'K1', x: 20, y: 0, coolingKW: kW }, { id: 'b', type: 'endpoint', name: 'K2', x: 10, y: 10, coolingKW: kW }],
    edges: [['e', 's', 't'], ['a', 't', 'a'], ['b', 't', 'b']].map(([id, from, to]) => ({ id, from, to,
      ...(id === 'e' ? { suctionRiser: true, riserLengthM: 4, riserSizeId: sizeId, thermal: { suction: { mode: 'manual', sizeId: '42x1.5' }, liquid: { mode: 'auto' } } } : {}) }))
  });
  const run = (...args) => solve(project(...args), { minPartLoadPercent: 50 }), slowIssue = result => result.issues.find(issue => issue.type === 'oil-return');
  const first = run(10), edges = [{ id: 'e', riserReview: JSON.parse(JSON.stringify(record('e', first))) }];
  assert.equal(slowIssue(first).partLoad, true, 'nur bei Teillast zu langsam');
  assert.equal(first.valid, false, 'der Solver meldet weiterhin jede Überschreitung');
  assert.equal(assess(edges, first).state, 'reviewed');
  assert.equal(assess(edges, run(10)).state, 'reviewed');
  assert.equal(assess(edges, run(8)).state, 'open', 'weniger Leistung, langsameres Gas');
  // Jetzt ist schon der Auslegungsfall zu langsam, obwohl der Wert über dem bestätigten Teillastwert liegt.
  const full = run(5);
  assert.equal(slowIssue(full).partLoad, undefined);
  assert.ok(slowIssue(full).value > slowIssue(first).value);
  assert.equal(assess(edges, full).state, 'open');
  assert.equal(assess(edges, run(10, '35x1.5')).state, 'valid', 'kleineres Rohr hält beide Grenzen ein');
});
