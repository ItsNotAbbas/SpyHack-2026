/*
 * ASTRA astronomy core — algorithms from J. Meeus, "Astronomical Algorithms" (2nd ed.):
 *   ch.7  Julian Day (proleptic Gregorian calendar)
 *   ch.12 Greenwich mean sidereal time (IAU 1982)
 *   ch.13 Equatorial -> horizontal coordinates
 *   ch.16 Atmospheric refraction (Saemundsson)
 *   ch.21 Rigorous precession J2000 -> date (IAU 1976 ζ, z, θ)
 * Output is the *mean place of date*; nutation, aberration, proper motion and ΔT/ΔUT1 are
 * deliberately omitted (each < ~1 arcmin over the supported range). Accuracy vs the real sky is
 * therefore ~1', far finer than the 0.05° fingerprint bins. Determinism, not ephemeris-grade
 * accuracy, is what the key derivation needs: both parties run this exact algorithm.
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const norm360 = (x) => ((x % 360) + 360) % 360;

  function julianDay(Y, M, D) { // D may be fractional
    if (M <= 2) { Y -= 1; M += 12; }
    const A = Math.floor(Y / 100);
    const B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (Y + 4716)) + Math.floor(30.6001 * (M + 1)) + D + B - 1524.5;
  }

  function gmstDeg(jd) {
    const T = (jd - 2451545.0) / 36525;
    return norm360(280.46061837 + 360.98564736629 * (jd - 2451545.0) + 0.000387933 * T * T - (T * T * T) / 38710000);
  }

  // Returns a function (raDeg, decDeg) J2000 -> {ra, dec} of date. Angles computed once per epoch.
  function precessor(jd) {
    const t = (jd - 2451545.0) / 36525;
    const as = D2R / 3600;
    const zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t ** 3) * as;
    const z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t ** 3) * as;
    const th = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t ** 3) * as;
    const ct = Math.cos(th), st = Math.sin(th);
    return (ra0, dec0) => {
      const a = ra0 * D2R + zeta, d = dec0 * D2R;
      const A = Math.cos(d) * Math.sin(a);
      const B = ct * Math.cos(d) * Math.cos(a) - st * Math.sin(d);
      const C = st * Math.cos(d) * Math.cos(a) + ct * Math.sin(d);
      return { ra: norm360((Math.atan2(A, B) + z) * R2D), dec: Math.atan2(C, Math.hypot(A, B)) * R2D };
    };
  }

  // Hour angle H, declination, latitude in degrees -> altitude, azimuth (from north through east).
  function altAz(hDeg, decDeg, latDeg) {
    const H = hDeg * D2R, d = decDeg * D2R, p = latDeg * D2R;
    const alt = Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H));
    const az = Math.atan2(-Math.cos(d) * Math.sin(H), Math.sin(d) * Math.cos(p) - Math.cos(d) * Math.cos(H) * Math.sin(p));
    return { alt: alt * R2D, az: norm360(az * R2D) };
  }

  // Saemundsson: true altitude -> apparent altitude (degrees). Standard 10 °C, 1010 hPa.
  function refract(alt) {
    if (alt < -1.9) return alt; // formula diverges below ~-2°; star is far below the horizon anyway
    return alt + 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * D2R) / 60;
  }

  // Angle between two points given as (lon, lat) in degrees, numerically stable for all separations.
  function separation(lon1, lat1, lon2, lat2) {
    const l1 = lon1 * D2R, b1 = lat1 * D2R, l2 = lon2 * D2R, b2 = lat2 * D2R;
    const dl = l2 - l1;
    const x = Math.cos(b2) * Math.sin(dl);
    const y = Math.cos(b1) * Math.sin(b2) - Math.sin(b1) * Math.cos(b2) * Math.cos(dl);
    const zc = Math.sin(b1) * Math.sin(b2) + Math.cos(b1) * Math.cos(b2) * Math.cos(dl);
    return Math.atan2(Math.hypot(x, y), zc) * R2D;
  }

  // Initial bearing from point 1 to point 2, measured from the "lat = +90" direction toward +lon.
  function bearing(lon1, lat1, lon2, lat2) {
    const b1 = lat1 * D2R, b2 = lat2 * D2R, dl = (lon2 - lon1) * D2R;
    return norm360(Math.atan2(Math.sin(dl) * Math.cos(b2), Math.cos(b1) * Math.sin(b2) - Math.sin(b1) * Math.cos(b2) * Math.cos(dl)) * R2D);
  }

  const OBS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/;

  // Validates and canonicalises an observation. Throws Error with a user-readable message.
  function normalizeObservation(o) {
    if (!o || typeof o !== 'object') throw new Error('Observation parameters missing');
    const m = OBS_RE.exec(String(o.utc || ''));
    if (!m) throw new Error('Observation time must be UTC in the form YYYY-MM-DDTHH:MM:SSZ');
    const [Y, Mo, D, h, mi, s] = m.slice(1).map(Number);
    const dt = new Date(0); dt.setUTCFullYear(Y, Mo - 1, D); dt.setUTCHours(h, mi, s);
    if (Y < 1 || dt.getUTCFullYear() !== Y || dt.getUTCMonth() !== Mo - 1 || dt.getUTCDate() !== D || h > 23 || mi > 59 || s > 59)
      throw new Error(`Invalid calendar date/time: ${o.utc}`);
    const num = (v) => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '') ? Number(v) : NaN); // '' and null are not 0
    const lat = num(o.lat), lon = num(o.lon);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw new Error('Latitude must be between -90 and +90 degrees');
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) throw new Error('Longitude must be between -180 and +180 degrees');
    const r4 = (x) => Math.round(x * 1e4) / 1e4; // canonical 4-decimal (~11 m) site
    return {
      utc: m[0], lat: r4(lat), lon: r4(lon), refraction: !!o.refraction,
      jd: julianDay(Y, Mo, D) + (h * 3600 + mi * 60 + s) / 86400,
    };
  }

  // Positions of every star of the given constellations for a normalised observation.
  function observe(obs, constellations) {
    const prec = precessor(obs.jd);
    const lst = norm360(gmstDeg(obs.jd) + obs.lon);
    return {
      lst, gmst: gmstDeg(obs.jd),
      constellations: constellations.map((c) => ({
        id: c.id, name: c.name,
        stars: c.stars.map((s) => {
          const p = prec(s.ra, s.dec);
          const h = altAz(lst - p.ra, p.dec, obs.lat);
          const alt = obs.refraction ? refract(h.alt) : h.alt;
          return { ...s, raDate: p.ra, decDate: p.dec, ha: norm360(lst - p.ra), alt, az: h.az };
        }),
      })),
    };
  }

  /*
   * Celestial fix: from the time and the measured altitudes of known stars, find where on Earth
   * the observer stands. Each sighting is a circle of equal altitude; with two stars the circles
   * cross at two points, with three or more there is normally one. Brute-force 1° grid over the
   * globe, then pattern-search refinement of each distinct minimum. Sightings: [{ ra, dec, alt }]
   * (J2000 degrees; alt as observed). refraction: true if the altitudes were not corrected for it.
   */
  function celestialFix(jd, sightings, refraction = false) {
    if (!(sightings.length >= 2)) throw new Error('Need at least two star sightings');
    const prec = precessor(jd), g = gmstDeg(jd);
    const S = sightings.map((s) => ({ ...prec(s.ra, s.dec), alt: s.alt }));
    const err = (lat, lon) => {
      let e = 0;
      for (const s of S) { let h = altAz(g + lon - s.ra, s.dec, lat).alt; if (refraction) h = refract(h); e += (h - s.alt) ** 2; }
      return e;
    };
    const grid = [];
    for (let lat = -89.5; lat < 90; lat += 1) for (let lon = -179.5; lon < 180; lon += 1) grid.push([err(lat, lon), lat, lon]);
    grid.sort((a, b) => a[0] - b[0]);
    const picks = [];
    for (const c of grid) {
      if (picks.length === 2) break;
      if (picks.every((p) => separation(p[2], p[1], c[2], c[1]) > 15)) picks.push(c);
    }
    const fixes = picks.map(([, lat0, lon0]) => {
      let lat = lat0, lon = lon0, e = err(lat, lon);
      for (let step = 0.5; step > 1e-5; step /= 2) {
        for (let moved = true; moved;) {
          moved = false;
          for (const [dl, dn] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
            const la = Math.max(-90, Math.min(90, lat + dl)), lo = lon + dn, v = err(la, lo);
            if (v < e) { lat = la; lon = lo; e = v; moved = true; }
          }
        }
      }
      // Cut: angle between the star bearings at the fix. Near 0° the circles are almost tangent and
      // a small altitude error slides the fix a long way along them.
      const az = S.map((s) => altAz(g + lon - s.ra, s.dec, lat).az);
      let cut = 0;
      for (let i = 0; i < az.length; i++) for (let j = i + 1; j < az.length; j++) { const d = Math.abs(az[i] - az[j]) % 180; cut = Math.max(cut, Math.min(d, 180 - d)); }
      return { lat, lon: ((lon + 540) % 360) - 180, rms: Math.sqrt(e / S.length), cut };
    }).sort((a, b) => a.rms - b.rms);
    // Both seeds can slide into the same minimum when the circles barely cross: keep one.
    return fixes.length === 2 && separation(fixes[0].lon, fixes[0].lat, fixes[1].lon, fixes[1].lat) < 1 ? fixes.slice(0, 1) : fixes;
  }

  const api = { julianDay, gmstDeg, precessor, altAz, refract, separation, bearing, normalizeObservation, observe, norm360, celestialFix };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AstraAstro = api;
})(typeof self !== 'undefined' ? self : this);
