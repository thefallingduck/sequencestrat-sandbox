/*
 * seqstrat.js — a small 2D (dip-section) clastic stratigraphic forward model
 * for teaching sequence stratigraphy. Inspired by sedflux (Hutton & Syvitski 2008)
 * but deliberately simple: depth-dependent nonlinear diffusion of a single
 * sediment volume, with grain size assigned from depositional environment.
 *
 * Works in the browser (window.SeqStrat) and in Node (module.exports).
 *
 * Units: x in m, z in m, time in years, flux in m^2/yr (per unit width).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SeqStrat = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULTS = {
    // domain
    length: 300000,          // m (long enough that the far edge rarely matters)
    dx: 1000,                // m
    initialShoreline: 40000, // m, where sea level meets the basement at t=0
    topElevation: null,      // m, basement at x=0; derived from initialShoreline when null
    basementSlope: 0.0005,   // m/m, initial basement gradient
    // time
    duration: 240000,        // yr
    recordInterval: 1000,    // yr, one stratigraphic layer per interval
    // eustasy: E(t) = seaLevelStart + seaLevelTrend*t + sum of three sine cycles
    //   short cycle  (3rd-order-like):  seaLevelAmplitude/Period/Phase
    //   medium cycle (2nd-order-like):  seaLevelAmplitude2/Period2/Phase2
    //   long cycle   (1st-order-like):  seaLevelAmplitude3/Period3/Phase3
    // (timescales are compressed relative to real cycle orders, for teaching)
    seaLevelStart: 50,       // m
    seaLevelTrend: 0,        // m/kyr
    seaLevelAmplitude: 10,   // m
    seaLevelPeriod: 120000,  // yr
    seaLevelPhase: 0,        // radians
    // shape of the short cycle (defaults give the plain sine):
    //   seaLevelBoxiness k: 0 = sine; larger = flat highstands and lowstands joined by quick
    //     rises and falls, A*tanh(k*s)/tanh(k) with s the (warped) sine
    //   seaLevelRiseFraction r: share of each cycle spent rising (trough to peak); 0.5 = symmetric,
    //     0.2 = quick rise and slow fall (glacio-eustatic sawtooth), 0.8 = slow rise and quick fall
    seaLevelBoxiness: 0,
    seaLevelRiseFraction: 0.5,
    seaLevelAmplitude2: 0,   // m
    seaLevelPeriod2: 400000, // yr
    seaLevelPhase2: 0,       // radians
    seaLevelAmplitude3: 0,   // m
    seaLevelPeriod3: 1200000,// yr
    seaLevelPhase3: 0,       // radians
    seaLevelCurve: null,     // optional [[t_yr, z_m], ...] overrides the sine
    // tectonic subsidence: linear tilt seaward of a hinge
    subsidenceMax: 0.1,      // m/kyr at subsidenceRefX (rate keeps increasing linearly beyond)
    subsidenceRefX: 150000,  // m, where the rate equals subsidenceMax
    hingeX: 30000,           // m, no subsidence landward of this
    // sediment loading (isostasy): off by default. The crust sinks under the sediment pile.
    //   equilibrium deflection = load x (rhoSed - rhoWater) / (rhoMantle - rhoWater), spread
    //   over the flexural wavelength of an elastic plate of thickness elasticThickness
    //   (0 = local Airy isostasy), approached with e-folding time loadResponseTime.
    //   The new space this makes is filled by water (or later sediment, which loads in turn).
    sedimentLoading: false,
    elasticThickness: 0,     // km; 0 = local (Airy) isostasy, 5-50 km = flexure
    loadResponseTime: 10000, // yr
    sedimentDensity: 2000,   // kg/m3, bulk water-saturated sediment (~40% porosity)
    mantleDensity: 3300,     // kg/m3
    waterDensity: 1025,      // kg/m3
    // sediment supply and transport
    sedimentSupply: 15,      // m^2/yr entering at x=0
    supplyVariability: 0.6,  // 0..1, layer-to-layer flood pulses (makes interbedding)
    kFluvial: 80000,         // m^2/yr, subaerial (coastal plain) diffusivity
    fallIncision: 2,         // x kFluvial while relative sea level falls (valley-confined rivers cut down)
    fallRateRef: 0.15,       // m/kyr RSL fall at which fallIncision reaches full strength
    incisionMemory: 15000,   // yr, how long valley confinement persists after the fall slows
    kMarine: 40000,          // m^2/yr, diffusivity at the shoreline
    kDeep: 300,              // m^2/yr, background deep-water diffusivity
    waveBaseDepth: 8,        // m, e-folding depth of marine diffusivity
    // wave ravinement ("wave-base razor"): within the shoreface (from the shoreline out to
    // where depth reaches ravinementDepth along shorefaceGradient) marine transport relaxes
    // the bed toward the equilibrium shoreface profile instead of toward flat. A drowned,
    // gentle coastal plain is too shallow for that profile and is cut down; at stillstand the
    // shoreface sits at equilibrium and transport is neutral. The zone moves with the shoreline.
    ravinementDepth: 10,     // m, fair-weather wave base (0 turns wave erosion off)
    shorefaceGradient: 0.003,// m/m, equilibrium shoreface gradient
    // grain size: three fractions (sand, silt, clay) are transported separately. Each bed
    // stores how much of each it contains, erosion removes grains in proportion to what is at
    // the bed surface, and eroded grains keep their size wherever they are redeposited.
    fractionPhi: [3, 6, 9],          // phi of sand, silt, clay
    supplySand: 0.3,                 // fraction of supply that is sand
    supplySilt: 0.35,                // fraction that is silt (clay is the rest)
    floodSandiness: 0.2,             // flood pulses shift the supply toward sand by this much
    fluvialMobility: [1, 1.15, 1.3], // x kFluvial for each fraction (fines move more easily)
    marineDepthScale: [4, 8, 8],     // m, how far offshore each fraction is carried (e-folding depth)
    deepMobility: [0, 150, 300],     // m^2/yr, background deep-water transport of each fraction
    compRefresh: 1,                  // steps between bed-composition updates (1 = every step; larger is faster but noisier)
    compUpwind: 1,                   // 1 = grains come from the upstream cell (stable); 0.5 = centred (oscillates)
    activeLayer: 0.3                 // m, bed-surface mixing depth (at most the top 3 layers): sets what can move and is all that can be eroded in a time step
  };

  /* ---- portable exp and sin ----
     Math.exp and Math.sin differ in the last bits between JavaScript engines (e.g. Node 22
     vs Chrome 153), and the model amplifies such differences into visibly different runs.
     These versions use only + - * / and exact bit operations, so a run gives identical
     results in every browser and in Node (so lab keys computed in Node match the site). */
  // Endianness probe so the 2^k construction works on any platform.
  var _pmF64 = new Float64Array(1);
  var _pmU32 = new Uint32Array(_pmF64.buffer);
  _pmF64[0] = 1;
  var _pmHI = (_pmU32[1] === 0x3ff00000) ? 1 : 0; // index of the high word

  // Exact 2^k for -1022 <= k <= 1023 by writing the exponent field directly.
  function _pmPow2(k) {
    _pmU32[1 - _pmHI] = 0;
    _pmU32[_pmHI] = ((k + 1023) << 20) >>> 0;
    return _pmF64[0];
  }

  // e^(j/32 * ln2) for j = 0..31, built once with the series below (itself portable), so the
  // table is identical in every engine. Lets pexp use a short polynomial on a tiny interval.
  var _pmT = new Float64Array(32);
  (function () {
    var LN2 = 0.693147180559945309417232121458;
    for (var j = 0; j < 32; j++) {
      var r = j / 32 * LN2, term = 1, sum = 1;
      for (var n = 1; n < 30; n++) { term = term * r / n; sum = sum + term; }
      _pmT[j] = sum;
    }
  })();

  function pexp(x) {
    if (x !== x) return NaN;
    if (x > 709.78) return Infinity;
    if (x < -708) return 0;
    // Reduce: x = (32k + j) * ln2/32 + r, |r| <= ln2/64. The split constants have trailing zero
    // bits so n * LN2_32_HI is exact.
    var n = Math.round(x * 46.166241308446828);            // 32 / ln2
    // fdlibm's ln2 split (hi has trailing zero bits) divided by 32, which is exact
    var r = (x - n * (6.93147180369123816490e-01 / 32)) - n * (1.90821492927058770002e-10 / 32);
    var j = n & 31, k = (n - j) / 32;
    // e^r for |r| <= 0.0109: Taylor to degree 6 (error < 4e-18), Horner form
    var p = r * (1 + r * (0.5 + r * (0.16666666666666666 + r * (0.041666666666666664 +
            r * (0.0083333333333333332 + r * 0.0013888888888888889)))));
    var v = _pmT[j] + _pmT[j] * p;
    if (k > -1022 && k < 1023) return v * _pmPow2(k);
    var k1 = Math.floor(k / 2);
    return (v * _pmPow2(k1)) * _pmPow2(k - k1);
  }

  function psin(x) {
    if (x !== x || x === Infinity || x === -Infinity) return NaN;
    // Reduce: x = n*(pi/2) + r. Three-part pi/2 (33 trailing-zero-padded bits
    // each) keeps n*PIO2_1 and n*PIO2_2 exact for |n| < 2^20.
    var n = Math.round(x * 0.636619772367581343075535053490);
    var r = ((x - n * 1.57079632673412561417e+00) - n * 6.07710050630396597660e-11)
            - n * 2.02226624871116645580e-21;
    var r2 = r * r;
    var m = n - 4 * Math.floor(n / 4);       // n mod 4 in {0,1,2,3}
    var v;
    if (m === 0 || m === 2) {
      // sin(r), Taylor to degree 17 (odd), Horner in r2.
      var t = 2.8114572543455206e-15;          // 1/17!
      t = t * r2 - 7.6471637318198164e-13;     // 1/15!
      t = t * r2 + 1.6059043836821613e-10;     // 1/13!
      t = t * r2 - 2.5052108385441720e-8;      // 1/11!
      t = t * r2 + 2.7557319223985893e-6;      // 1/9!
      t = t * r2 - 0.00019841269841269841;     // 1/7!
      t = t * r2 + 0.0083333333333333332;      // 1/5!
      t = t * r2 - 0.16666666666666666;        // 1/3!
      v = r + r * r2 * t;
      return m === 0 ? v : -v;
    }
    // cos(r), Taylor to degree 16 (even), Horner in r2.
    var c = 4.7794773323873853e-14;            // 1/16!
    c = c * r2 - 1.1470745597729725e-11;       // 1/14!
    c = c * r2 + 2.0876756987868100e-9;        // 1/12!
    c = c * r2 - 2.7557319223985888e-7;        // 1/10!
    c = c * r2 + 0.000024801587301587302;      // 1/8!
    c = c * r2 - 0.0013888888888888889;        // 1/6!
    c = c * r2 + 0.041666666666666664;         // 1/4!
    v = 1 - r2 * (0.5 - r2 * c);
    return m === 1 ? v : -v;
  }

  function eustasy(p, t) {
    if (p.seaLevelCurve && p.seaLevelCurve.length > 1) {
      const c = p.seaLevelCurve;
      if (t <= c[0][0]) return c[0][1];
      for (let j = 1; j < c.length; j++) {
        if (t <= c[j][0]) {
          const f = (t - c[j - 1][0]) / (c[j][0] - c[j - 1][0]);
          return c[j - 1][1] + f * (c[j][1] - c[j - 1][1]);
        }
      }
      return c[c.length - 1][1];
    }
    const cyc = (A, P, ph) => (A && P > 0) ? A * psin(2 * Math.PI * t / P + (ph || 0)) : 0;
    return p.seaLevelStart + p.seaLevelTrend * t / 1000 +
      shapedCycle(p, t) +
      cyc(p.seaLevelAmplitude2, p.seaLevelPeriod2, p.seaLevelPhase2) +
      cyc(p.seaLevelAmplitude3, p.seaLevelPeriod3, p.seaLevelPhase3);
  }

  /* the short cycle, with optional shape. With seaLevelBoxiness 0 and seaLevelRiseFraction 0.5
     (the defaults) this is exactly the plain sine used before shapes existed. */
  function shapedCycle(p, t) {
    const A = p.seaLevelAmplitude, P = p.seaLevelPeriod;
    if (!A || !(P > 0)) return 0;
    const k = p.seaLevelBoxiness || 0, rf = p.seaLevelRiseFraction == null ? 0.5 : p.seaLevelRiseFraction;
    const th = 2 * Math.PI * t / P + (p.seaLevelPhase || 0);
    if (k <= 0 && rf === 0.5) return A * psin(th);
    let s;
    if (rf === 0.5) s = psin(th);
    else {
      // phase within the cycle measured from mid-rise (u = 0, where the plain sine starts with
      // phase 0), wrapped to [-0.5, 0.5). The plain sine rises for u in [-0.25, 0.25]. Warp u so
      // the rise takes the fraction r of the cycle, still centred on u = 0, so a run starts at
      // the same level and still rising whatever r is.
      const r = Math.min(0.95, Math.max(0.05, rf));
      let u = th / (2 * Math.PI);
      u -= Math.floor(u + 0.5);
      let w;
      if (u >= -r / 2 && u <= r / 2) w = 0.5 * u / r;                   // rising: [-r/2, r/2] -> [-1/4, 1/4]
      else { let d = u - r / 2; if (d < 0) d += 1;                      // falling: d in [0, 1-r)
        w = 0.25 + 0.5 * d / (1 - r); }                                 // -> [1/4, 3/4]
      s = psin(2 * Math.PI * w);
    }
    if (k > 0) { const e = pexp(-2 * k * Math.abs(s)), e1 = pexp(-2 * k);   // tanh from pexp: portable
      s = Math.sign(s) * ((1 - e) / (1 + e)) / ((1 - e1) / (1 + e1)); }
    return A * s;
  }

  /* Sediment loading. The load on each column is its sediment thickness (surface minus basement).
     Each record step: equilibrium deflection wEq = f * (K * L), with f = (rhoSed - rhoWater) /
     (rhoMantle - rhoWater) and K the line-load response of a continuous elastic plate,
     exp(-u)(cos u + sin u) with u = |x| / alpha, normalised to sum to 1 (so the total deflection
     equals the Airy total). elasticThickness 0 gives K = delta, i.e. local Airy isostasy.
     Within the step the deflection relaxes towards wEq with e-folding time loadResponseTime,
     lowering basement and surface together (it moves no sediment, so mass balance is unaffected). */
  function makeLoading(p, N, dx) {
    const f = (p.sedimentDensity - p.waterDensity) / (p.mantleDensity - p.waterDensity);
    const Te = Math.max(0, p.elasticThickness || 0) * 1000;       // m
    let kern = null;                                              // kern[j], j = 0..N-1 (symmetric)
    if (Te > 0) {
      const E = 7e10, nu = 0.25, g = 9.81;
      const D = E * Te * Te * Te / (12 * (1 - nu * nu));
      const alpha = Math.sqrt(Math.sqrt(4 * D / ((p.mantleDensity - p.waterDensity) * g)));   // ^(1/4); sqrt is exact everywhere
      const resp = (j) => { const u = j * dx / alpha; return pexp(-u) * (psin(u + Math.PI / 2) + psin(u)); };
      let total = resp(0);                                        // normalise over an infinite plate
      for (let j = 1; j * dx < 12 * alpha; j++) total += 2 * resp(j);
      kern = new Float64Array(N);
      for (let j = 0; j < N; j++) kern[j] = resp(j) / total;
    }
    const tau = Math.max(1, p.loadResponseTime || 1);
    const w = new Float64Array(N), wEq = new Float64Array(N), L = new Float64Array(N), w0 = new Float64Array(N);
    const shoreRate = [], byLayer = [];
    return {
      w, shoreRate, byLayer,
      startStep(h, base) {
        for (let i = 0; i < N; i++) { L[i] = Math.max(0, h[i] - base[i]); w0[i] = w[i]; }
        if (!kern) { for (let i = 0; i < N; i++) wEq[i] = f * L[i]; return; }
        for (let i = 0; i < N; i++) {
          let a = 0;
          for (let j = 0; j < N; j++) if (L[j] > 0) a += kern[i > j ? i - j : j - i] * L[j];
          wEq[i] = f * a;
        }
      },
      rateAt(i) { return (wEq[i] - w[i]) / tau; },                // m/yr, positive = sinking
      relax(dt, base, h) {
        const a = 1 - pexp(-dt / tau);
        for (let i = 0; i < N; i++) { const d = (wEq[i] - w[i]) * a; w[i] += d; base[i] -= d; h[i] -= d; }
      },
      endStep(iShore, recDt) {
        shoreRate.push((w[iShore] - w0[iShore]) / recDt);         // m/yr at the shoreline
        byLayer.push(Float32Array.from(w));
      },
    };
  }

  function subsidenceRate(p, x) { // m/yr, positive = down
    if (x <= p.hingeX) return 0;
    const ref = p.subsidenceRefX != null ? p.subsidenceRefX : p.length;
    const f = (x - p.hingeX) / Math.max(1, ref - p.hingeX);
    return f * p.subsidenceMax / 1000;
  }

  function hash(a, b) {
    let h = (a * 374761393 + b * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }

  function shorelineIndex(h, sl) {
    for (let i = 0; i < h.length; i++) if (h[i] < sl) return i;
    return h.length - 1;
  }

  function shorelineX(h, sl, x, dx) {
    const si = shorelineIndex(h, sl);
    if (si === h.length - 1 && h[si] >= sl) return x[si] + 0.5 * dx; // no sea left in the profile
    if (si === 0) return 0;
    if (h[si - 1] <= h[si]) return x[si];
    const f = Math.min(1, Math.max(0, (h[si - 1] - sl) / (h[si - 1] - h[si])));
    return x[si - 1] + f * dx;
  }

  function simulate(userParams, onProgress) {
    const p = Object.assign({}, DEFAULTS, userParams || {});
    const N = Math.round(p.length / p.dx);
    // basement top: from an explicit initial shoreline unless topElevation is given
    const top = (p.topElevation != null) ? p.topElevation
      : eustasy(p, 0) + p.basementSlope * (p.initialShoreline != null ? p.initialShoreline : 40000);
    const dx = p.length / N;
    const x = new Float64Array(N);
    const base = new Float64Array(N);   // basement elevation
    const h = new Float64Array(N);      // surface elevation
    const sub = new Float64Array(N);    // subsidence rate m/yr
    for (let i = 0; i < N; i++) {
      x[i] = (i + 0.5) * dx;
      base[i] = top - p.basementSlope * x[i];
      h[i] = base[i];
      sub[i] = subsidenceRate(p, x[i]);
    }

    const nRec = Math.max(1, Math.round(p.duration / p.recordInterval));
    const recDt = p.duration / nRec;
    // Optional snapshots for the animation (p.snapshotFrames > 0). They only READ the model
    // state at the end of a record step, so a run gives identical results with or without them.
    // To keep memory bounded on long runs, record layers are grouped into at most
    // ~SNAP_MAX_BANDS bands of blockLen layers each.
    const SNAP_MAX_BANDS = 150;
    const snapFrames = Math.max(0, Math.floor(p.snapshotFrames || 0));
    const snapEvery = snapFrames ? Math.max(1, Math.round(nRec / snapFrames)) : 0;
    const blockLen = Math.max(1, Math.ceil(nRec / SNAP_MAX_BANDS));
    const snapshots = snapFrames ? { blockLen, frames: [] } : null;
    const NF = 3;
    const phiJ = p.fractionPhi;
    const thickJ = [];          // thickJ[k][j][i]: thickness of fraction j in layer k
    const colJ = [new Float64Array(N), new Float64Array(N), new Float64Array(N)]; // column totals
    const topK = new Int32Array(N).fill(-1); // highest non-empty layer per column
    // below[k][i]: the next lower bed that held sediment when bed k first received some at
    // column i. Walking down a column follows these links, skipping the many empty 1-kyr beds
    // (gaps) without visiting them; beds are visited in the same order as before.
    const below = [];

    const Kj = [new Float64Array(N), new Float64Array(N), new Float64Array(N)];
    const qj = [new Float64Array(N + 1), new Float64Array(N + 1), new Float64Array(N + 1)];
    const Fs = [new Float64Array(N), new Float64Array(N), new Float64Array(N)]; // surface composition
    const scale = new Float64Array(N);
    const eroded = new Float64Array(N); // cumulative erosion per column
    let stepsTotal = 0;
    let boostState = 1;
    const paleoSurface = [];
    const waveCut = [];      // waveCut[k][i]: wave erosion during layer k (m)
    const cutBottom = [];    // cutBottom[k][i]: thinnest sediment column reached by wave cutting in layer k
    const massInJ = [0, 0, 0], massOutJ = [0, 0, 0];
    let massIn = 0, massOut = 0;

    const hist = { t: [], eustasy: [], shorelineX: [], shorelineZ: [], rslRate: [] };
    let t = 0;

    // sediment loading: wLoad[i] = load-induced deflection so far (m, positive = down)
    const load = p.sedimentLoading ? makeLoading(p, N, dx) : null;
    const mobF = p.fluvialMobility, dsc = p.marineDepthScale, kdp = p.deepMobility;
    const kMarineMax = p.kMarine + Math.max(kdp[0], kdp[1], kdp[2]);
    // fast path when depth scales are integer fractions of the clay scale
    const r0 = dsc[2] / dsc[0], r1 = dsc[2] / dsc[1];
    const pw = (Number.isInteger(r0) && Number.isInteger(r1)) ? [r0, r1] : null;

    // Active layer: the top `activeLayer` metres of a column (at most its top 3 non-empty beds).
    // It sets the composition of what moves AND is the only sediment that can be eroded in a
    // time step: activeJ[j][i] is how much of fraction j it holds, activeBot[i] its deepest bed.
    // Lower beds join it only once the material above them has been removed.
    const activeJ = [new Float64Array(N), new Float64Array(N), new Float64Array(N)];
    const activeBot = new Int32Array(N).fill(-1);
    let erodedBelowActive = 0;   // m; must stay 0 (tested): erosion never reaches under intact beds
    function surfaceComp(i, k) {
      let need = p.activeLayer, a0 = 0, a1 = 0, a2 = 0;
      let used = 0, bot = topK[i];
      for (let kk = topK[i]; kk >= 0 && need > 1e-12 && used < 3; kk = below[kk][i]) {
        const L = thickJ[kk];
        const tot = L[0][i] + L[1][i] + L[2][i];
        if (tot <= 0) continue;
        used++; bot = kk;
        const f = Math.min(1, need / tot);
        a0 += f * L[0][i]; a1 += f * L[1][i]; a2 += f * L[2][i];
        need -= f * tot;
      }
      activeJ[0][i] = a0; activeJ[1][i] = a1; activeJ[2][i] = a2; activeBot[i] = bot;
      const s = a0 + a1 + a2;
      if (s > 0) { Fs[0][i] = a0 / s; Fs[1][i] = a1 / s; Fs[2][i] = a2 / s; }
      else { Fs[0][i] = 0; Fs[1][i] = 0; Fs[2][i] = 0; }
    }
    function erodeJ(i, j, a, k) { // remove `a` of fraction j from the active layer of column i
      let rem = a;
      // only beds in the active layer (top bed down to activeBot); the flux limit below keeps the
      // request within what the active layer holds, so this normally always suffices
      const kb = Math.max(0, activeBot[i]);
      for (let kk = topK[i]; kk >= kb && rem > 1e-14; kk = below[kk][i]) {
        const L = thickJ[kk][j];
        if (L[i] <= 0) continue;
        const take = Math.min(L[i], rem);
        L[i] -= take; rem -= take;
        if (L[i] < 1e-14) L[i] = 0;
      }
      if (rem > 1e-12) {   // safety net (mass balance): should not happen; counted and tested
        const before = rem;
        for (let kk = activeBot[i] >= 0 ? below[activeBot[i]][i] : -1; kk >= 0 && rem > 1e-14; kk = below[kk][i]) {
          const L = thickJ[kk][j];
          if (L[i] <= 0) continue;
          const take = Math.min(L[i], rem);
          L[i] -= take; rem -= take;
          if (L[i] < 1e-14) L[i] = 0;
        }
        erodedBelowActive += before - rem;
      }
      colJ[j][i] = Math.max(0, colJ[j][i] - (a - rem));
      while (topK[i] >= 0) {
        const L = thickJ[topK[i]];
        if (L[0][i] + L[1][i] + L[2][i] > 1e-12) break;
        topK[i] = below[topK[i]][i];
      }
      return a - rem;
    }

    for (let k = 0; k < nRec; k++) {
      const layer = [new Float64Array(N), new Float64Array(N), new Float64Array(N)];
      thickJ.push(layer);
      below.push(new Int32Array(N).fill(-1));
      const WC = new Float64Array(N), CB = new Float64Array(N).fill(Infinity);
      waveCut.push(WC); cutBottom.push(CB);
      // flood pulse for this interval: more sediment, and sandier
      const pulse = p.supplyVariability * (2 * hash(k, 9173) - 1);
      const supply = p.sedimentSupply * (1 + pulse);
      let fs = Math.min(0.95, Math.max(0, p.supplySand + p.floodSandiness * pulse));
      let fsi = Math.max(0, p.supplySilt), fc = Math.max(0, 1 - p.supplySand - p.supplySilt);
      const rest = (fsi + fc) > 0 ? (1 - fs) / (fsi + fc) : 0;
      const supJ = [supply * fs, supply * fsi * rest, supply * fc * rest];
      // sediment loading: equilibrium deflection for the sediment pile at the start of this step
      if (load) load.startStep(h, base);
      // fall-stage incision: rivers erode harder while relative sea level falls at the shoreline
      const isNow = shorelineIndex(h, eustasy(p, t)), xsNow = x[isNow];
      const fallRate = -((eustasy(p, t + recDt) - eustasy(p, t)) / recDt + subsidenceRate(p, xsNow)
        + (load ? load.rateAt(isNow) : 0)) * 1000;
      const target = 1 + (Math.max(1, p.fallIncision) - 1) * Math.min(1, Math.max(0, fallRate / p.fallRateRef));
      boostState = target >= boostState ? target
        : target + (boostState - target) * pexp(-recDt / Math.max(1, p.incisionMemory));
      const boost = boostState;
      const kMax = Math.max(p.kFluvial * boost * Math.max(mobF[0], mobF[1], mobF[2]), kMarineMax);
      const stepsPerRec = Math.max(1, Math.ceil(recDt / (0.48 * dx * dx / kMax)));
      const dt = recDt / stepsPerRec;
      stepsTotal += stepsPerRec;
      for (let s = 0; s < stepsPerRec; s++) {
        const sl = eustasy(p, t + 0.5 * dt);
        const refreshComp = (s % Math.max(1, p.compRefresh || 4)) === 0; // bed composition changes slowly
        for (let i = 0; i < N; i++) {
          const wd = sl - h[i];
          if (wd <= 0) {
            const kf = p.kFluvial * boost;
            Kj[0][i] = kf * mobF[0]; Kj[1][i] = kf * mobF[1]; Kj[2][i] = kf * mobF[2];
          } else if (pw) {
            // one exponential per cell; the other fractions by integer powers
            const b = pexp(-wd / dsc[2]);
            let e1 = 1; for (let m = 0; m < pw[1]; m++) e1 *= b;
            let e0 = 1; for (let m = 0; m < pw[0]; m++) e0 *= b;
            Kj[0][i] = p.kMarine * e0 + kdp[0]; Kj[1][i] = p.kMarine * e1 + kdp[1]; Kj[2][i] = p.kMarine * b + kdp[2];
          } else {
            for (let j = 0; j < NF; j++) Kj[j][i] = p.kMarine * pexp(-wd / dsc[j]) + kdp[j];
          }
          if (topK[i] < 0) { Fs[0][i] = 0; Fs[1][i] = 0; Fs[2][i] = 0; activeJ[0][i] = 0; activeJ[1][i] = 0; activeJ[2][i] = 0; activeBot[i] = -1; }
          else if (refreshComp || (Fs[0][i] + Fs[1][i] + Fs[2][i]) === 0) surfaceComp(i, k);
        }
        // shoreface zone for wave ravinement
        const waves = p.ravinementDepth > 0;
        const G = Math.max(1e-5, p.shorefaceGradient);
        let xs = 0, sfW = 0;
        if (waves) { xs = shorelineX(h, sl, x, dx); sfW = p.ravinementDepth / G; }
        for (let f = 1; f < N; f++) {
          let slope = (h[f] - h[f - 1]) / dx;
          if (waves) {
            const y = f * dx - xs;
            if (y > 0 && y < sfW && h[f - 1] < sl) slope += G; // relax toward equilibrium profile
          }
          const donor = slope < 0 ? f - 1 : f; // upwind cell supplies the grains
          const other = donor === f ? f - 1 : f;
          const wU = p.compUpwind != null ? p.compUpwind : 1; // 1 = fully upwind, 0.5 = centred
          for (let j = 0; j < NF; j++) {
            const F = wU * Fs[j][donor] + (1 - wU) * Fs[j][other];
            qj[j][f] = -0.5 * (Kj[j][f - 1] + Kj[j][f]) * slope * F;
          }
        }
        for (let j = 0; j < NF; j++) {
          const q = qj[j];
          q[0] = supJ[j];
          q[N] = Math.max(0, q[N - 1]); // open far edge
          // A column may not LOSE more of fraction j in a step than its active layer holds, so
          // erosion never reaches beneath beds still in place. The limit is on the NET loss
          // (out - in): sediment passing through a column is not held back. Columns that would
          // over-erode have their outgoing fluxes scaled down in place, sweeping left-right then
          // right-left so each change is seen by the neighbours it feeds. If that has not settled
          // after a few sweeps (rare), every column's gross outflow is capped at its active-layer
          // stock at once, which can never push another column over (mass balance stays exact).
          const A = activeJ[j], rate = dx / dt;
          let settled = false;
          for (let sweep = 0; sweep < 3 && !settled; sweep++) {
            // left to right: a fix at i can only reduce what i-1 receives (q[i] < 0), which the
            // right-to-left sweep below re-checks
            for (let i = 0; i < N; i++) {
              const qr = q[i + 1], ql = q[i];
              const out = (qr > 0 ? qr : 0) + (ql < 0 ? -ql : 0);
              if (out <= 0) continue;
              const inn = (ql > 0 ? ql : 0) + (qr < 0 ? -qr : 0), allow = A[i] * rate;
              if (out - inn <= allow * (1 + 1e-12)) continue;
              const sc = (allow + inn) / out;
              if (qr > 0) q[i + 1] = qr * sc;
              if (ql < 0 && i > 0) q[i] = ql * sc;
            }
            // right to left: a fix at i can only reduce what i+1 receives (q[i+1] > 0), already
            // passed; only then is another round needed
            let again = false;
            for (let i = N - 1; i >= 0; i--) {
              const qr = q[i + 1], ql = q[i];
              const out = (qr > 0 ? qr : 0) + (ql < 0 ? -ql : 0);
              if (out <= 0) continue;
              const inn = (ql > 0 ? ql : 0) + (qr < 0 ? -qr : 0), allow = A[i] * rate;
              if (out - inn <= allow * (1 + 1e-12)) continue;
              const sc = (allow + inn) / out;
              if (qr > 0) { q[i + 1] = qr * sc; if (i + 1 < N) again = true; }
              if (ql < 0 && i > 0) q[i] = ql * sc;
            }
            if (!again) settled = true;
          }
          if (!settled) {
            for (let i = 0; i < N; i++) {
              const out = Math.max(q[i + 1], 0) + Math.max(-q[i], 0), allow = A[i] * rate;
              scale[i] = out > allow ? allow / out : 1;
            }
            for (let f = 1; f < N; f++) q[f] *= q[f] > 0 ? scale[f - 1] : scale[f];
            q[N] *= scale[N - 1];
          }
          massInJ[j] += q[0] * dt; massOutJ[j] += q[N] * dt;
        }
        for (let i = 0; i < N; i++) {
          let net = 0;
          for (let j = 0; j < NF; j++) {
            const d = -(qj[j][i + 1] - qj[j][i]) * dt / dx;
            if (d > 0) {
              layer[j][i] += d; colJ[j][i] += d; net += d;
              if (topK[i] !== k) { below[k][i] = topK[i]; topK[i] = k; }
            } else if (d < 0) {
              net -= erodeJ(i, j, -d, k);
            }
          }
          h[i] += net;
          if (net < 0) {
            eroded[i] -= net;
            const y = x[i] - xs;
            if (waves && y > 0 && y < sfW && h[i] < sl) {
              WC[i] -= net;
              CB[i] = Math.min(CB[i], h[i] - base[i]);
            }
          }
        }
        // subsidence lowers basement and surface together
        for (let i = 0; i < N; i++) { const d = sub[i] * dt; base[i] -= d; h[i] -= d; }
        if (load) load.relax(dt, base, h);
        t += dt;
      }
      const sl = eustasy(p, t);
      const xsl = shorelineX(h, sl, x, dx);
      hist.t.push(t);
      hist.eustasy.push(sl);
      hist.shorelineX.push(xsl);
      hist.shorelineZ.push(sl);
      paleoSurface.push(Float32Array.from(h)); // surface as it was at this time
      if (load) load.endStep(shorelineIndex(h, sl), recDt);
      if (snapshots && ((k + 1) % snapEvery === 0 || k === nRec - 1)) {
        // the section as it is now: per band, its top (height above the basement of this
        // moment) and its sand fraction, including sediment that will be eroded later
        const nb = Math.ceil((k + 1) / blockLen);
        const top = new Float32Array(nb * N), sandB = new Float32Array(nb * N);
        for (let i = 0; i < N; i++) {
          let cum = 0;
          for (let b = 0; b < nb; b++) {
            let tot = 0, sd = 0;
            const k1 = Math.min(k, (b + 1) * blockLen - 1);
            for (let kk = b * blockLen; kk <= k1; kk++) {
              const L = thickJ[kk], a = L[0][i], c = L[0][i] + L[1][i] + L[2][i];
              if (c > 1e-12) { tot += c; sd += a; }
            }
            cum += tot;
            top[b * N + i] = cum;
            sandB[b * N + i] = tot > 1e-12 ? sd / tot : NaN;
          }
        }
        snapshots.frames.push({ k, t, seaLevel: sl, shorelineX: xsl, basement: Float32Array.from(base), nb, top, sand: sandB });
      }
      if (onProgress && k % 20 === 0) onProgress(k / nRec);
    }
    massIn = massInJ[0] + massInJ[1] + massInJ[2];
    massOut = massOutJ[0] + massOutJ[1] + massOutJ[2];

    // layer thickness and mean grain size from the fractions
    // residues below 1e-12 m left by erosion round-off count as empty (keeps thickness, phi
    // and sandFraction consistent; the dropped volume is ~1e-14 of the total)
    const thick = thickJ.map(L => { const T = new Float64Array(N); for (let i = 0; i < N; i++) { const s = L[0][i] + L[1][i] + L[2][i]; T[i] = s > 1e-12 ? s : 0; } return T; });
    const phi = thickJ.map((L, k) => {
      const out = new Float32Array(N), T = thick[k];
      for (let i = 0; i < N; i++) out[i] = T[i] > 1e-12 ? (L[0][i] * phiJ[0] + L[1][i] * phiJ[1] + L[2][i] * phiJ[2]) / T[i] : NaN;
      return out;
    });
    const sandFraction = thickJ.map((L, k) => {
      const out = new Float32Array(N), T = thick[k];
      for (let i = 0; i < N; i++) out[i] = T[i] > 1e-12 ? L[0][i] / T[i] : NaN;
      return out;
    });
    const thickF = thick.map(T => Float32Array.from(T));

    // horizons: horizon[k][i] = elevation of top of layer k (present-day geometry)
    const horizons = [];
    const cum = Float64Array.from(base);
    for (let k = 0; k < nRec; k++) {
      for (let i = 0; i < N; i++) cum[i] += thick[k][i];
      horizons.push(Float32Array.from(cum));
    }

    // relative sea level rate at the shoreline (eustasy + subsidence), m/kyr
    for (let k = 0; k < nRec; k++) {
      const t0 = k === 0 ? 0 : hist.t[k - 1], t1 = hist.t[k];
      const de = (eustasy(p, t1) - eustasy(p, t0)) / (t1 - t0) * 1000;
      hist.rslRate.push(de + subsidenceRate(p, hist.shorelineX[k]) * 1000 + (load ? load.shoreRate[k] * 1000 : 0));
    }

    const seq = interpret(p, hist, horizons, x, dx, base, { waveCut, cutBottom, surface: h });
    let massStored = 0;
    for (let i = 0; i < N; i++) massStored += (h[i] - base[i]) * dx;

    return {
      params: p, x: Float32Array.from(x), dx, nLayers: nRec,
      basement: Float32Array.from(base), surface: Float32Array.from(h),
      seaLevel: eustasy(p, p.duration),
      thickness: thickF, phi, sandFraction, horizons, paleoSurface, subsidence: Float32Array.from(sub),
      // sediment loading (null when off): final deflection, and deflection at the end of each layer
      loadDeflection: load ? Float32Array.from(load.w) : null,
      loadDeflectionByLayer: load ? load.byLayer : null,
      history: hist,
      tracts: seq.tracts, surfaces: seq.surfaces, tractByLayer: seq.tractByLayer,
      massBalance: { massIn, massOut, massStored, error: (massStored + massOut - massIn) / Math.max(1, massIn),
        byFraction: [0, 1, 2].map(j => { let st = 0; for (let i = 0; i < N; i++) st += colJ[j][i] * dx;
          return { massIn: massInJ[j], massOut: massOutJ[j], massStored: st, error: (st + massOutJ[j] - massInJ[j]) / Math.max(1, massInJ[j]) }; }) },
      exportedFraction: massIn > 0 ? massOut / massIn : 0,
      // share of stored sediment in the outermost 10% of the basin (edge-effect warning)
      edgeFraction: (() => { let e = 0, a = 0; for (let i = 0; i < N; i++) { const th = h[i] - base[i]; a += th; if (x[i] >= 0.9 * p.length) e += th; } return a > 0 ? e / a : 0; })(),
      eroded: Float32Array.from(eroded), stepsTotal, erodedBelowActive,
      snapshots   // null unless p.snapshotFrames > 0
    };
  }

  /*
   * Sequence-stratigraphic interpretation from relative sea level and shoreline
   * trajectory (Hunt & Tucker / Catuneanu-style four systems tracts):
   *   RSL falling                                  -> FSST (forced regression)
   *   RSL rising, shoreline landward                -> TST (transgression)
   *   RSL rising, shoreline seaward, after FSST     -> LST (lowstand normal regression)
   *   RSL rising, shoreline seaward, after TST      -> HST (highstand normal regression)
   * Bounding surfaces:
   *   onset of fall -> BSFR; end of fall -> SB (subaerial unconformity + correlative
   *   conformity); max regression -> TS (transgressive surface); max transgression -> MFS.
   */
  function interpret(p, hist, horizons, x, dx, base, wave) {
    const n = hist.t.length;
    // smooth shoreline position to suppress cell-scale jitter
    const w = Math.max(2, Math.round(5000 / p.recordInterval));
    const xs = hist.shorelineX.map((_, k) => {
      let s = 0, c = 0;
      for (let j = Math.max(0, k - w); j <= Math.min(n - 1, k + w); j++) { s += hist.shorelineX[j]; c++; }
      return s / c;
    });
    const raw = [];
    for (let k = 0; k < n; k++) {
      const dxs = xs[Math.min(n - 1, k + 1)] - xs[Math.max(0, k - 1)];
      if (hist.rslRate[k] < 0) raw.push('FSST');
      else raw.push(dxs < -0.05 * dx ? 'T' : 'R');
    }
    // remove very short runs (hysteresis)
    const minRun = Math.max(2, Math.round(3000 / p.recordInterval));
    const cls = raw.slice();
    let i = 0;
    while (i < n) {
      let j = i; while (j < n && cls[j] === cls[i]) j++;
      if (j - i < minRun && i > 0) for (let m = i; m < j; m++) cls[m] = cls[i - 1];
      i = j;
    }
    // name regressive tracts by context
    const tract = [];
    let prev = null;
    for (let k = 0; k < n; k++) {
      let c = cls[k];
      if (c === 'T') c = 'TST';
      else if (c === 'R') c = (prev === 'FSST' || prev === 'LST') ? 'LST' : 'HST';
      tract.push(c); prev = c;
    }

    // tract intervals
    const tracts = [];
    let s0 = 0;
    for (let k = 1; k <= n; k++) {
      if (k === n || tract[k] !== tract[s0]) {
        tracts.push({ type: tract[s0], startLayer: s0, endLayer: k - 1,
          startTime: s0 === 0 ? 0 : hist.t[s0 - 1], endTime: hist.t[k - 1] });
        s0 = k;
      }
    }

    // surfaces at transitions; horizon index = last layer of the earlier tract
    const surfaces = [];
    const N = x.length;
    function addSurface(type, kLast, seawardOnly) {
      const z = new Float32Array(N);
      const xsl = hist.shorelineX[Math.max(0, kLast)];
      const hz = kLast >= 0 ? horizons[kLast] : null;
      for (let ii = 0; ii < N; ii++) {
        z[ii] = (!hz || (seawardOnly && x[ii] < xsl - 2 * dx)) ? NaN : hz[ii];
      }
      surfaces.push({ type, layer: kLast, time: kLast >= 0 ? hist.t[kLast] : 0, shorelineX: xsl, z });
    }
    for (let m = 1; m < tracts.length; m++) {
      const a = tracts[m - 1].type, b = tracts[m].type, k = tracts[m - 1].endLayer;
      if (b === 'FSST') addSurface('BSFR', k, true);
      if (a === 'FSST') addSurface('SB', k, false);
      if (b === 'TST' && a !== 'TST') addSurface('TS', k, true);
      if (a === 'TST' && b !== 'TST') addSurface('MFS', k, false);
    }

    // wave ravinement surface (WRS): diachronous base of wave cutting during each
    // transgression, drawn where waves removed at least minCut of sediment
    if (wave && p.ravinementDepth > 0) {
      const minCut = 0.3;
      for (const tr of tracts) {
        if (tr.type !== 'TST') continue;
        const z = new Float32Array(N).fill(NaN);
        let any = false;
        for (let ii = 0; ii < N; ii++) {
          let tot = 0, kl = -1;
          for (let kk = tr.startLayer; kk <= tr.endLayer; kk++) {
            const c = wave.waveCut[kk][ii];
            if (c > 0) { tot += c; kl = kk; }
          }
          if (tot >= minCut && isFinite(wave.cutBottom[kl][ii])) {
            const zc = Math.min(base[ii] + wave.cutBottom[kl][ii], wave.surface[ii]);
            // A WRS cut during this transgression must lie within or below the transgression's
            // preserved deposits. Where later erosion (e.g. the next fall's river incision) cut
            // below it, the WRS no longer exists here and is not drawn.
            if (zc <= horizons[tr.endLayer][ii] + 1e-3) { z[ii] = zc; any = true; }
          }
        }
        if (any) surfaces.push({ type: 'WRS', layer: tr.endLayer, time: tr.startTime,
          endTime: tr.endTime, shorelineX: hist.shorelineX[tr.startLayer], z });
      }
    }

    // label anchor for each tract: column of max thickness, mid-height
    for (const tr of tracts) {
      let best = -1, bi = 0;
      const below = tr.startLayer > 0 ? horizons[tr.startLayer - 1] : null;
      const top = horizons[tr.endLayer];
      for (let ii = 0; ii < N; ii++) {
        const b0 = below ? below[ii] : base[ii];
        const th = top[ii] - b0;
        if (th > best) { best = th; bi = ii; }
      }
      tr.maxThickness = best;
      tr.labelX = x[bi];
      tr.labelZ = top[bi] - best / 2;
    }
    return { tracts, surfaces, tractByLayer: tract };
  }
  return { DEFAULTS, simulate, eustasy, subsidenceRate, portableMath: { pexp, psin } };
});
