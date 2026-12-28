import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const context = {};
context.globalThis = context;
runInContext(readFileSync(new URL('../src/riser-figure.js', import.meta.url), 'utf8'), createContext(context));
const { draw } = context.RohrRunnerRiserFigure;
const names = { mainLabel: 'SL 54 × 1,5 mm', from: 'T-1', to: 'Start' };
const double = (extra = {}) => draw({ double: true, mainMm: 54, smallMm: 28, largeMm: 42, ...names, ...extra });
const single = (extra = {}) => draw({ double: false, mainMm: 54, largeMm: 42, ...names, ...extra });
const count = (svg, pattern) => [...svg.matchAll(pattern)].length;
const lines = (svg, state) => [...svg.matchAll(new RegExp(`<path class="rf-line rf-${state}" d="([^"]+)"`, 'g'))].map(match => match[1]);
// Kleinster und größter Wert je Achse eines Umrisses
const box = path => {
  const points = [...path.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(match => [Number(match[1]), Number(match[2])]);
  return { left: Math.min(...points.map(p => p[0])), right: Math.max(...points.map(p => p[0])), top: Math.min(...points.map(p => p[1])), bottom: Math.max(...points.map(p => p[1])) };
};

test('Rohrdurchmesser stehen im echten Verhältnis und bleiben bei allen Kataloggrößen gültig', () => {
  const catalog = JSON.parse(readFileSync(new URL('../data/pipe-catalog.json', import.meta.url), 'utf8'));
  for (const id of ['cuprofrio-metric', 'k65-inch-120bar']) {
    const sizes = catalog.series.find(series => series.id === id).sizes.map(size => size.odMm);
    for (const mainMm of sizes)
      for (const narrow of [false, true])
        for (const result of [double({ mainMm, smallMm: sizes[0], largeMm: mainMm, narrow }), double({ mainMm, smallMm: mainMm, largeMm: mainMm, narrow }), single({ mainMm, largeMm: sizes[0], narrow })]) {
          assert.doesNotMatch(result.svg, /NaN|undefined|Infinity/, `${id} ${mainMm}`);
          for (const { left, top } of Object.values(result.spots)) assert.ok(left >= 0 && left < 100 && top >= 0 && top < 100, `${id} ${mainMm}`);
        }
  }
  // Senkrechte Steigrohre: Breite des längsten Bauteils je Leitung
  const pipeWidth = (svg, state) => lines(svg, state).map(box).sort((a, b) => b.bottom - b.top - (a.bottom - a.top))[0];
  const { svg } = double({ smallState: 'low', largeState: 'ok' }), small = pipeWidth(svg, 'low'), large = pipeWidth(svg, 'ok');
  assert.ok(Math.abs((small.right - small.left) / (large.right - large.left) - 28 / 42) < 0.01);
  const wider = pipeWidth(double({ smallMm: 35, smallState: 'low', largeState: 'ok' }).svg, 'low');
  assert.ok(wider.right - wider.left > small.right - small.left, 'eine größere Auswahl zeichnet ein dickeres Rohr');
});

test('Bögen und Absatznippel sind i/a, das untere T-Stück ersetzt den ersten Bogen', () => {
  const { svg } = double({ smallState: 'low', largeState: 'ok' });
  // Große Leitung: Nippel, zwei Bögen, Steigrohr, drei Bögen, Nippel; das Steigrohr hat als einziges keine Muffe.
  assert.equal(lines(svg, 'ok').length, 8);
  assert.equal(count(svg, /rf-stop rf-ok/g), 7, 'jedes Fitting hat genau eine Muffe');
  // Kleine Leitung: Nippel, Rohr, Bogen, Rohr, Bogen, Rohr, Nippel; zwei Rohre sind am Ende aufgeweitet.
  assert.equal(lines(svg, 'low').length, 7);
  assert.equal(count(svg, /rf-stop rf-low/g), 6);
  assert.equal(count(svg, /rotate\(-90\)"\/>/g), 2, 'unteres T-Stück hochkant: Füllung und Kontur');
  // Gleiche Größe wie die Saugleitung braucht keine Absatznippel.
  assert.equal(lines(double({ largeMm: 54, largeState: 'ok' }).svg, 'ok').length, 6);
  // Einfache Steigleitung ohne T-Stück: drei Bögen unten, Rohr, drei Bögen oben, zwei Nippel
  const plain = single({ largeState: 'ok' }).svg;
  assert.equal(lines(plain, 'ok').length, 9);
  assert.equal(count(plain, /rotate\(-90\)"\/>/g), 0);
});

test('untere Bögen stecken ohne gerades Zwischenstück ineinander', () => {
  for (const largeMm of [16, 28, 42, 54]) {
    // Vor den Bögen steht der Absatznippel, wenn die Leitung kleiner als die Saugleitung ist.
    const [first, second] = lines(double({ largeMm, largeState: 'ok' }).svg, 'ok').slice(largeMm === 54 ? 0 : 1);
    const a = box(first), b = box(second);
    // Beide Bögen zusammen sind so breit wie ein Halbkreis: Abstand der Rohrachsen gleich zweimal Bogenradius.
    const w = Math.max(5.5, largeMm * Math.min(0.46, 25 / 54)), radius = Math.max(14, w * 1.2), wide = w + Math.max(3.4, w * 0.2);
    assert.ok(Math.abs(b.right - a.left - (2 * radius + w / 2 + wide / 2)) < 0.6, `${largeMm} mm`);
  }
});

test('Farben, Öl und Namen folgen den übergebenen Werten', () => {
  const sealed = double({ smallState: 'low', largeState: 'ok', oil: 'sealed' }).svg, pool = single({ largeState: 'low', oil: 'pool' }).svg, idle = double().svg;
  assert.match(sealed, /rf-oil-level/);
  assert.match(pool, /rf-oil"/);
  assert.doesNotMatch(pool, /rf-oil-level/);
  assert.doesNotMatch(idle, /rf-oil|rf-ok|rf-low/, 'ohne Ergebnis bleibt die Zeichnung neutral');
  // Mehrere Zeichnungen dürfen sich keinen Ausschnitt teilen.
  assert.notEqual(sealed.match(/clipPath id="([^"]+)"/)[1], pool.match(/clipPath id="([^"]+)"/)[1]);
  const hostile = double({ from: '<img src=x onerror=alert(1)>', to: '"><script>', mainLabel: 'SL 3/8" & <b>' }).svg;
  assert.doesNotMatch(hostile, /<img|<script|<b>/);
  assert.match(double({ to: 'Verbundanlage im Technikraum Untergeschoss Nord' }).svg, /Richtung Verbund[^<]*…</);
});
