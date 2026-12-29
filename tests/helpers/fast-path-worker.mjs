// Vergleicht für ein Kältemittel die Stützpunkttabelle mit der direkten CoolProp-Rechnung.
import { parentPort, workerData } from 'node:worker_threads';
import { loadEngine } from './engine.mjs';

const context = await loadEngine(), fast = context.RohrnetzFastData, { project, settings } = workerData;
let fallbacks = 0;
const coolProp = context.RohrStoffdaten;
context.RohrStoffdaten = Object.freeze({ ...coolProp, saturationAtPressure: (...args) => { fallbacks++; return coolProp.saturationAtPressure(...args); } });
const pick = result => ({ valid: result.valid, sizes: Array.from(result.rows, row => row.sizeId),
  startPressureBar: coolProp.saturationAtTemperature(settings.fluid, settings.evaporationC + 273.15).dewPressurePa / 1e5,
  endpoints: Array.from(result.endpoints, end => ({ suctionK: end.suctionK, liquidK: end.liquidK, remainingSubcoolingK: end.remainingSubcoolingK, suctionPressureBar: end.suctionPressureBar })),
  flows: Array.from(result.rows, row => row.flowKgS), fallbacks });
const active = fast.create(context.RohrStoffdaten, settings) !== context.RohrStoffdaten;
context.RohrnetzFastData = null;
const direct = pick(context.solve(project, settings));
context.RohrnetzFastData = fast;
fallbacks = 0;
parentPort.postMessage({ active, direct, interpolated: pick(context.solve(project, settings)) });
