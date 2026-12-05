// Share of preserved sediment volume (and time) by systems tract for a run.
// Usage: node tools/shapes/tractvol.js '{"seaLevelBoxiness":3}'   (JSON overrides DEFAULTS; "preset":"ref" adds the reference preset)
const S = require('../../seqstrat.js');
function tractVolumes(r) {
  const out = { FSST: 0, LST: 0, TST: 0, HST: 0 }, time = { FSST: 0, LST: 0, TST: 0, HST: 0 };
  let tot = 0;
  for (const t of r.tracts) {
    let v = 0;
    for (let k = t.startLayer; k <= t.endLayer; k++) for (const th of r.thickness[k]) if (th > 0) v += th;
    out[t.type] += v; tot += v; time[t.type] += (t.endTime - t.startTime) / 1000;
  }
  const share = {}; for (const k in out) share[k] = out[k] / (tot || 1);
  return { share, time };
}
module.exports = { tractVolumes };
if (require.main === module) {
  const REF = { duration: 600000, seaLevelAmplitude: 15, seaLevelPeriod: 120000, seaLevelAmplitude2: 8, seaLevelPeriod2: 400000, seaLevelPhase2: Math.PI, seaLevelAmplitude3: 25, seaLevelPeriod3: 1200000, seaLevelPhase3: 0, sedimentSupply: 20, subsidenceMax: 0.3 };
  const o = JSON.parse(process.argv[2] || '{}');
  const p = Object.assign({}, S.DEFAULTS, o.preset === 'ref' ? REF : {}, o); delete p.preset;
  const r = S.simulate(p), v = tractVolumes(r);
  const f = (k) => k + ' ' + (100 * v.share[k]).toFixed(0) + '% (' + Math.round(v.time[k]) + ' kyr)';
  console.log(['HST', 'TST', 'FSST', 'LST'].map(f).join(' | '), '| SB', r.surfaces.filter(s => s.type === 'SB').length, '| mb', r.massBalance.error.toExponential(1));
}
