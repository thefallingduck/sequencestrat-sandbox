'use strict';
// Tests for the short sea-level cycle's shape (seaLevelBoxiness, seaLevelRiseFraction) and the
// "Highstand-dominated" preset. Run: node --test tests/shapes.test.js   (from the repo root)

const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const S = require(path.join(__dirname, '..', 'seqstrat.js'));
const { tractVolumes } = require(path.join(__dirname, '..', 'tools', 'shapes', 'tractvol.js'));

const base = Object.assign({}, S.DEFAULTS, { seaLevelStart: 0, seaLevelAmplitude: 10, seaLevelPeriod: 100000 });
const E = (o, t) => S.eustasy(Object.assign({}, base, o), t);
const ts = Array.from({ length: 401 }, (_, i) => i * 1000);   // 0..400 kyr, four cycles

test('defaults give exactly the plain sine', () => {
  assert.equal(S.DEFAULTS.seaLevelBoxiness, 0);
  assert.equal(S.DEFAULTS.seaLevelRiseFraction, 0.5);
  const plain = Object.assign({}, base); delete plain.seaLevelBoxiness; delete plain.seaLevelRiseFraction;
  for (const t of ts) assert.equal(E({}, t), S.eustasy(plain, t));
});

test('every shape stays within +/- amplitude and starts at the same level, rising', () => {
  for (const k of [0, 1, 3, 5]) for (const r of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const o = { seaLevelBoxiness: k, seaLevelRiseFraction: r };
    for (const t of ts) assert.ok(Math.abs(E(o, t)) <= 10 + 1e-9, JSON.stringify(o) + ' t=' + t);
    assert.ok(Math.abs(E(o, 0)) < 1e-9, 'starts at 0 for ' + JSON.stringify(o));
    assert.ok(E(o, 1000) > E(o, 0), 'rising at the start for ' + JSON.stringify(o));
  }
});

test('time spent rising matches seaLevelRiseFraction', () => {
  for (const r of [0.2, 0.5, 0.8]) {
    const o = { seaLevelRiseFraction: r };
    let rising = 0; const n = 4000;
    for (let i = 0; i < n; i++) { const t = i * 100; if (E(o, t + 50) > E(o, t - 50)) rising++; }   // 4 cycles at 100 yr steps
    assert.ok(Math.abs(rising / n - r) < 0.01, 'r=' + r + ' measured ' + rising / n);
  }
});

test('boxiness lengthens the time near highstand and lowstand', () => {
  const near = (o) => ts.filter(t => Math.abs(E(o, t)) > 8).length / ts.length;
  const sine = near({}), boxy = near({ seaLevelBoxiness: 3 });
  assert.ok(sine < 0.45 && boxy > 0.75, 'share of time beyond 80% of amplitude: sine ' + sine + ', boxy ' + boxy);
});

test('the shaped curve is continuous (no jumps at the warp joins)', () => {
  const o = { seaLevelBoxiness: 4, seaLevelRiseFraction: 0.85 };
  for (let t = 0; t < 200000; t += 50) assert.ok(Math.abs(E(o, t + 50) - E(o, t)) < 1, 't=' + t);
});

test('"Highstand-dominated" preset: HST holds the most preserved sediment and more than the FSST', () => {
  // same settings as the 'hst' preset in index.html
  const p = Object.assign({}, S.DEFAULTS, { seaLevelAmplitude: 4, seaLevelBoxiness: 2, seaLevelRiseFraction: 0.8, subsidenceMax: 0.5, sedimentSupply: 40 });
  const r = S.simulate(p), sh = tractVolumes(r).share;
  assert.ok(r.massBalance.error < 1e-9, 'mass balance ' + r.massBalance.error);
  assert.ok(sh.HST >= 2 * sh.FSST, 'HST ' + sh.HST + ' vs FSST ' + sh.FSST);
  assert.ok(sh.HST >= sh.TST && sh.HST >= sh.LST, JSON.stringify(sh));
});
