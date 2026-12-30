// Lecture d'un fichier FIT : allure et frequence cardiaque toutes les 10 s, cadence, denivele, temperature.
type P = { t: number; d: number; h: number; c: number; e?: number };

export function fit(buf: ArrayBuffer) {
  const v = new DataView(buf), H = v.getUint8(0);
  if (new TextDecoder().decode(new Uint8Array(buf, 8, 4)) !== ".FIT") throw Error("format inattendu");
  const end = Math.min(H + v.getUint32(4, true), buf.byteLength);
  const def: Record<number, { g: number; le: boolean; f: number[][]; dv: number }> = {}, pts: P[] = [], x: Record<string, number> = {};
  const E = 631065600;
  let p = H, last = 0;
  while (p < end) {
    const h = v.getUint8(p++);
    let l = h & 15, ts: number | null = null;
    if (h & 128) { l = (h >> 5) & 3; const o = h & 31; last += (o - (last & 31) + 32) % 32; ts = last; }
    else if (h & 64) {
      const le = v.getUint8(p + 1) === 0, g = v.getUint16(p + 2, le), n = v.getUint8(p + 4), f: number[][] = [];
      p += 5;
      for (let i = 0; i < n; i++, p += 3) f.push([v.getUint8(p), v.getUint8(p + 1), v.getUint8(p + 2) & 31]);
      let dv = 0;
      if (h & 32) { const m = v.getUint8(p++); for (let i = 0; i < m; i++, p += 3) dv += v.getUint8(p + 1); }
      def[l] = { g, le, f, dv };
      continue;
    }
    const D = def[l];
    if (!D) throw Error("fichier FIT abime");
    const r: Record<number, number | null> = {};
    for (const [n, z, t] of D.f) {
      let q: number | null = null;
      if (z === 1) { q = t === 1 ? v.getInt8(p) : v.getUint8(p); if (q === (t === 1 ? 127 : 255)) q = null; }
      else if (z === 2) { q = t === 3 ? v.getInt16(p, D.le) : v.getUint16(p, D.le); if (q === (t === 3 ? 32767 : 65535)) q = null; }
      else if (z === 4) { q = t === 5 ? v.getInt32(p, D.le) : v.getUint32(p, D.le); if (q === (t === 5 ? 2147483647 : 4294967295)) q = null; }
      r[n] = q; p += z;
    }
    p += D.dv;
    if (r[253] != null) last = r[253]!; else if (ts != null) r[253] = ts;
    if (D.g === 20 && r[253] != null && r[5] != null) pts.push({ t: (r[253]! + E) * 1000, d: r[5]! / 100, h: r[3] || 0, c: r[4] ? 2 * (r[4]! + (r[53] || 0) / 128) | 0 : 0 });
    if (D.g === 18) { if (r[22]) x.up = r[22]!; if (r[57] != null) x.temp = r[57]!; }
  }
  if (pts.length < 5) throw Error("pas de distance enregistree");
  let e = 0;
  const q: P[] = [{ ...pts[0], e: 0 }];
  for (let i = 1; i < pts.length; i++) { const dt = (pts[i].t - pts[i - 1].t) / 1000; if (dt <= 0) continue; e += dt > 30 ? 1 : dt; q.push({ ...pts[i], e }); }
  if (q.length < 3) throw Error("trop peu de points");
  let j = 0;
  const at = (s: number) => {
    while (j < q.length - 2 && q[j + 1].e! < s) j++;
    const a = q[j], b = q[j + 1], f = Math.max(0, Math.min(1, (s - a.e!) / (b.e! - a.e! || 1)));
    return [a.d + (b.d - a.d) * f, b.h || a.h || 0, b.c || 0];
  };
  const tr: number[] = [], cd: number[] = [];
  let pd = at(0)[0];
  for (let s = 10; s <= e; s += 10) { const [d, h, c] = at(s); tr.push(+Math.max(0, (d - pd) * .36).toFixed(1), h); cd.push(c); pd = d; }
  return { tr, ...(cd.some(Boolean) ? { cd } : {}), ...x };
}

export async function unzip(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const v = new DataView(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw Error("ZIP illisible");
  let p = v.getUint32(e + 16, true);
  for (let i = 0, n = v.getUint16(e + 10, true); i < n; i++) {
    const m = v.getUint16(p + 10, true), cs = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), lo = v.getUint32(p + 42, true);
    const nm = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
    const st = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), b = buf.slice(st, st + cs);
    if (/\.fit$/i.test(nm)) return m === 0 ? b : await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw Error("pas de fichier FIT");
}
