// Synchro Garmin -> base privee. Lecture seule cote Garmin.
// Appel accepte uniquement avec le secret interne range dans Vault (en-tete x-sync-secret).
// Corps : {"days":3} pour le passage courant, {"historique":true} pour tout reprendre.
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
// Ne garde que les nombres reels, arrondis, et les textes courts.
const net = (o: Record<string, Any>, dec = 2) => Object.fromEntries(Object.entries(o).filter(([, v]) => (typeof v === "number" && isFinite(v)) || (typeof v === "string" && v) || Array.isArray(v)).map(([k, v]) => [k, typeof v === "number" ? +v.toFixed(dec) : v]));
const h1 = (s: Any) => typeof s === "number" ? s / 3600 : undefined;
// Heure locale en heures decimales, a partir de minuit (23 h 30 = 23.5).
const heure = (ms: Any) => typeof ms === "number" ? new Date(ms).getUTCHours() + new Date(ms).getUTCMinutes() / 60 : undefined;

function seance(a: Any, type: string, l: string) {
  const run = (a.splitSummaries ?? []).find((x: Any) => x.splitType === "RWD_RUN");
  const z = [1, 2, 3, 4, 5].map((i) => Math.round(a["hrTimeInZone_" + i] ?? 0));
  return net({
    d: l.slice(0, 10) + "-" + l.slice(11, 13) + l.slice(14, 16), t: a.activityName ?? type,
    km: (a.distance ?? 0) / 1000, sec: Math.round(a.duration ?? 0), fc: Math.round(a.averageHR ?? 0), fmax: Math.round(a.maxHR ?? 0),
    cad: a.averageRunningCadenceInStepsPerMinute && Math.round(a.averageRunningCadenceInStepsPerMinute), up: a.elevationGain,
    chg: a.activityTrainingLoad, te: a.aerobicTrainingEffect, tan: a.anaerobicTrainingEffect, tel: a.trainingEffectLabel,
    cal: a.calories, vmax: a.maxSpeed && a.maxSpeed * 3.6, bbd: a.differenceBodyBattery, vo2: a.vO2MaxValue, eau: a.waterEstimated,
    im: a.moderateIntensityMinutes, iv: a.vigorousIntensityMinutes, mv: a.movingDuration,
    ct: a.avgGroundContactTime, fo: a.avgStrideLength, ov: a.avgVerticalOscillation, rv: a.avgVerticalRatio, pw: a.avgPower,
    rs: run?.duration, rk: run?.distance && run.distance / 1000, rct: run?.avgGroundContactTime, rca: run?.avgStepFrequency, rv1: run?.verticalRatio,
    ...(z.some(Boolean) ? { hz: z } : {}),
  }, 3);
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("non", { status: 405 });
  const [s] = await sql`select decrypted_secret as v from vault.decrypted_secrets where name = 'sync_secret'`;
  if (!s?.v || !(await same(req.headers.get("x-sync-secret") ?? "", s.v))) return new Response("non", { status: 401 });

  const body = await req.json().catch(() => ({}));
  const hist = body.historique === true;
  const days = Math.min(27, Math.max(1, Number(body.days) || 3));
  const to = iso(new Date(Date.now() + 2 * 3600e3)), from = iso(new Date(Date.now() - (hist ? 27 : days) * 864e5));
  const out: Record<string, unknown> = { from, to, ...(hist ? { historique: true } : {}) }, errs: string[] = [];
  try {
    const token = await getToken();
    const raw = async (path: string, accept = "application/json") => {
      const r = await fetch(BASE + path, { headers: { Authorization: "Bearer " + token, Accept: accept }, signal: AbortSignal.timeout(40000) });
      if (!r.ok) { await r.body?.cancel(); throw new Error(path.split("?")[0] + " : HTTP " + r.status); }
      return r;
    };
    // vide : codes acceptes comme « pas de donnee »
    const get = async (path: string, vide = false) => {
      try { const t = await (await raw(path)).text(); return t ? JSON.parse(t) : null; }
      catch (e) { const m = (e as Error).message; if (!(vide && /HTTP (204|404)$/.test(m))) errs.push(m); return null; }
    };

    let nb = 0;
    for (let start = 0; start < 1000; start += 50) {
      const acts = arr(await get(`/activitylist-service/activities/search/activities?start=${start}&limit=50` + (hist ? "" : `&startDate=${from}&endDate=${to}`)));
      for (const a of acts) {
        const type = String(a.activityType?.typeKey ?? a.activityType ?? "inconnu");
        const l = String(a.startTimeLocal).replace("T", " ");
        await sql`insert into public.seances (id, debut, type, data, raw) values (${a.activityId}, ${l.slice(0, 19)}::timestamp, ${type}, ${sql.json(seance(a, type, l) as Any)}, ${sql.json(a)})
          on conflict (id) do update set type = excluded.type, data = public.seances.data || excluded.data, raw = excluded.raw, maj = now()`;
      }
      nb += acts.length;
      if (acts.length < 50) break;
    }
    out.seances = nb;

    // Courbes detaillees : 4 fichiers au plus par passage.
    const todo = await sql`select id, type from public.seances where (type like '%running' or type like '%cycling' or type like '%biking') and not data ? 'tr' and coalesce((data->>'essais')::int, 0) < 3 order by debut desc limit 4`;
    let n = 0;
    for (const { id, type } of todo) {
      try {
        let b = await (await raw("/download-service/files/activity/" + id, "*/*")).arrayBuffer();
        if (new DataView(b).getUint32(0, true) === 0x04034b50) b = await unzip(b);
        const f = fit(b) as Any;
        if (!/running$/.test(type)) delete f.cd;
        await sql`update public.seances set data = data || ${sql.json(f)}, maj = now() where id = ${id}`;
        n++;
      } catch (e) {
        errs.push("fichier de seance : " + (e as Error).message);
        await sql`update public.seances set data = data || jsonb_build_object('essais', coalesce((data->>'essais')::int, 0) + 1) where id = ${id}`;
      }
    }
    out.courbes = n;

    // Jours : on remonte par tranches de 28 jours jusqu'a deux tranches vides.
    let vides = 0, tot = 0;
    for (let c = 0; c < (hist ? 40 : 1) && vides < 2; c++) {
      const fin = c ? iso(new Date(Date.parse(from) - (c - 1) * 28 * 864e5 - 864e5)) : to, deb = c ? iso(new Date(Date.parse(from) - c * 28 * 864e5)) : from;
      const [som, dodo, vfc] = await Promise.all([
        get(`/usersummary-service/v2/dailysummaries?startDate=${deb}&endDate=${fin}`),
        get(`/sleep-service/sleep/dailySleepSummariesByDate?startDate=${deb}&endDate=${fin}`),
        get(`/hrv-service/hrv/daily/${deb}/${fin}`, true),
      ]);
      const J: Record<string, { data: Any; raw: Any }> = {};
      const put = (d: Any, k: string, r: Any, v: Any) => {
        if (!/^\d{4}-\d\d-\d\d/.test(String(d))) return;
        const j = J[String(d).slice(0, 10)] ??= { data: {}, raw: {} };
        j.raw[k] = r;
        Object.assign(j.data, net(v));
      };
      for (const x of arr(som)) put(x.calendarDate, "resume", x, {
        fr: x.heartRate?.restingValue, fmin: x.heartRate?.minValue, fmx: x.heartRate?.maxValue, pas: x.movement?.steps?.value, pg: x.movement?.steps?.goal,
        dist: x.movement?.steps?.distanceInMeters && x.movement.steps.distanceInMeters / 1000, et: x.movement?.floorsAscended?.value,
        b: x.bodyBattery?.maxValue, bmin: x.bodyBattery?.minValue, bc: x.bodyBattery?.chargedValue, bd: x.bodyBattery?.drainedValue,
        st: x.stress?.avgLevel, sth: x.stress?.highStressDurationInMillis && x.stress.highStressDurationInMillis / 60000, sr: x.stress?.restDurationInMillis && x.stress.restDurationInMillis / 60000,
        im: x.intensityMinutes?.moderate, iv: x.intensityMinutes?.vigorous, cal: x.calories?.burnedTotal, cala: x.calories?.burnedActive, resp: x.respiration?.avgValue, o2: x.pulseOx?.avgValue,
      });
      for (const x of arr(dodo)) put(x.calendarDate, "sommeil", x, {
        s: x.sleepTimeSeconds ? h1(x.sleepTimeSeconds) : undefined, ss: x.sleepScores?.overall?.value, sp: h1(x.deepSleepSeconds), sl: h1(x.lightSleepSeconds), sx: h1(x.remSleepSeconds), sa: h1(x.awakeSleepSeconds),
        sn: x.sleepNeed?.actual && x.sleepNeed.actual / 60, sd: heure(x.sleepStartTimestampLocal), sf: heure(x.sleepEndTimestampLocal), sst: x.avgSleepStress, srq: x.averageRespirationValue,
      });
      for (const x of arr(vfc?.hrvSummaries ?? vfc)) put(x.calendarDate, "vfc", x, { v: x.lastNightAvg, vs: x.weeklyAvg, vm: x.lastNight5MinHigh, vq: x.status, v0: x.baseline?.balancedLow, v1: x.baseline?.balancedUpper });
      let utiles = 0;
      for (const [d, j] of Object.entries(J)) {
        if (!Object.keys(j.data).some((k) => ["pas", "fr", "s", "v", "b"].includes(k) && j.data[k])) continue;
        utiles++;
        await sql`insert into public.jours (jour, data, raw) values (${d}::date, ${sql.json(j.data)}, ${sql.json(j.raw)})
          on conflict (jour) do update set data = public.jours.data || excluded.data, raw = public.jours.raw || excluded.raw, maj = now()`;
      }
      tot += utiles; vides = utiles ? 0 : vides + 1;
    }
    out.jours = tot;

    // Mesures plus rares
    const mes = async (cle: string, jour: Any, data: Any, r: Any) => {
      if (!/^\d{4}-\d\d-\d\d/.test(String(jour))) return 0;
      await sql`insert into public.mesures (cle, jour, data, raw) values (${cle}, ${String(jour).slice(0, 10)}::date, ${sql.json(net(data) as Any)}, ${sql.json(r)})
        on conflict (cle, jour) do update set data = excluded.data, raw = excluded.raw, maj = now()`;
      return 1;
    };
    const loin = iso(new Date(Date.now() - (hist ? 360 : 30) * 864e5));
    const [vo2, poids, age, zones] = await Promise.all([
      get(`/metrics-service/metrics/maxmet/daily/${loin}/${to}`, true),
      get(`/weight-service/weight/range/${loin}/${to}?includeAll=true`, true),
      get(`/fitnessage-service/fitnessage/v2/${to}`, true),
      get("/biometric-service/heartRateZones/v2", true),
    ]);
    const m: Record<string, number> = { vo2: 0, poids: 0, age: 0, zones: 0 };
    for (const x of arr(vo2)) for (const k of ["generic", "cycling"]) if (x[k]) m.vo2 += await mes("vo2", x[k].calendarDate, { [k === "generic" ? "v" : "velo"]: x[k].vo2MaxPreciseValue ?? x[k].vo2MaxValue }, x);
    for (const x of arr(poids?.dailyWeightSummaries ?? poids)) { const w = x.latestWeight ?? x; m.poids += await mes("poids", x.summaryDate ?? x.calendarDate ?? w.calendarDate, { kg: w.weight && w.weight / 1000, gras: w.bodyFat, imc: w.bmi }, x); }
    if (age && typeof age === "object") m.age += await mes("age", to, { age: age.fitnessAge, reel: age.chronologicalAge, possible: age.achievableFitnessAge }, age);
    const zs = arr(zones), zd = zs.find((x: Any) => x.sport === "RUNNING") ?? zs.find((x: Any) => x.sport === "DEFAULT") ?? zs[0];
    if (zd) m.zones += await mes("zones", to, { max: zd.maxHeartRateUsed, repos: zd.restingHeartRateUsed, seuil: zd.lactateThresholdHeartRateUsed, mode: zd.trainingMethod, z: [1, 2, 3, 4, 5].map((i) => zd[`zone${i}Floor`]) }, zones);
    out.mesures = m;
  } catch (e) { errs.push((e as Error).message); }
  if (errs.length) out.erreurs = [...new Set(errs)].slice(0, 12);
  await sql`insert into public.synchros (ok, detail) values (${errs.length === 0}, ${sql.json(out as Any)})`;
  return Response.json(out, { status: errs.length ? 207 : 200 });
});
