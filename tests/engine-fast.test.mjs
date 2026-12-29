import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { defaults } from './helpers/engine.mjs';

const project = (length, thermal) => ({ nodes: [{ id: 'start', type: 'start', x: 0, y: 0 }, { id: 'cold', type: 'endpoint', name: 'Kühlstelle', x: length, y: 0, coolingKW: 2 }],
  edges: [{ id: 'pipe', from: 'start', to: 'cold', points: [{ x: 0, y: 0 }, { x: length, y: 0 }], thermal }] });
const compare = (settings, plan = project(4)) => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./helpers/fast-path-worker.mjs', import.meta.url), { workerData: { project: plan, settings } });
  worker.once('message', resolve);
  worker.once('error', reject);
});

const close = (interpolated, direct) => {
  assert.equal(interpolated.valid, direct.valid);
  assert.deepEqual(interpolated.sizes, direct.sizes);
  direct.endpoints.forEach((expected, i) => {
    for (const field of ['suctionK', 'liquidK', 'remainingSubcoolingK'])
      assert.ok(Math.abs(interpolated.endpoints[i][field] - expected[field]) < 0.05, `${field}: ${interpolated.endpoints[i][field]} statt ${expected[field]}`);
  });
  direct.flows.forEach((flow, i) => assert.ok(Math.abs(interpolated.flows[i] / flow - 1) < 1e-3));
};

// Die direkte Rechnung dauert je Gemisch mehrere Sekunden; die Fälle laufen deshalb nebeneinander.
test('Fast-Path bleibt nahe am direkten Solver', { concurrency: true }, async t => {
  const cases = [...['R134A', 'R404A', 'R407C', 'R449A', 'R452A'].map(fluid => ({ fluid })), { fluid: 'R513A', usefulSuperheatK: 6 }];
  await Promise.all(cases.map(item => t.test(`${item.fluid}${item.usefulSuperheatK ? ' mit Nutzüberhitzung' : ''}`, async () => {
    const { active, direct, interpolated } = await compare({ ...defaults, simultaneity: 0.5, minVelocityMS: 0, designPressureBar: 24, ...item });
    assert.ok(active);
    close(interpolated, direct);
  })).concat(t.test('R134A mit großem Druckverlust und Verlustgrenze über 5 K', async () => {
    const { active, direct, interpolated } = await compare({ ...defaults, fluid: 'R134A', suctionLimitK: 6, simultaneity: 0.5, minVelocityMS: 0, designPressureBar: 24 },
      project(40, { suction: { mode: 'manual', sizeId: '10x1' } }));
    assert.ok(active);
    assert.ok(interpolated.endpoints[0].suctionPressureBar > 1.8 * interpolated.startPressureBar, 'Druck jenseits der festen Gastabelle');
    close(interpolated, direct);
    // Der Rückfall auf CoolProp machte solche Netze langsam, nicht falsch.
    assert.equal(interpolated.fallbacks, 0);
  })));
});
