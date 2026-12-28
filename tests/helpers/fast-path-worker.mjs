// Vergleicht für ein Kältemittel die Stützpunkttabelle mit der direkten CoolProp-Rechnung.
import { parentPort, workerData } from 'node:worker_threads';
import { loadEngine } from './engine.mjs';

const context = await loadEngine(), fast = context.RohrnetzFastData, { project, settings } = workerData;
const pick = result => ({ valid: result.valid, sizes: Array.from(result.rows, row => row.sizeId),
  endpoints: Array.from(result.endpoints, end => ({ suctionK: end.suctionK, liquidK: end.liquidK, remainingSubcoolingK: end.remainingSubcoolingK })),
  flows: Array.from(result.rows, row => row.flowKgS) });
const active = fast.create(context.RohrStoffdaten, settings) !== context.RohrStoffdaten;
context.RohrnetzFastData = null;
const direct = pick(context.solve(project, settings));
context.RohrnetzFastData = fast;
parentPort.postMessage({ active, direct, interpolated: pick(context.solve(project, settings)) });
