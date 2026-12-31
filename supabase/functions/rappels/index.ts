// Notifications : le matin d'une course, et le bilan du dimanche soir.
// Appel accepte uniquement avec le secret interne range dans Vault (en-tete x-sync-secret).
import postgres from "npm:postgres@3.4.5";
import webpush from "npm:web-push@3.6.7";
// Regles partagees avec l application, figees a une version du depot : changer l identifiant puis redeployer.
import "https://raw.githubusercontent.com/Nikuspokus/basecamp/fb0965e75ec68b160c8c43c443019aa423246e53/site/logic.js";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });
const SITE = "https://nikuspokus.github.io/basecamp/";
// deno-lint-ignore no-explicit-any
type Any = any;
const Logic = (globalThis as Any).Logic;

async function same(a: string, b: string) {
  const h = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = [await h(a), await h(b)];
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

// Paire de cles creee une seule fois. La cle privee reste dans Vault.
async function cles() {
  const [v] = await sql`select decrypted_secret as s from vault.decrypted_secrets where name = 'vapid'`;
  if (v?.s) return JSON.parse(v.s);
  const k = webpush.generateVAPIDKeys();
  await sql.begin(async (t: Any) => {
    await t`select vault.create_secret(${JSON.stringify(k)}, 'vapid', 'Cles des notifications')`;
    await t`insert into prive.notifs (publique) values (${k.publicKey}) on conflict (seul) do update set publique = excluded.publique`;
  });
  return k;
}

async function envoyer(m: { t: string; b: string; u?: string }, tag: string) {
  const k = await cles(), L = await sql`select id, endpoint, p256dh, auth from public.abonnements`;
  let ok = 0;
  const ko: number[] = [];
  for (const a of L) {
    try {
      const r = webpush.generateRequestDetails({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } }, JSON.stringify({ ...m, tag }), {
        vapidDetails: { subject: SITE, publicKey: k.publicKey, privateKey: k.privateKey }, TTL: 14400, urgency: "high",
      }) as Any;
      const h = { ...r.headers }; delete h["Content-Length"];
      const x = await fetch(r.endpoint, { method: "POST", headers: h, body: r.body, redirect: "error", signal: AbortSignal.timeout(20000) });
      await x.body?.cancel();
      if (x.ok) ok++; else ko.push(x.status);
      if (x.status === 404 || x.status === 410) await sql`delete from public.abonnements where id = ${a.id}`;
    } catch { ko.push(0); }
  }
  return { appareils: L.length, ok, ko };
}

async function etat() {
  const [seances, jours, saisies, mesures] = await Promise.all([
    sql`select id, type, data from public.seances order by debut desc limit 1000`,
    sql`select jour::text, data from public.jours order by jour desc limit 1000`,
    sql`select col, id, data from public.saisies limit 1000`,
    sql`select cle, jour::text, data from public.mesures order by jour limit 1000`,
  ]);
  const { all } = Logic.fusion({ seances, jours, saisies, mesures });
  return { ...all, cfg: all.cfg.reglages };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("non", { status: 405 });
  const [s] = await sql`select decrypted_secret as v from vault.decrypted_secrets where name = 'sync_secret'`;
  if (!s?.v || !(await same(req.headers.get("x-sync-secret") ?? "", s.v))) return new Response("non", { status: 401 });
  const { type = "auto" } = await req.json().catch(() => ({}));

  if (type === "cle") { await cles(); return Response.json({ ok: true }); }
  if (type === "essai") return Response.json(await envoyer({ t: "Notifications activées", b: "Tu recevras un message le matin de tes courses et ton bilan le dimanche soir.", u: "#briefing" }, "essai"));

  // Heure de Paris, lue comme une heure locale (le serveur est en UTC)
  const now = new Date(new Date().toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T")), h = now.getHours(), jour = Logic.key(now);
  let st = await etat(), L = Logic.make(st, now);
  if (type === "apercu") return Response.json({ heure: now.toISOString(), matin: L.matin(), bilan: L.bilan(), propositions: L.propositions() });

  const quoi = h >= 7 && h < 11 ? "matin" : now.getDay() === 0 && h >= 19 && h < 21 ? "bilan" : null;
  if (!quoi) return Response.json({ rien: "hors horaire" });
  if ((await sql`select 1 from prive.envois where jour = ${jour}::date and type = ${quoi}`).length) return Response.json({ rien: "deja envoye" });
  if (!(await sql`select 1 from public.abonnements limit 1`).length) return Response.json({ rien: "aucun appareil" });
  if (quoi === "matin" && !L.matin()) return Response.json({ rien: "pas de course prevue" });

  // La nuit doit etre arrivee de la montre. A 9 h, on envoie avec ce qu'on a.
  if (!st.jours[jour]?.s || quoi === "bilan") {
    await fetch(Deno.env.get("SUPABASE_URL") + "/functions/v1/garmin-sync", { method: "POST", headers: { "Content-Type": "application/json", "x-sync-secret": s.v }, body: '{"days":2}', signal: AbortSignal.timeout(90000) }).then((r) => r.body?.cancel()).catch(() => {});
    st = await etat(); L = Logic.make(st, now);
    if (quoi === "matin" && !st.jours[jour]?.s && h < 9) return Response.json({ rien: "nuit pas encore recue" });
  }
  const m = quoi === "matin" ? L.matin() : L.bilan();
  if (!m) return Response.json({ rien: "plus rien a dire" });
  if (!(await sql`insert into prive.envois (jour, type) values (${jour}::date, ${quoi}) on conflict do nothing returning 1`).length) return Response.json({ rien: "deja envoye" });
  const r = await envoyer({ ...m, u: quoi === "matin" ? "#briefing" : "#recup" }, quoi);
  // Aucun appareil atteint : on reessaiera au prochain passage
  if (!r.ok) await sql`delete from prive.envois where jour = ${jour}::date and type = ${quoi}`;
  else await sql`update prive.envois set detail = ${sql.json(r)} where jour = ${jour}::date and type = ${quoi}`;
  return Response.json({ quoi, ...r });
});
