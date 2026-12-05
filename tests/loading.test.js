'use strict';
// Tests for sediment-loading subsidence (local Airy isostasy and elastic-plate flexure).
// Run: node --test tests/loading.test.js   (from the repo root)

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const S = require(path.join(__dirname, '..', 'seqstrat.js'));
const P = (o) => Object.assign({}, S.DEFAULTS, o);
const f = (p) => (p.sedimentDensity - p.waterDensity) / (p.mantleDensity - p.waterDensity);

let off, airy, airyFast, flex;
before(() => {
  off = S.simulate(P({}));
  airy = S.simulate(P({ sedimentLoading: true }));
  airyFast = S.simulate(P({ sedimentLoading: true, loadResponseTime: 1000 }));
  flex = S.simulate(P({ sedimentLoading: true, elasticThickness: 20 }));
});

test('loading is off by default and then changes nothing', () => {
  assert.equal(S.DEFAULTS.sedimentLoading, false);
  assert.equal(off.loadDeflection, null);
  const explicit = S.simulate(P({ sedimentLoading: false, elasticThickness: 30 }));
  assert.deepEqual(Array.from(explicit.surface), Array.from(off.surface));
});

test('mass balance holds with loading on', () => {
  for (const r of [airy, airyFast, flex]) assert.ok(r.massBalance.error < 1e-9, String(r.massBalance.error));
});

test('basement = tectonic-only basement minus the load deflection, column by column', () => {
  for (const r of [airy, flex]) {
    const p = r.params, top = S.eustasy(p, 0) + p.basementSlope * p.initialShoreline;
    for (let i = 0; i < r.x.length; i++) {
      const tect = top - p.basementSlope * r.x[i] - S.subsidenceRate(p, r.x[i]) * p.duration;
      assert.ok(Math.abs(r.basement[i] + r.loadDeflection[i] - tect) < 1e-3, 'i=' + i);
    }
  }
});

test('Airy: total load subsidence matches the isostatic prediction f x load', () => {
  // f = (2000-1025)/(3300-1025) = 0.43 m of sinking per metre of sediment. The response lags by
  // loadResponseTime, so the newest sediment is not yet fully compensated.
  for (const [r, lo] of [[airyFast, 0.99], [airy, 0.9]]) {
    let w = 0, L = 0;
    for (let i = 0; i < r.x.length; i++) { w += r.loadDeflection[i]; L += r.surface[i] - r.basement[i]; }
    const ratio = w / (f(r.params) * L);
    assert.ok(ratio > lo && ratio < 1.01, 'ratio ' + ratio);
  }
});

test('Airy is local: no sinking where there is no sediment', () => {
  for (let i = 0; i < airy.x.length; i++)
    if (airy.surface[i] - airy.basement[i] < 1e-9) assert.ok(Math.abs(airy.loadDeflection[i]) < 1e-6, 'i=' + i);
});

test('flexure spreads the load: shallower maximum, same total, and a bulge beyond the load', () => {
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  assert.ok(Math.max(...flex.loadDeflection) < 0.7 * Math.max(...airy.loadDeflection));
  assert.ok(Math.min(...flex.loadDeflection) < -0.05, 'no forebulge');
  const load = (r) => sum(Array.from(r.surface, (s, i) => s - r.basement[i]));
  const rf = sum(flex.loadDeflection) / (f(flex.params) * load(flex));
  assert.ok(rf > 0.85 && rf < 1.01, 'flexure total ratio ' + rf);
});

test('loading adds accommodation where the wedge sits: thicker sediment, less seaward shoreline', () => {
  const maxT = (r) => Math.max(...Array.from(r.surface, (s, i) => s - r.basement[i]));
  const maxShore = (r) => Math.max(...r.history.shorelineX);
  assert.ok(maxT(airy) > maxT(off));
  assert.ok(maxShore(airy) < maxShore(off) && maxShore(flex) < maxShore(off));
});

test('the Wheeler diagram gets the deflection at the end of every layer', () => {
  assert.equal(flex.loadDeflectionByLayer.length, flex.nLayers);
  assert.deepEqual(Array.from(flex.loadDeflectionByLayer[flex.nLayers - 1]), Array.from(flex.loadDeflection));
});
