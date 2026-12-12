/*
 * ASTRA-FP/1 — astronomical fingerprint.
 *
 * 1. Each selected constellation is observed (astro.js) and reduced to integer features:
 *      STAR     altitude/azimuth of every star, quantised to 0.05°, plus above-horizon flag
 *      GEOM     every pairwise angular separation (RA/Dec of date), quantised to 0.01°
 *      ORIENT   position angle of the figure's first→second star in the horizon frame, 0.1°
 *      CENTROID altitude/azimuth of the constellation's mean direction, 0.05°
 *    The lines are hashed: D_c = SHA-256(lines_c). Each D_c is an independent key component.
 * 2. The composite record lists the observation epoch (Julian Day Number), the refraction flag,
 *    every D_c in sorted-ID order, and cross-constellation relations (centroid separation and
 *    altitude difference for every pair). F = SHA-256(composite).
 * Only integers reach the hash, so machines agree unless a value lands within ~1e-12° of a
 * bin edge (probability ~1e-10 per feature). Features are pure functions of the inputs: the
 * fingerprint adds structure, not secrecy — see crypto.js for why a shared secret is required.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const Astro = isNode ? require('./astro.js') : root.AstraAstro;
  const Catalog = isNode ? require('./catalog.js') : root.AstraCatalog;

  const VERSION = 'ASTRA-FP/1';
  const STEP = { POS: 0.05, GEOM: 0.01, ORIENT: 0.1 };
  const q = (x, step) => Math.floor(x / step);
  const sgn = (n) => (n < 0 ? '-' : '+') + String(Math.abs(n)).padStart(5, '0');
  const u = (n) => String(n).padStart(5, '0');

  async function sha256(bytes) {
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  }
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const enc = new TextEncoder();

  function canonicalIds(ids) {
    if (!Array.isArray(ids) || ids.length === 0) throw new Error('Select at least one constellation');
    const uniq = [...new Set(ids.map(String))].sort();
    uniq.forEach((id) => { if (!Catalog.BY_ID[id]) throw new Error(`Unknown constellation: ${id}`); });
    return uniq;
  }

  function centroid(stars) { // mean unit vector in the horizon frame
    let x = 0, y = 0, z = 0;
    for (const s of stars) {
      const a = s.alt * Math.PI / 180, b = s.az * Math.PI / 180;
      x += Math.cos(a) * Math.cos(b); y += Math.cos(a) * Math.sin(b); z += Math.sin(a);
    }
    return { alt: Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI, az: Astro.norm360(Math.atan2(y, x) * 180 / Math.PI) };
  }

  function constellationLines(c) {
    const L = [`CONST|${c.id}|N=${c.stars.length}`];
    for (const s of c.stars) L.push(`STAR|HIP${s.hip}|ALT=${sgn(q(s.alt, STEP.POS))}|AZ=${u(q(s.az, STEP.POS))}|VIS=${s.alt > 0 ? 1 : 0}`);
    for (let i = 0; i < c.stars.length; i++) {
      for (let j = i + 1; j < c.stars.length; j++) {
        const a = c.stars[i], b = c.stars[j];
        L.push(`GEOM|HIP${a.hip}-HIP${b.hip}|SEP=${u(q(Astro.separation(a.raDate, a.decDate, b.raDate, b.decDate), STEP.GEOM))}`);
      }
    }
    const [s0, s1] = c.stars;
    L.push(`ORIENT|PA=${u(q(Astro.bearing(s0.az, s0.alt, s1.az, s1.alt), STEP.ORIENT))}`);
    const ce = centroid(c.stars);
    L.push(`CENTROID|ALT=${sgn(q(ce.alt, STEP.POS))}|AZ=${u(q(ce.az, STEP.POS))}`);
    return { lines: L, centroid: ce };
  }

  // obsInput: {utc, lat, lon, refraction}; ids: constellation IDs. Returns the full trace.
  async function fingerprint(obsInput, ids) {
    const obs = Astro.normalizeObservation(obsInput);
    const sorted = canonicalIds(ids);
    const sky = Astro.observe(obs, sorted.map((id) => Catalog.BY_ID[id]));
    const parts = [];
    for (const c of sky.constellations) {
      const { lines, centroid: ce } = constellationLines(c);
      const canonical = lines.join('\n');
      const digest = await sha256(enc.encode(canonical));
      parts.push({ id: c.id, name: c.name, canonical, lines, digest, hex: hex(digest), centroid: ce, stars: c.stars });
    }
    const cross = [];
    for (let i = 0; i < parts.length; i++) {
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i].centroid, b = parts[j].centroid;
        cross.push(`X|${parts[i].id}-${parts[j].id}|SEP=${u(q(Astro.separation(a.az, a.alt, b.az, b.alt), STEP.GEOM))}|DALT=${sgn(q(a.alt - b.alt, STEP.POS))}`);
      }
    }
    const header = [VERSION, `EPOCH|JDN=${Math.floor(obs.jd + 0.5)}`, `FRAME|HORIZONTAL|REFR=${obs.refraction ? 1 : 0}`];
    const composite = [...header, ...parts.map((p) => `C|${p.id}|${p.hex}`), ...cross].join('\n');
    const digest = await sha256(enc.encode(composite));
    return { version: VERSION, obs, ids: sorted, sky, parts, cross, header, composite, digest, hex: hex(digest) };
  }

  const api = { fingerprint, sha256, hex, canonicalIds, STEP, VERSION };
  if (isNode) module.exports = api; else root.AstraFingerprint = api;
})(typeof self !== 'undefined' ? self : this);
