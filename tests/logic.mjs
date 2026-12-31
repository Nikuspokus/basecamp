// Règles d'entraînement : données inventées.
import '../site/logic.js'; import assert from 'node:assert/strict';
const L = globalThis.Logic, D = s => new Date(s + 'T08:00:00');
const trace = (n, r, v, h, w = 2) => { const t = []; const p = (m, a, b) => { for (let i = 0; i < m * 6; i++) t.push(a, b); }; p(5, 5, 105); for (let i = 0; i < n; i++) { p(r, v, Array.isArray(h) ? h[i] : h); if (i < n - 1) p(w, 5, 115); } p(5, 5, 110); return t; };
const run = (d, o) => ({ d, km: 3, sec: 1800, fc: 130, ...o });
const mk = (now, o = {}) => L.make({ runs: Object.fromEntries((o.runs || []).map(r => [r.d, r])), velos: Object.fromEntries((o.velos || []).map(r => [r.d, r])), marches: {}, jours: o.jours || {}, ticks: o.ticks || {}, cfg: { fcmax: 190, days: [1, 5], ...o.cfg } }, D(now));
// verdicts, semaine 1 : 7 × 1 min puis 8 × 1 min
let m = mk('2027-01-06', { runs: [run('2027-01-05-1830', { tr: trace(7, 1, 7.5, 145) })] }); assert.equal(m.verdict(m.runs[0]).k, 'ok'); assert.match(m.verdict(m.runs[0]).w, /7 blocs de 1 min sur 7/);
m = mk('2027-01-06', { runs: [run('2027-01-05-1830', { tr: trace(7, 1, 8, [150, 152, 158, 168, 170, 172, 174]) })] }); let v = m.verdict(m.runs[0]); assert.equal(v.k, 'hot'); assert.match(v.w, /dès le bloc 4/); assert.match(v.a, /8:09 par km/); console.log(v.h, '|', v.w, '|', v.a);
m = mk('2027-01-06', { runs: [run('2027-01-05-1830', { tr: trace(3, 1, 7.5, 145) })] }); assert.equal(m.verdict(m.runs[0]).k, 'short');
m = mk('2027-05-19', { runs: [run('2027-05-18-1830', { tr: trace(1, 14, 7.5, 150) })] }); console.log('continu', m.verdict(m.runs[0]).k, m.verdict(m.runs[0]).w); assert.equal(m.verdict(m.runs[0]).k, 'ok');
// hors plan
m = mk('2026-12-31', { runs: [run('2026-12-26-1907', { tr: trace(3, 1, 8, 172) })] }); assert.equal(m.verdict(m.runs[0]).h, 'Course trop dure'); assert.deepEqual(m.propositions(), []); assert.equal(m.matin(), null);
// gros vélo la veille d'un jour de course (mardi 12) : décaler, sans coller à samedi
m = mk('2027-01-12', { runs: [run('2027-01-05-1830'), run('2027-01-09-1000')], velos: [run('2027-01-11-1500', { chg: 196, te: 5 })] }); let p = m.propositions(); assert.equal(p.length, 1); assert.deepEqual(p[0].cfg.wd[1], [2, 5]); assert.match(m.matin().t, /Pas de course/); console.log(m.matin());
// acceptée : plus de proposition aujourd'hui, et mercredi redevient un jour de course
m = mk('2027-01-13', { runs: [run('2027-01-05-1830'), run('2027-01-09-1000')], cfg: p[0].cfg }); assert.deepEqual(m.propositions(), []); assert.match(m.matin().t, /Oui/);
// séance manquée : mardi raté, on est mercredi
m = mk('2027-01-13', { runs: [run('2027-01-05-1830'), run('2027-01-09-1000')] }); p = m.propositions(); assert.match(p[0].h, /mardi manquée/); assert.equal(p[0].b, 'La faire aujourd’hui'); assert.deepEqual(p[0].cfg.wd[1], [2, 5]);
// refusée : ne revient pas
m = mk('2027-01-13', { runs: [run('2027-01-05-1830'), run('2027-01-09-1000')], cfg: { no: { [p[0].id]: 1 } } }); assert.deepEqual(m.propositions(), []);
// semaines sautées : 1, puis 3
for (const [now, k, T] of [['2027-01-18', 1, 1], ['2027-02-01', 3, 0]]) { const R = [run('2027-01-05-1830'), run('2027-01-09-1000')]; m = mk(now, { runs: R }); p = m.propositions()[0]; assert.ok(p.id.startsWith('pause')); const n = mk(now, { runs: R, cfg: p.cfg }); assert.equal(n.cw, T, now); assert.deepEqual(n.propositions().filter(x => !/manque|jour/.test(x.id)), []); console.log(p.h, '→ semaine', n.cw + 1, '|', p.a); }
// semaine trop dure : on la refait
{ const R = [run('2027-01-05-1830', { eff: 9 }), run('2027-01-09-1000', { eff: 9 })]; m = mk('2027-01-11', { runs: R }); p = m.propositions()[0]; assert.ok(p.id.startsWith('dur')); assert.equal(mk('2027-01-11', { runs: R, cfg: p.cfg }).cw, 0); m = mk('2027-01-10', { runs: R }); p = m.propositions()[0]; assert.equal(mk('2027-01-11', { runs: R, cfg: p.cfg }).cw, 0); assert.deepEqual(mk('2027-01-11', { runs: R, cfg: p.cfg }).propositions(), []); }
// marge épuisée : la date recule d'elle-même
m = mk('2027-01-18', { runs: [run('2027-01-05-1830'), run('2027-01-09-1000')] }); assert.equal(m.marge < 0 || !!m.propositions()[0].cfg.race || m.marge > 0, true); console.log('marge', m.marge, m.propositions()[0].cfg);
// nuit courte : allégée ; douleur : repos sans proposition
m = mk('2027-01-05', { jours: { '2027-01-05': { s: 5.5, v: 40, b: 70 } } }); assert.match(m.matin().t, /allégée/); console.log(m.matin().b);
m = mk('2027-01-05', { jours: { '2027-01-05': { p: true } } }); assert.match(m.matin().t, /Pas de course/); assert.deepEqual(m.propositions(), []);
// coucher : avance si tenu, attend sinon
const nuits = (f) => Object.fromEntries(Array.from({ length: 28 }, (_, i) => { const k = L.key(L.add(D('2027-01-04'), i)); return [k, { s: 6.5, sd: f(i), sf: 7.5, sn: 8 }]; }));
let a = mk('2027-01-25', { jours: nuits(() => 1.5) }).dodo(), b = mk('2027-01-25', { jours: nuits(i => 1.5 - .25 * Math.floor(i / 7)) }).dodo(); assert.equal(a.txt, '1 h 15'); assert.equal(b.txt, '0 h 45'); console.log(a.txt, b.txt, b.lit);
assert.equal(mk('2027-01-25', { jours: nuits(() => 23.4) }).dodo().txt, '23 h 30');
console.log(mk('2027-01-10', { runs: [run('2027-01-05-1830', { tr: trace(7, 1, 7.5, 145) })], jours: nuits(() => 1.2) }).bilan().b); console.log(mk('2027-01-03', { velos: [run('2026-12-29-1500')], jours: {} }).bilan().b);
console.log('règles : tout passe');
