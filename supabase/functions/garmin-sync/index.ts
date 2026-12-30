// Synchro Garmin -> base privee. Lecture seule cote Garmin.
// Appel accepte uniquement avec le secret interne range dans Vault (en-tete x-sync-secret).
import postgres from "npm:postgres@3.4.5";
import { fit, unzip } from "./fit.ts";

const BASE = "https://personal.connectapi.garmin.com";
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 2 });
// deno-lint-ignore no-explicit-any
type Any = any;

async function same(a: string, b: string) {
  const h = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = [await h(a), await h(b)];
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

async function getToken() {
  const key = Deno.env.get("GARMIN_API_KEY")?.trim();
  if (!key) throw new Error("GARMIN_API_KEY absente");
  const r = await fetch(BASE + "/personalapitoken-service/personal-api/personal-api-key/token", {
    method: "POST",
    headers: { Authorization: "ApiKey " + key, Accept: "*/*" },
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new Error("jeton Garmin refuse : HTTP " + r.status);
  const t = (await r.text()).trim();
  if (t.startsWith("{")) {
    const j = JSON.parse(t);
    return String(j.access_token ?? j.accessToken ?? j.token);
  }
  return t.replace(/^"|"$/g, "");
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const arr = (x: Any): Any[] => {
  if (Array.isArray(x)) return x;
  if (x && typeof x === "object") for (const v of Object.values(x)) if (Array.isArray(v)) return v as Any[];
  return [];
};

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("non", { status: 405 });
  const [s] = await sql`select decrypted_secret as v from vault.decrypted_secrets where name = 'sync_secret'`;
  if (!s?.v || !(await same(req.headers.get("x-sync-secret") ?? "", s.v))) return new Response("non", { status: 401 });

  const body = await req.json().catch(() => ({}));
  const days = Math.min(27, Math.max(1, Number(body.days) || 3));
  const to = iso(new Date(Date.now() + 2 * 3600e3)), from = iso(new Date(Date.now() - days * 864e5));
  const out: Record<string, unknown> = { from, to }, errs: string[] = [];
  try {
    const token = await getToken();
    const raw = async (path: string, accept = "application/json") => {
      const r = await fetch(BASE + path, { headers: { Authorization: "Bearer " + token, Accept: accept }, signal: AbortSignal.timeout(40000) });
      if (!r.ok) { await r.body?.cancel(); throw new Error(path.split("?")[0] + " : HTTP " + r.status); }
      return r;
    };
    const get = async (path: string) => {
      try { const t = await (await raw(path)).text(); return t ? JSON.parse(t) : null; }
      catch (e) { errs.push((e as Error).message); return null; }
    };

    const acts = arr(await get(`/activitylist-service/activities/search/activities?start=0&limit=50&startDate=${from}&endDate=${to}`));
    for (const a of acts) {
      const type = String(a.activityType?.typeKey ?? a.activityType ?? "inconnu");
      const l = String(a.startTimeLocal).replace("T", " ");
      const data: Any = {
        d: l.slice(0, 10) + "-" + l.slice(11, 13) + l.slice(14, 16), t: a.activityName ?? type,
        km: (a.distance ?? 0) / 1000, sec: Math.round(a.duration ?? 0), fc: Math.round(a.averageHR ?? 0), fmax: Math.round(a.maxHR ?? 0),
      };
      const cad = a.averageRunningCadenceInStepsPerMinute; if (cad) data.cad = Math.round(cad);
      if (a.elevationGain != null) data.up = Math.round(a.elevationGain);
      await sql`insert into public.seances (id, debut, type, data, raw) values (${a.activityId}, ${l.slice(0, 19)}::timestamp, ${type}, ${sql.json(data)}, ${sql.json(a)})
        on conflict (id) do update set type = excluded.type, data = public.seances.data || excluded.data, raw = excluded.raw, maj = now()`;
    }
    out.seances = acts.length;

    // Courbes seconde par seconde : 4 fichiers au plus par passage.
    const todo = await sql`select id from public.seances where type like '%running' and not data ? 'tr' and coalesce((data->>'essais')::int, 0) < 3 order by debut desc limit 4`;
    let n = 0;
    for (const { id } of todo) {
      try {
        let b = await (await raw("/download-service/files/activity/" + id, "*/*")).arrayBuffer();
        if (new DataView(b).getUint32(0, true) === 0x04034b50) b = await unzip(b);
        await sql`update public.seances set data = data || ${sql.json(fit(b) as Any)}, maj = now() where id = ${id}`;
        n++;
      } catch (e) {
        errs.push("fichier de seance : " + (e as Error).message);
        await sql`update public.seances set data = data || jsonb_build_object('essais', coalesce((data->>'essais')::int, 0) + 1) where id = ${id}`;
      }
    }
    out.courbes = n;

    const [som, dodo, vfc] = await Promise.all([
      get(`/usersummary-service/v2/dailysummaries?startDate=${from}&endDate=${to}`),
      get(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${from}&endDate=${to}`),
      get(`/hrv-service/hrv/daily/${from}/${to}`),
    ]);
    const J: Record<string, { data: Any; raw: Any }> = {};
    const put = (d: Any, k: string, r: Any, v: Any) => {
      if (!/^\d{4}-\d\d-\d\d/.test(String(d))) return;
      const j = J[String(d).slice(0, 10)] ??= { data: {}, raw: {} };
      j.raw[k] = r;
      for (const [x, y] of Object.entries(v)) if (typeof y === "number" && isFinite(y)) j.data[x] = y;
    };
    for (const x of arr(som)) put(x.calendarDate, "resume", x, { fr: x.heartRate?.restingValue, pas: x.movement?.steps?.value, b: x.bodyBattery?.maxValue, st: x.stress?.avgLevel });
    for (const x of arr(dodo)) put(x.calendarDate, "sommeil", x, { s: x.sleepTimeSeconds ? +(x.sleepTimeSeconds / 3600).toFixed(1) : undefined, ss: x.sleepScores?.overall?.value });
    for (const x of arr(vfc?.hrvSummaries ?? vfc)) put(x.calendarDate, "vfc", x, { v: x.lastNightAvg, vs: x.weeklyAvg });
    for (const [d, j] of Object.entries(J)) {
      await sql`insert into public.jours (jour, data, raw) values (${d}::date, ${sql.json(j.data)}, ${sql.json(j.raw)})
        on conflict (jour) do update set data = public.jours.data || excluded.data, raw = public.jours.raw || excluded.raw, maj = now()`;
    }
    out.jours = Object.keys(J).length;
  } catch (e) { errs.push((e as Error).message); }
  if (errs.length) out.erreurs = errs;
  await sql`insert into public.synchros (ok, detail) values (${errs.length === 0}, ${sql.json(out as Any)})`;
  return Response.json(out, { status: errs.length ? 207 : 200 });
});
