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
      const { all, garmin: G } = window.Logic.fusion({ seances: se, jours: jo, saisies: sa, mesures: me });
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

  // Notifications (Web Push) : l'abonnement de cet appareil est rangé dans la base privée.
  const pushOk = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  let abo = null;
  const b64 = k => { const s = atob(k.replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, x => x.charCodeAt(0)); };
  const notif = () => !pushOk ? 'impossible' : abo && Notification.permission === 'granted' ? 'oui' : Notification.permission === 'denied' ? 'refus' : 'non';
  function nVue(t) {
    const e = notif(), m = $('nMsg'); if (!m) return;
    m.textContent = t || { oui: 'Activées sur cet appareil.', non: 'Pas encore activées sur cet appareil.', refus: 'Bloquées par le navigateur : autorise-les dans les réglages du site, puis reviens ici.', impossible: 'Cet appareil ne les accepte pas ici. Sur Mac, ouvre Basecamp depuis le Dock.' }[e];
    $('bPush').hidden = e === 'impossible' || e === 'refus'; $('bPush').textContent = e === 'oui' ? 'Désactiver sur cet appareil' : 'Activer sur cet appareil'; $('bPush').classList.toggle('go', e !== 'oui'); $('bEss').hidden = e !== 'oui';
  }
  const range = async s => { const j = s.toJSON(); must(await sb.from('abonnements').upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, appareil: /Android/.test(navigator.userAgent) ? 'Android' : /Mac/.test(navigator.userAgent) ? 'Mac' : 'Autre' }, { onConflict: 'endpoint' })); };
  async function nInit() { if (pushOk) try { const r = await navigator.serviceWorker.getRegistration(); abo = await r?.pushManager.getSubscription() || null; if (abo && Notification.permission === 'granted') await range(abo); } catch {} nVue(); }
  async function bascule() {
    const b = $('bPush'); b.disabled = true;
    try {
      if (notif() === 'oui') { const u = abo.endpoint; await abo.unsubscribe(); abo = null; must(await sb.from('abonnements').delete().eq('endpoint', u)); nVue(); return; }
      if (await Notification.requestPermission() !== 'granted') { nVue(); return; }
      const cle = must(await sb.rpc('cle_notifs')); if (!cle) throw Error('cle');
      abo = await (await navigator.serviceWorker.ready).pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(cle) });
      await range(abo); nVue();
    } catch { if (abo) { await abo.unsubscribe().catch(() => {}); abo = null; } nVue('L’activation n’a pas abouti. Vérifie ta connexion, puis réessaie.'); }
    finally { b.disabled = false; }
  }
  async function essai() { try { nVue(must(await sb.rpc('essai_notif')) ? 'Essai envoyé : il arrive dans quelques secondes.' : 'Un essai vient de partir. Attends 20 secondes.'); } catch { nVue('Essai impossible. Vérifie ta connexion.'); } }

  async function logout() {
    if (JSON.parse(localStorage.getItem('bcq') || '[]').length && !confirm('Des saisies ne sont pas encore envoyées et seront perdues. Se déconnecter ?')) return;
    if (abo) { const u = abo.endpoint; await abo.unsubscribe().catch(() => {}); await sb.from('abonnements').delete().eq('endpoint', u); }
    await sb.auth.signOut({ scope: 'local' }); for (const k of ['bc', 'bcq']) localStorage.removeItem(k); location.reload();
  }
  addEventListener('DOMContentLoaded', () => { $('bSync').onclick = syncNow; $('bOut').onclick = logout; $('bPush').onclick = bascule; $('bEss').onclick = essai; nVue(); });
  const wake = () => { if (document.visibilityState === 'visible' && $('login').hidden) load().catch(() => {}); };
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake); setInterval(wake, 3e5);
  window.cloud = { ready, load, notif };
  ready.then(nInit);

  // Mise à jour de l'application : la nouvelle version s'installe seule, sans couper une saisie en cours.
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
    const had = !!navigator.serviceWorker.controller, t0 = Date.now();
    navigator.serviceWorker.register('sw.js').then(r => document.addEventListener('visibilitychange', () => { if (!document.hidden) r.update().catch(() => {}); }));
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) return; if (document.hidden || Date.now() - t0 < 5000) location.reload(); else document.addEventListener('visibilitychange', () => location.reload(), { once: true }); });
  }
})();
