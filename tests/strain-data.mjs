// Regenerates assets/js/studio/strain-data.json, the strain lab's sweep: each pattern eased
// from flat to fully folded in steps of 5%, settling at each. Run: node tests/strain-data.mjs
// It records the way up only. The hypar is multistable: at the same fold it settles at a
// different angle and strain depending on where it came from (27.3° and 1.25% at 35% on the
// way up, 29.5° and 1.07% at 35% on the way back down from 100%).
import { writeFileSync } from 'node:fs';
import { createSim, patterns } from '../assets/js/studio/solver.js';

const out = {};
for (const [name, p] of Object.entries(patterns)) {
  const sim = createSim(p), sweep = [];
  for (let fold = 0; fold <= 100; fold += 5) {
    sim.setTarget(fold / 100); sim.advance(Infinity);
    const s = sim.stats();
    sweep.push({ fold, meanFoldDeg: +s.meanFoldDeg.toFixed(1), maxStrain: +s.maxStrain.toPrecision(3) });
  }
  out[name] = { creases: Object.values(p.c).filter(t => t !== 'F').length, tris: p.f.length, sweep };
}
writeFileSync(new URL('../assets/js/studio/strain-data.json', import.meta.url), JSON.stringify(out) + '\n');
for (const [name, d] of Object.entries(out)) console.log(name, d.sweep.map(s => `${s.fold}:${s.meanFoldDeg}°/${(s.maxStrain * 100).toFixed(2)}%`).join(' '));
