// Astronomy core vs worked examples in Meeus, "Astronomical Algorithms" (2nd ed.).
const test = require('node:test');
const assert = require('node:assert');
const A = require('../js/astro.js');
const { BY_ID, CONSTELLATIONS } = require('../js/catalog.js');

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (tol ${tol})`);

test('Julian Day (Meeus ex. 7.a and J2000)', () => {
  assert.strictEqual(A.julianDay(2000, 1, 1.5), 2451545.0);
  near(A.julianDay(1957, 10, 4.81), 2436116.31, 1e-9, 'Sputnik launch');
});

test('Greenwich mean sidereal time (Meeus ex. 12.a, 12.b)', () => {
  near(A.gmstDeg(2446895.5), (13 + 10 / 60 + 46.3668 / 3600) * 15, 1e-5, '1987-04-10 0h UT');
  near(A.gmstDeg(A.julianDay(1987, 4, 10 + (19 + 21 / 60) / 24)), (8 + 34 / 60 + 57.0896 / 3600) * 15, 1e-5, '1987-04-10 19:21 UT');
});

test('Rigorous precession (Meeus ex. 21.b, θ Persei to 2028 Nov 13.19)', () => {
  const t = (A.julianDay(2028, 11, 13.19) - 2451545) / 365.25; // years, for proper motion
  const ra0 = (2 + 44 / 60 + 11.986 / 3600) * 15 + (0.03425 * t * 15) / 3600;
  const dec0 = 49 + 13 / 60 + 42.48 / 3600 + (-0.0895 * t) / 3600;
  const p = A.precessor(A.julianDay(2028, 11, 13.19))(ra0, dec0);
  near(p.ra, (2 + 46 / 60 + 11.331 / 3600) * 15, 0.01 / 3600 * 15, 'RA');
  near(p.dec, 49 + 20 / 60 + 54.54 / 3600, 0.05 / 3600, 'Dec');
});

test('Horizontal coordinates (Meeus ex. 13.b, Venus from Washington)', () => {
  const H = 64.352133, dec = -(6 + 43 / 60 + 11.61 / 3600), lat = 38 + 55 / 60 + 17 / 3600;
  const h = A.altAz(H, dec, lat);
  near(h.alt, 15.1249, 1e-4, 'altitude');
  near(h.az, 68.0337 + 180, 1e-4, 'azimuth (Meeus measures from south)');
});

test('Refraction at the horizon is ~29 arcmin (Saemundsson)', () => {
  near(A.refract(0) * 60, 29, 1, 'R(0°)');
  near(A.refract(90), 90, 1e-3, 'R(90°)');
});

test('Catalogue geometry matches known angular separations', () => {
  const star = (id, key) => BY_ID[id].stars.find((s) => s.key === key);
  const sep = (a, b) => A.separation(a.ra, a.dec, b.ra, b.dec);
  near(sep(star('UMA', 'dubhe'), star('UMA', 'merak')), 5.37, 0.05, 'Dubhe–Merak (pointers)');
  near(sep(star('ORI', 'betelgeuse'), star('ORI', 'rigel')), 18.6, 0.1, 'Betelgeuse–Rigel');
  near(sep(star('LYR', 'vega'), star('CYG', 'deneb')), 23.8, 0.2, 'Vega–Deneb');
  near(star('UMI', 'polaris').dec, 89.264, 0.001, 'Polaris J2000 declination');
  assert.ok(CONSTELLATIONS.length >= 8);
});

test('Observation validation rejects bad input', () => {
  assert.throws(() => A.normalizeObservation({ utc: '2026-02-30T00:00:00Z', lat: 0, lon: 0 }), /Invalid calendar/);
  assert.throws(() => A.normalizeObservation({ utc: '2026-01-01 00:00', lat: 0, lon: 0 }), /UTC/);
  assert.throws(() => A.normalizeObservation({ utc: '2026-01-01T00:00:00Z', lat: 91, lon: 0 }), /Latitude/);
  assert.throws(() => A.normalizeObservation({ utc: '2026-01-01T00:00:00Z', lat: 0, lon: 'x' }), /Longitude/);
  assert.strictEqual(A.normalizeObservation({ utc: '2026-01-01T00:00:00Z', lat: 51.123456, lon: -0.1 }).lat, 51.1235);
});

test('Polaris sits at altitude ≈ observer latitude', () => {
  const obs = A.normalizeObservation({ utc: '2026-12-12T22:00:00Z', lat: 52.5, lon: 13.4 });
  const polaris = A.observe(obs, [BY_ID.UMI]).constellations[0].stars[0];
  near(polaris.alt, 52.5, 0.8, 'Polaris altitude');
});

test('celestial fix recovers the observer from measured star altitudes', () => {
  const { BY_ID } = require('../js/catalog.js');
  const star = (id, key) => BY_ID[id].stars.find((s) => s.key === key);
  const o = A.normalizeObservation({ utc: '1983-11-08T23:00:00Z', lat: 52.4977, lon: 13.2414, refraction: true });
  const prec = A.precessor(o.jd), lst = A.norm360(A.gmstDeg(o.jd) + o.lon);
  const sight = (s) => { const p = prec(s.ra, s.dec); return { ra: s.ra, dec: s.dec, alt: A.refract(A.altAz(lst - p.ra, p.dec, o.lat).alt) }; };
  const three = [star('UMA', 'dubhe'), star('ORI', 'betelgeuse'), star('CAS', 'schedar')].map(sight);
  const [best] = A.celestialFix(o.jd, three, true);
  assert.ok(Math.abs(best.lat - o.lat) < 0.01 && Math.abs(best.lon - o.lon) < 0.01, JSON.stringify(best));
  // Two stars: two candidate positions, one of them is the true site.
  const two = A.celestialFix(o.jd, three.slice(0, 2), true);
  assert.strictEqual(two.length, 2);
  assert.ok(two.some((c) => Math.abs(c.lat - o.lat) < 0.01 && Math.abs(c.lon - o.lon) < 0.01), JSON.stringify(two));
  assert.ok(two[0].cut > 60, 'good crossing angle');
  // Betelgeuse and Sadr sit almost opposite each other: the circles nearly touch, so the cut is weak.
  const weak = A.celestialFix(o.jd, [star('ORI', 'betelgeuse'), star('CYG', 'sadr')].map(sight), true);
  assert.ok(weak[0].cut < 15, JSON.stringify(weak));
  // Refraction off: the sightings are true altitudes.
  const trueSight = (s) => { const p = prec(s.ra, s.dec); return { ra: s.ra, dec: s.dec, alt: A.altAz(lst - p.ra, p.dec, o.lat).alt }; };
  const [plain] = A.celestialFix(o.jd, [star('UMA', 'dubhe'), star('ORI', 'betelgeuse'), star('CAS', 'schedar')].map(trueSight), false);
  assert.ok(Math.abs(plain.lat - o.lat) < 0.01 && Math.abs(plain.lon - o.lon) < 0.01, JSON.stringify(plain));
});
