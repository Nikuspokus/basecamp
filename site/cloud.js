// Connexion, lecture et sauvegarde dans Supabase. La clé ci-dessous est publique : c'est la base
// (règles RLS) qui réserve les données au seul propriétaire.
(() => {
  const URL_ = 'https://fqzkrrluyrisrkuechkl.supabase.co', KEY = 'sb_publishable_QLrlH708z-rAzJ6-mG7GnA_mtjlyaG8';
  const sb = window.supabase.createClient(URL_, KEY), $ = i => document.getElementById(i);
  const COLS = ['runs', 'marches', 'jours', 'ticks', 'cfg'];
  // Ce que Garmin fournit prime sur une saisie manuelle (sauf le titre) et n'est pas recopié dans « saisies ».
  let garmin = { runs: {}, marches: {}, jours: {} }, last = {}, subs = {}, loading = null, sync = null;
  const must = ({ data, error }) => { if (error) throw error; return data; };

  async function load() {
    return loading ??= (async () => {
      const [se, jo, sa, sy, me] = await Promise.all([
        sb.from('seances').select('id,type,data').order('debut', { ascending: false }).limit(1000).then(must),
        sb.from('jours').select('jour,data').order('jour', { ascending: false }).limit(1000).then(must),
        sb.from('saisies').select('col,id,data').limit(1000).then(must),
        sb.from('synchros').select('quand,ok,detail').order('quand', { ascending: false }).limit(1).then(must),
        sb.from('mesures').select('cle,jour,data').order('jour').limit(1000).then(must),
      ]);
      const G = { runs: {}, marches: {}, jours: {} }, all = Object.fromEntries([...COLS, 'velos', 'mes'].map(c => [c, {}]));
      for (const x of se) { const c = /running$/.test(x.type) ? 'runs' : /(walking|hiking)$/.test(x.type) ? 'marches' : null, { essais, ...d } = x.data; if (c) G[c][d.d] = d; else if (/(cycling|biking)$/.test(x.type)) { delete d.tr; all.velos[d.d] = d; } }
      for (const x of jo) G.jours[x.jour] = { ...x.data, ...(x.data.im != null ? { mi: x.data.im + 2 * (x.data.iv || 0) } : {}) };
      for (const x of me) if (x.cle === 'poids' && x.data.kg) (G.jours[x.jour] ??= {}).kga = x.data.kg; else if (x.cle === 'vo2' && x.data.v) (all.mes.vo2 ??= { l: [] }).l.push([x.jour, x.data.v]); else if (x.cle === 'age' || x.cle === 'zones') all.mes[x.cle] = x.data;
      for (const x of sa) all[x.col][x.id] = x.data;
      for (const c in G) for (const [id, g] of Object.entries(G[c])) { const u = all[c][id]; all[c][id] = { ...u, ...g, ...(u?.t ? { t: u.t } : {}) }; }
      const ps = Object.keys(all.jours).filter(d => all.jours[d].kga).sort(); for (const d of ps) all.jours[d].kg = +(all.jours[d].kga - all.jours[ps[0]].kga).toFixed(1);
      const u = all.cfg.reglages; all.cfg.reglages = { fcmax: 180, ...u, ...(u?.fcu ? {} : all.mes.zones?.max ? { fcmax: all.mes.zones.max } : {}) };
      garmin = G; sync = sy[0] ?? null; status();
      for (const c of ['mes', 'velos', ...COLS]) { const s = JSON.stringify(all[c]); if (s === last[c]) continue; last[c] = s; subs[c]?.({ docs: Object.entries(all[c]).map(([id, d]) => ({ id, data: () => d })) }); }
    })().finally(() => { loading = null; });
  }

  const db = {
    doc(p) {
      const [col, id] = p.split('/');
      return {
        async set(v) {
          const g = garmin[col]?.[id], data = { ...v };
          if (g) for (const k in g) if (k !== 't') delete data[k];
          must(await sb.from('saisies').upsert({ col, id, data, maj: new Date().toISOString() })); delete last[col];
        },
        async delete() { must(await sb.from('saisies').delete().eq('col', col).eq('id', id)); delete last[col]; },
      };
    },
    collection: c => ({ onSnapshot(f) { subs[c] = f; } }),
  };

  function status() {
    const e = $('gSync'); if (!e) return;
    if (!sync) { e.textContent = 'Aucune synchro pour le moment.'; return; }
    const d = new Date(sync.quand), q = d.toLocaleString('fr-FR', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
    const ko = (sync.detail?.erreurs || []).join(' ; ');
    e.textContent = sync.ok ? `Dernière synchro ${q}.` : /jeton|ABSENTE|absente/.test(ko) ? `Garmin a refusé la clé ${q}. Elle a sans doute expiré : crée-en une autre et remplace-la dans Supabase.` : `Synchro incomplète ${q} : ${ko}`;
    e.classList.toggle('ko', !sync.ok);
  }

  async function syncNow() {
    const b = $('bSync'), av = sync?.quand; b.disabled = true; $('gSync').textContent = 'Lecture de Garmin…';
    try {
      const go = must(await sb.rpc('demander_synchro'));
      if (!go) { await load(); status(); $('gSync').textContent += ' Une demande vient d’être faite : réessaie dans 2 minutes.'; return; }
      for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 4000)); await load(); if (sync?.quand !== av) return; $('gSync').textContent = 'Lecture de Garmin…'; }
      $('gSync').textContent = 'Garmin met plus de temps que prévu. Les données arriveront toutes seules.';
    } catch { $('gSync').textContent = 'Pas de connexion. Réessaie plus tard.'; }
    finally { b.disabled = false; }
  }

  const show = on => { $('login').hidden = !on; document.documentElement.classList.toggle('locked', on); if (on) $('lMail').focus(); };
  const known = () => Object.keys(localStorage).some(k => /^sb-.*-auth-token$/.test(k));

  // Rend la base une fois connecté. Hors ligne, l'application reste lisible avec la dernière copie.
  const ready = new Promise(res => {
    const open = async () => { const { data } = await sb.auth.getSession(); if (data.session) { show(false); res(db); return true; } return false; };
    open().then(ok => { if (!ok) { if (known() && !navigator.onLine) addEventListener('online', open); else show(true); } });
    $('lForm').onsubmit = async e => {
      e.preventDefault(); const b = $('lGo'), m = $('lMsg'); b.disabled = true; m.textContent = 'Connexion…';
      const { error } = await sb.auth.signInWithPassword({ email: $('lMail').value.trim(), password: $('lPass').value });
      b.disabled = false; $('lPass').value = '';
      if (error) { m.textContent = error.status === 400 ? 'E-mail ou mot de passe incorrect.' : 'Connexion impossible. Vérifie ton réseau, puis réessaie.'; $('lPass').focus(); return; }
      m.textContent = ''; await open();
    };
  });
  sb.auth.onAuthStateChange(ev => { if (ev === 'SIGNED_OUT') show(true); });

  async function logout() {
    if (JSON.parse(localStorage.getItem('bcq') || '[]').length && !confirm('Des saisies ne sont pas encore envoyées et seront perdues. Se déconnecter ?')) return;
    await sb.auth.signOut({ scope: 'local' }); for (const k of ['bc', 'bcq']) localStorage.removeItem(k); location.reload();
  }
  addEventListener('DOMContentLoaded', () => { $('bSync').onclick = syncNow; $('bOut').onclick = logout; });
  const wake = () => { if (document.visibilityState === 'visible' && $('login').hidden) load().catch(() => {}); };
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake); setInterval(wake, 3e5);
  window.cloud = { ready, load };

  // Mise à jour de l'application : la nouvelle version s'installe seule, sans couper une saisie en cours.
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
    const had = !!navigator.serviceWorker.controller, t0 = Date.now();
    navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); }));
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; if (document.hidden || Date.now() - t0 < 5000) location.reload(); else document.addEventListener('visibilitychange', () => location.reload(), { once: true }); });
  }
})();
