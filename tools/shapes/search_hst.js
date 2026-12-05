// Grid search for a "highstand-dominated" preset: HST >= FSST by preserved volume.
// Prints one line per run; sort the output by the last column (HST/FSST ratio).
const S = require('../../seqstrat.js'), { tractVolumes } = require('./tractvol.js');
const grid = [];
for (const k of [0, 2, 4]) for (const rf of [0.5, 0.65, 0.8]) for (const subs of [0.1, 0.3, 0.5]) for (const supply of [15, 30])
  grid.push({ seaLevelBoxiness: k, seaLevelRiseFraction: rf, subsidenceMax: subs, sedimentSupply: supply });
const part = +(process.argv[2] || 0), nPart = +(process.argv[3] || 1);
grid.forEach((o, i) => {
  if (i % nPart !== part) return;
  const r = S.simulate(Object.assign({}, S.DEFAULTS, o)), v = tractVolumes(r), sh = v.share;
  const tr = r.tracts.map(t => t.type[0]).join('');
  console.log(JSON.stringify(o), 'HST', (100 * sh.HST).toFixed(0), 'TST', (100 * sh.TST).toFixed(0), 'FSST', (100 * sh.FSST).toFixed(0), 'LST', (100 * sh.LST).toFixed(0),
    'SB', r.surfaces.filter(s => s.type === 'SB').length, 'edge', (100 * r.edgeFraction).toFixed(1), tr, 'ratio', (sh.HST / Math.max(1e-9, sh.FSST)).toFixed(2));
});
