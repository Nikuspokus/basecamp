// Règles d'entraînement partagées par l'application et par la fonction « rappels » (notifications).
// Aucun accès à la page ni au réseau : tout part de l'état (st) et de l'heure locale (now).
(() => {
  const fr = (n, d = 0) => n.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const mmss = s => Math.floor(Math.round(s) / 60) + ':' + String(Math.round(s) % 60).padStart(2, '0');
  const hm = s => { s = Math.round(s / 60); return s < 60 ? s + ' min' : Math.floor(s / 60) + ' h ' + String(s % 60).padStart(2, '0'); };
  const key = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const day = k => { const [a, b, c] = k.slice(0, 10).split('-'); return new Date(+a, b - 1, +c); };
  const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n), diff = (a, b) => Math.round((a - b) / 864e5), D0 = new Date(2027, 0, 4);
  const dl = (d, o = { weekday: 'long', day: 'numeric', month: 'long' }) => d.toLocaleDateString('fr-FR', o);
  // plan : [répétitions, minutes de course, minutes de marche]
  const P = [[8,1,2],[9,1,2],[6,2,2],[5,2,2],[7,2,2],[5,3,2],[6,3,2],[5,3,2],[5,4,2],[4,5,2],[4,6,2],[3,6,2],[3,8,2],[3,9,2],[3,10,2],[2,10,2],[2,13,2],[2,15,2],[1,20,0],[1,18,0],[1,23,0],[1,26,0],[1,30,0],[1,24,0],[1,33,0],[1,36,0],[1,40,0],[1,30,0],[1,43,0],[1,47,0],[1,51,0],[1,38,0],[1,55,0],[1,59,0],[1,63,0],[1,50,0],[1,35,0],[1,70,0]];
  const sess = (w, i) => { const [n, r, p] = P[w]; if (w === 37 && i) return { n: 1, r: 70, w: 0, race: 1 }; if (i) return { n, r, w: p }; return n > 1 ? { n: n - 1, r, w: p } : { n: 1, r: Math.round(r * (w === 37 ? .3 : .7)), w: 0 }; };
  const nb = t => t.replace(/(\d) (min|km|h)/g, '$1\u00a0$2').replace(/(\d) × (\d)/, '$1\u00a0×\u00a0$2');
  const name = s => nb(s.race ? '10 km, objectif 1 h 10' : s.walk ? '30 min de marche tranquille' : s.n > 1 ? `${s.n} × ${s.r} min de course, ${s.w} min de marche entre` : `${s.r} min de course sans marcher`);
  const SEUIL = 6.2; // km/h : au-dessus, on considère que tu cours
  function analyse(tr, max) { let run = 0, best = 0, cur = 0, gap = 0; const z = [0, 0, 0, 0, 0], flag = []; tr.forEach((p, i) => { const a = tr.slice(Math.max(0, i - 1), i + 2), v = a.reduce((x, q) => x + q[0], 0) / a.length, on = v >= SEUIL; flag.push(on); if (on) { run += 10; cur += gap + 10; gap = 0; best = Math.max(best, cur); } else if (cur) { gap += 10; if (gap >= 20) cur = gap = 0; } if (p[1]) { const q = p[1] / max; z[q < .6 ? 0 : q < .7 ? 1 : q < .8 ? 2 : q < .9 ? 3 : 4] += 10; } }); return { run, best, z, flag }; }
  // Blocs courus : durée (s), vitesse moyenne, FC la plus haute (le cœur réagit avec 10 à 20 s de retard).
  function blocs(tr, flag) {
    const B = []; let a = -1;
    for (let i = 0; i <= tr.length; i++) {
      const on = i < tr.length && (flag[i] || (a >= 0 && flag[i + 1]));
      if (on && a < 0) a = i;
      if (!on && a >= 0) { const L = tr.slice(a, i); if (L.length >= 3) B.push({ i: a, s: L.length * 10, v: L.reduce((x, q) => x + q[0], 0) / L.length, h: Math.max(...tr.slice(a, i + 2).map(q => q[1] || 0)) }); a = -1; }
    }
    return B;
  }
  const med = L => { const s = [...L].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
  const hh = v => { const m = ((Math.round(v * 60) % 1440) + 1440) % 1440; return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
  const JR = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

  // Réunit Garmin et les saisies. Garmin prime, sauf pour le titre d'une séance.
  function fusion({ seances, jours, saisies, mesures }) {
    const garmin = { runs: {}, marches: {}, jours: {} }, all = { runs: {}, marches: {}, jours: {}, ticks: {}, cfg: {}, velos: {}, mes: {} };
    for (const x of seances) { const c = /running$/.test(x.type) ? 'runs' : /(walking|hiking)$/.test(x.type) ? 'marches' : null, { essais, ...d } = x.data; if (c) garmin[c][d.d] = d; else if (/(cycling|biking)$/.test(x.type)) { delete d.tr; all.velos[d.d] = d; } }
    for (const x of jours) garmin.jours[x.jour] = { ...x.data, ...(x.data.im != null ? { mi: x.data.im + 2 * (x.data.iv || 0) } : {}) };
    for (const x of mesures) if (x.cle === 'poids' && x.data.kg) (garmin.jours[x.jour] ??= {}).kga = x.data.kg; else if (x.cle === 'vo2' && x.data.v) (all.mes.vo2 ??= { l: [] }).l.push([x.jour, x.data.v]); else if (x.cle === 'age' || x.cle === 'zones') all.mes[x.cle] = x.data;
    for (const x of saisies) all[x.col][x.id] = x.data;
    for (const c in garmin) for (const [id, g] of Object.entries(garmin[c])) { const u = all[c][id]; all[c][id] = { ...u, ...g, ...(u?.t ? { t: u.t } : {}) }; }
    const ps = Object.keys(all.jours).filter(d => all.jours[d].kga).sort(); for (const d of ps) all.jours[d].kg = +(all.jours[d].kga - all.jours[ps[0]].kga).toFixed(1);
    const u = all.cfg.reglages; all.cfg.reglages = { fcmax: 180, ...u, ...(u?.fcu ? {} : all.mes.zones?.max ? { fcmax: all.mes.zones.max } : {}) };
    return { all, garmin };
  }

  function make(st, now) {
    const cfg = st.cfg || {}, n0 = add(now, 0), CI = Math.floor(diff(n0, D0) / 7), RP = cfg.reps || [], race = cfg.race ? day(cfg.race) : new Date(2027, 8, 26), RW = Math.floor(diff(race, D0) / 7);
    const aw = w => w === 37 ? RW : w + RP.filter(x => x < w).length, lw = w => w === 37 ? RW : aw(w) + RP.filter(x => x === w).length;
    const pl = c => { if (c >= RW) return 37; let w = 0; for (let i = 0; i < 37; i++) if (aw(i) <= c) w = i; return w; };
    const cw = pl(Math.max(0, CI)), marge = RW - lw(36) - 1, coach = cfg.plan === 'coach', dow = D => (D.getDay() + 6) % 7;
    const daysOf = D => cfg.wd?.[Math.floor(diff(D, D0) / 7)] ?? cfg.days ?? [];
    const runs = Object.values(st.runs || {}).sort((a, b) => a.d < b.d ? 1 : -1), wOf = r => Math.floor(diff(day(r.d), D0) / 7), ofWeek = c => runs.filter(r => wOf(r) === c).reverse();
    const trOf = r => { const a = []; for (let i = 0; i < (r.tr || []).length; i += 2) a.push([r.tr[i], r.tr[i + 1]]); return a; };
    const max = cfg.fcmax || 180, HOT = Math.round(max * .87);
    const tick = (w, i) => st.ticks?.['s' + (w + 1) + '-' + i], done = (w, i) => !!tick(w, i) || ofWeek(lw(w)).length > i;
    const sorties = [...runs.map(r => ({ ...r, g: 'Course' })), ...Object.values(st.velos || {}).map(r => ({ ...r, g: 'Vélo' })), ...Object.values(st.marches || {}).map(r => ({ ...r, g: 'Marche' }))];
    // Gros effort dans les n derniers jours (la veille compris)
    const gros = (n = 1) => sorties.filter(r => { const d = diff(n0, day(r.d)); return d >= 0 && d <= n && ((r.chg || 0) >= 120 || (r.te || 0) >= 4.5); }).sort((a, b) => a.d < b.d ? 1 : -1)[0];
    const quand = r => { const d = diff(n0, day(r.d)); return d === 0 ? 'aujourd’hui' : d === 1 ? 'hier' : dl(day(r.d), { weekday: 'long' }); };

    function norm() { const v = Object.entries(st.jours || {}).filter(([k, j]) => k < key(now) && j.v && diff(now, day(k)) <= 28).map(x => x[1].v); if (v.length < 7) return null; const m = v.reduce((a, b) => a + b) / v.length, s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length); return [Math.round(m - s), Math.round(m + s)]; }
    function level() { const j = st.jours?.[key(now)] || {}, n = norm(), why = []; if (j.p) return [2, ['douleur, fièvre ou malaise signalé']]; const g = gros(1); if (g) return [2, [`gros effort ${quand(g)} (${g.g.toLowerCase()}${g.chg ? ', charge ' + fr(g.chg) : ''})`]]; if (j.s && j.s < 6.5) why.push('moins de 6 h 30 de sommeil'); if (n && j.v && j.v < n[0]) why.push('VFC sous ta plage habituelle'); if (j.b && j.b < 50) why.push('Body Battery sous 50'); return [Math.min(2, why.length), why]; }
    function mission(short) { const w = cw, i = done(w, 0) ? 1 : 0, all = done(w, 0) && done(w, 1); let s = sess(w, i); const [l] = level(); if (l === 2 || all) s = { walk: 1 }; else if (l === 1 && !s.race) s = s.n > 1 ? { ...s, n: s.n - 1 } : { ...s, r: Math.round(s.r * .7) }; if (short && !s.walk && !s.race) s = s.n > 1 ? { ...s, sh: 1, n: Math.max(1, Math.min(s.n, Math.floor((14 + s.w) / (s.r + s.w)))) } : { ...s, sh: 1, r: Math.min(s.r, 14) }; return { w, i, s, all }; }

    // Une course comparée à ce qui était prévu : {k: ok|hot|short|libre, h, w, a, b: blocs, s: séance prévue}
    function verdict(r) {
      const c = wOf(r), L = ofWeek(c), i = L.findIndex(x => x.d === r.d), plan = c >= 0 && !coach && i < 2, s = plan ? sess(pl(c), i) : null;
      const tr = trOf(r), an = tr.length ? analyse(tr, max) : null, B = an ? blocs(tr, an.flag) : [], hot = B.filter(b => b.h >= HOT), pic = an ? Math.max(0, ...tr.map(p => p[1] || 0)) : r.fmax || 0;
      const lent = L => { const v = Math.max(6.4, L.reduce((a, b) => a + b.v, 0) / L.length * .92); return `${mmss(3600 / v)} par km ou plus lent`; };
      const dur = (r.eff || 0) >= 8, o = { b: B, s, hot: HOT, pic };
      if (s && !s.race && an) {
        const ok = s.n > 1 ? B.filter(b => b.s >= s.r * 48).length : 0, need = Math.max(1, Math.ceil(s.n * .75));
        const fait = s.n > 1 ? `${Math.min(ok, s.n)} bloc${ok > 1 ? 's' : ''} de ${s.r} min sur ${s.n}` : `${mmss(an.best)} sans marcher sur ${s.r} min prévues`;
        if (s.n > 1 ? ok < need : an.best < s.r * 60 * .88) return { ...o, k: 'short', h: 'Séance incomplète', w: fait + '.', a: hot.length ? `Ton cœur est monté à ${fr(pic)}. Refais-la plus lentement : ${lent(hot)}.` : 'Refais la même la prochaine fois, sans rien ajouter.' };
        if (dur || (hot.length && hot.length >= Math.max(1, B.length / 3))) return { ...o, k: 'hot', h: 'Réussie, mais trop dure', w: `${fait}.${hot.length ? s.n > 1 ? ` Cœur trop haut dès le bloc ${B.indexOf(hot[0]) + 1} : ${fr(pic)} au plus haut.` : ` Cœur jusqu’à ${fr(pic)}.` : ` Effort noté ${r.eff} sur 10.`}`, a: `La prochaine fois, cours plus lentement : ${lent(hot.length ? hot : B)}.` };
        return { ...o, k: 'ok', h: 'Séance réussie', w: `${fait}, cœur sous contrôle (${fr(pic)} au plus haut).`, a: 'Continue le plan, à la même allure.' };
      }
      if (s?.race) return { ...o, k: 'ok', h: r.km >= 9.8 ? 'Tu l’as fait : 10 km' : 'Course terminée', w: `${fr(+r.km, 2)} km en ${hm(+r.sec)}.`, a: 'Repos ou marche pendant une semaine, puis on fixe la suite.' };
      const chaud = pic >= HOT || dur;
      return { ...o, k: chaud ? 'hot' : 'libre', h: chaud ? 'Course trop dure' : 'Course facile', w: `${fr(+r.km, 2)} km${pic ? `, cœur jusqu’à ${fr(pic)}` : ''}${r.eff ? `, effort ${r.eff} sur 10` : ''}.`, a: chaud ? `La prochaine fois, cours plus lentement${B.length ? ' : ' + lent(hot.length ? hot : B) : ''}. Tu dois pouvoir parler.` : c >= 0 && i > 1 && !coach ? 'C’est une sortie en plus : garde au moins un jour de repos avant la prochaine.' : 'Bonne allure pour construire ton endurance.' };
    }
    const penible = (r, w, i) => { const v = verdict(r); return (r.eff || 0) >= 8 || tick(w, i)?.f === 3 || v.k === 'short'; };

    // Jour libre le plus proche à partir de q0, jamais collé à une autre course
    const libre = (q0, autres) => { for (let q = q0; q < 7; q++) if (autres.every(o => Math.abs(o - q) > 1)) return q; return null; };
    const deplace = (D, q) => { const c = Math.floor(diff(D, D0) / 7), L = daysOf(D).filter(x => x !== dow(D)).concat(q).sort(); return { wd: { ...cfg.wd, [c]: L } }; };

    // Ajustements proposés. Chaque proposition porte la modification exacte des réglages (cfg), appliquée si tu acceptes.
    function propositions() {
      const O = []; if (coach || CI < 0) return O;
      const add_ = x => { if (!cfg.no?.[x.id]) O.push(x); };
      const recule = (T, id, h, w, a) => { const n = CI - lw(T); if (n < 1) return; const m = marge - n; add_({ id, h, w, a: a + (m < 0 ? ` Il faudra repousser ta course de ${-m} semaine${m < -1 ? 's' : ''}.` : ` Il te restera ${m} semaine${m > 1 ? 's' : ''} de marge.`), b: `Reprendre la semaine ${T + 1}`, cfg: { reps: [...RP, ...Array(n).fill(T)], ...(m < 0 ? { race: key(add(race, -m * 7)) } : {}) } }); };
      const ici = ofWeek(CI), t = dow(now), jours = daysOf(now), reste = Math.max(0, 2 - Math.max(ici.length, done(cw, 0) + done(cw, 1)));
      // 1. semaines sautées
      let k = 0; while (CI - 1 - k >= 0 && !ofWeek(CI - 1 - k).length && !done(pl(CI - 1 - k), 0)) k++;
      if (k && !ici.length) { const T = Math.max(0, pl(CI - k) - (k >= 3 ? 1 : 0)); recule(T, 'pause-' + CI, k > 1 ? `${k} semaines sans courir` : 'Semaine sans course', k >= 3 ? 'Après une longue pause, le corps perd un peu : on repart une marche plus bas.' : 'Ça arrive. Reprends où tu en étais, sans rattraper.', 'La suite du plan se décale.'); }
      // 2. semaine trop dure
      else {
        const bilanDur = c => { const L = ofWeek(c).slice(0, 2), w = pl(c), d = L.filter((r, i) => penible(r, w, i)).length, h = L.filter(r => verdict(r).k === 'hot').length; return L.length === 2 && (d >= 1 && h + d >= 2 || d === 2); };
        if (!ici.length && t <= 3 && CI > 0 && bilanDur(CI - 1)) recule(pl(CI - 1), 'dur-' + (CI - 1), 'La semaine passée était trop dure', 'Tes deux séances ont demandé trop d’effort.', 'Refais la même semaine, plus lentement.');
        else if (ici.length >= 2 && bilanDur(CI) && cw < 37 && !RP.includes(cw)) { const m = marge - 1; add_({ id: 'dur-' + CI, h: 'Cette semaine était trop dure', w: 'Tes deux séances ont demandé trop d’effort.', a: 'Refais la même semaine lundi, plus lentement.' + (m < 0 ? ' Il faudra repousser ta course d’une semaine.' : ` Il te restera ${m} semaine${m > 1 ? 's' : ''} de marge.`), b: `Refaire la semaine ${cw + 1}`, cfg: { reps: [...RP, cw], ...(m < 0 ? { race: key(add(race, 7)) } : {}) } }); }
      }
      // 3. aujourd'hui ne convient pas, ou séance manquée
      if (reste && jours.length && cw < 37) {
        const [l, why] = level(), ajd = jours.includes(t), couru = ici.some(r => r.d.slice(0, 10) === key(now)), passes = jours.filter(q => q < t), apres = jours.filter(q => q > t);
        if (ajd && !couru && l === 2 && !st.jours?.[key(now)]?.p) { const q = libre(t + 1, apres); if (q != null) add_({ id: 'jour-' + key(now), h: 'Décale la course d’aujourd’hui', w: why.join(', ').replace(/^./, x => x.toUpperCase()) + '.', a: `Aujourd’hui, marche ou repos. Tu cours ${JR[q]}.`, b: `Déplacer à ${JR[q]}`, cfg: deplace(n0, q) }); }
        else if (!ajd && passes.length && 2 - reste < passes.length && reste > apres.length) { const D = add(n0, passes.at(-1) - t), q = libre(l === 2 ? t + 1 : t, apres); if (q != null) add_({ id: 'manque-' + key(D), h: `Course de ${JR[passes.at(-1)]} manquée`, w: 'Pas grave : une séance déplacée vaut mieux qu’une séance doublée.', a: `Tu peux la faire ${q === t ? 'aujourd’hui' : JR[q]}, avec un jour de repos avant la suivante.`, b: q === t ? 'La faire aujourd’hui' : `La faire ${JR[q]}`, cfg: deplace(D, q) }); }
      }
      return O;
    }

    // Coucher : on avance de 15 min par semaine, seulement si la semaine d'avant a été tenue.
    function dodo() {
      const N = Object.entries(st.jours || {}).filter(([, j]) => j.sd != null).map(([k, j]) => ({ k, c: Math.floor(diff(day(k), D0) / 7), h: j.sd < 12 ? j.sd + 24 : j.sd, f: j.sf, n: j.sn, s: j.s })).sort((a, b) => a.k < b.k ? -1 : 1);
      if (N.length < 5) return null;
      const L = N.slice(-14), lever = med(L.map(x => x.f)), besoin = Math.min(8.25, med(L.map(x => x.n || 8))), ideal = lever + 24 - besoin, S = {};
      for (const x of N) (S[x.c] ??= []).push(x.h);
      let cible = null; const r5 = v => Math.round(v * 12) / 12;
      for (let c = N[0].c; c <= CI; c++) { const prev = S[c - 1]; if (!prev || prev.length < 3) continue; const m = med(prev); cible = cible == null ? Math.max(ideal, m - .25) : m <= cible + .17 ? Math.max(ideal, Math.min(cible, m) - .25) : cible; }
      cible ??= Math.max(ideal, med(N.map(x => x.h)) - .25);
      const sem = N.filter(x => x.c === CI), nuits = N.filter(x => diff(n0, day(x.k)) < 7);
      return { cible: r5(cible), ideal: r5(ideal), lever, moy: nuits.length ? nuits.reduce((a, x) => a + x.s, 0) / nuits.length : null, besoin, tenues: sem.filter(x => x.h <= cible + .17).length, sem: sem.length, txt: hh(r5(cible)), lit: hh(r5(cible) - .25) };
    }

    // Message du matin, les jours de course seulement
    function matin() {
      if (coach || CI < 0 || !daysOf(now).includes(dow(now)) || runs.some(r => r.d.slice(0, 10) === key(now))) return null;
      const M = mission(), [l, why] = level(), p = propositions().find(x => x.id.startsWith('jour-')); if (M.all) return null;
      if (l === 2) return { t: 'Pas de course aujourd’hui', b: `Raison : ${why.join(', ')}. ${p ? p.a : 'Marche tranquille ou repos.'}` };
      if (l === 1) return { t: 'Oui, en version allégée', b: `${name(M.s)}. Raison : ${why.join(', ')}.` };
      return { t: 'Oui, c’est un bon jour pour courir', b: `${name(M.s)}. Doucement : tu dois pouvoir parler.` };
    }
    // Bilan du dimanche, en 3 lignes
    function bilan() {
      const L = ofWeek(CI), S = sorties.filter(r => { const d = diff(n0, day(r.d)); return d >= 0 && d < 7; }), N = Object.entries(st.jours || {}).filter(([k, j]) => { const d = diff(n0, day(k)); return d >= 0 && d < 7 && j.s; }).map(x => x[1].s), D = dodo(), v = L.length ? verdict(L.at(-1)) : null, V = S.filter(r => r.g === 'Vélo'), nx = CI + 1 < 0 ? null : pl(CI + 1);
      const l1 = CI < 0 && !L.length ? `${S.length} sortie${S.length > 1 ? 's' : ''} : ${fr(S.reduce((a, r) => a + +r.km, 0), 1)} km` : `${L.length} course${L.length > 1 ? 's' : ''} sur 2${L.length ? `, ${fr(L.reduce((a, r) => a + +r.km, 0), 1)} km` : ''}${V.length ? `, et ${fr(V.reduce((a, r) => a + +r.km, 0), 0)} km de vélo` : ''}${v ? `. ${v.h}` : ''}`;
      const l2 = N.length ? `Sommeil : ${hm(N.reduce((a, b) => a + b, 0) / N.length * 3600)} par nuit${D ? `. Ce soir, endors-toi vers ${D.txt}` : ''}` : 'Sommeil : pas de mesure cette semaine';
      const l3 = coach ? 'La suite est dans Garmin Coach' : nx == null ? `Départ du plan le ${dl(D0, { day: 'numeric', month: 'long' })}` : `Semaine ${nx + 1} : ${name(sess(nx, 1))}`;
      return { t: 'Ton bilan de la semaine', b: [l1, l2, l3].map(x => x + '.').join('\n') };
    }
    return { CI, cw, pl, aw, lw, marge, runs, wOf, trOf, done, norm, level, mission, verdict, propositions, dodo, matin, bilan, gros, HOT, daysOf, dow };
  }
  globalThis.Logic = { fr, mmss, hm, key, day, add, diff, D0, dl, P, sess, nb, name, SEUIL, analyse, blocs, hh, JR, fusion, make };
})();
