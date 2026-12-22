// Rechenkern mit CoolProp in einer eigenen Umgebung, ohne Browser.
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const root = new URL('../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

export const catalog = JSON.parse(read('data/pipe-catalog.json'));
export const defaults = {
  mode: 'refrigerant', fluid: 'R513A', simultaneity: 1, evaporationC: -10, condensationC: 45, superheatK: 25,
  subcoolingK: 2, suctionLimitK: 2, liquidLimitK: 1, minVelocityMS: 7, maxVelocityMS: 30, designPressureBar: 28,
  roughnessMicroM: 1.5, fittingsFactor: 1.5, viscosityMarginPercent: 15
};

export async function loadEngine() {
  const context = { console, WebAssembly, Uint8Array, ArrayBuffer, URL, TextDecoder, TextEncoder, atob,
    crypto: webcrypto, setTimeout, clearTimeout, location: { href: new URL('index.html', root).href } };
  context.window = context;
  context.document = { currentScript: { src: new URL('src/stoffdaten.js', root).href }, baseURI: new URL('index.html', root).href };
  const vm = createContext(context);
  for (const path of ['vendor/coolprop/coolprop-local.js', 'data/secondary-fluids.js', 'src/stoffdaten.js', 'src/fast-data.js', 'src/engine.js'])
    runInContext(read(path), vm, { filename: path });
  await context.RohrStoffdaten.load();
  context.solve = (project, settings = {}, calibration = 1) =>
    context.RohrRunnerEngine.calculate(project, calibration, { ...defaults, ...settings }, context.RohrStoffdaten, catalog);
  return context;
}
