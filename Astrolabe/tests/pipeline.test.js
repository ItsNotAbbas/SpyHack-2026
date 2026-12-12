// End-to-end: fingerprint determinism, encrypt/decrypt, and the full failure matrix.
const test = require('node:test');
const assert = require('node:assert');
const FP = require('../js/fingerprint.js');
const C = require('../js/crypto.js');

const OBS = { utc: '1983-11-08T23:00:00Z', lat: 52.4977, lon: 13.2414, refraction: true };
const IDS = ['ORI', 'UMA', 'CAS'];
const SECRET = 'KESTREL WALTZ UNDER CASSIOPEIA';
const MSG = 'Dead drop compromised. Proceed to fallback site LANTERN.';
const ITER = 100000; // minimum allowed; keeps the suite fast

const authFails = (p) => assert.rejects(p, (e) => e instanceof C.AstraError && e.code === 'AUTH');

test('fingerprint is deterministic and order-independent', async () => {
  const a = await FP.fingerprint(OBS, IDS);
  const b = await FP.fingerprint({ ...OBS }, ['CAS', 'ORI', 'UMA', 'ORI']);
  assert.strictEqual(a.hex, b.hex);
  assert.deepStrictEqual(a.ids, ['CAS', 'ORI', 'UMA']);
  assert.strictEqual(a.parts.length, 3);
  assert.strictEqual(a.cross.length, 3);
  assert.match(a.hex, /^[0-9a-f]{64}$/);
});

test('fingerprint changes with time, place, sky selection and refraction', async () => {
  const base = (await FP.fingerprint(OBS, IDS)).hex;
  const variants = [
    [{ ...OBS, utc: '1983-11-08T23:01:00Z' }, IDS],
    [{ ...OBS, utc: '1984-11-08T23:00:00Z' }, IDS],
    [{ ...OBS, lat: 52.3906 }, IDS],
    [{ ...OBS, lon: 13.0645 }, IDS],
    [{ ...OBS, refraction: false }, IDS],
    [OBS, ['ORI', 'UMA']],
    [OBS, ['ORI', 'UMA', 'CYG']],
  ];
  for (const [o, ids] of variants) assert.notStrictEqual((await FP.fingerprint(o, ids)).hex, base, JSON.stringify([o, ids]));
});

test('per-constellation digests are independent key components', async () => {
  const one = await FP.fingerprint(OBS, ['ORI']);
  const three = await FP.fingerprint(OBS, IDS);
  assert.strictEqual(three.parts.find((p) => p.id === 'ORI').hex, one.parts[0].hex);
});

test('Agent A encrypts, Agent B decrypts with the same parameters', async () => {
  const { package: pkg } = await C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: ITER });
  const armored = C.armor(pkg);
  const out = await C.decrypt({ package: armored, passphrase: SECRET, observation: { ...OBS }, constellations: [...IDS].reverse() });
  assert.strictEqual(out.plaintext, MSG);
});

test('fresh salt and nonce on every encryption', async () => {
  const args = { plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: ITER };
  const [a, b] = await Promise.all([C.encrypt(args), C.encrypt(args)]);
  assert.notStrictEqual(a.package.nonce, b.package.nonce);
  assert.notStrictEqual(a.package.salt, b.package.salt);
  assert.notStrictEqual(a.package.ct, b.package.ct);
});

test('failure matrix: every wrong parameter or tampering fails authentication', async () => {
  const { package: pkg } = await C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: ITER });
  const dec = (over) => C.decrypt({ package: pkg, passphrase: SECRET, observation: OBS, constellations: IDS, ...over });
  await authFails(dec({ observation: { ...OBS, utc: '1983-11-08T23:05:00Z' } }));   // time changed
  await authFails(dec({ observation: { ...OBS, utc: '1983-11-09T23:00:00Z' } }));   // date changed
  await authFails(dec({ constellations: ['ORI', 'UMA', 'CYG'] }));                  // different constellation
  await authFails(dec({ constellations: ['ORI', 'UMA'] }));                         // constellation missing
  await authFails(dec({ observation: { ...OBS, lat: 52.3906, lon: 13.0645 } }));    // location changed (Potsdam)
  await authFails(dec({ observation: { ...OBS, refraction: false } }));             // optional setting changed
  await authFails(dec({ passphrase: 'KESTREL WALTZ UNDER ANDROMEDA' }));            // wrong secret
  const ct = C.unb64(pkg.ct); ct[3] ^= 0x01;
  await authFails(dec({ package: { ...pkg, ct: C.b64(ct) } }));                    // ciphertext bit flip
  await authFails(dec({ package: { ...pkg, alg: { ...pkg.alg, iter: ITER + 1 } } }));         // header (KDF param) tampered
  const salt = C.unb64(pkg.salt); salt[0] ^= 0x80;
  await authFails(dec({ package: { ...pkg, salt: C.b64(salt) } }));                // salt tampered
  const nonce = C.unb64(pkg.nonce); nonce[11] ^= 0x01;
  await authFails(dec({ package: { ...pkg, nonce: C.b64(nonce) } }));              // nonce tampered
  assert.strictEqual((await dec({})).plaintext, MSG);
});

test('packages never carry sky details; injected ones are rejected', async () => {
  const { package: pkg } = await C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: ITER });
  assert.deepStrictEqual(Object.keys(pkg), ['astra', 'alg', 'salt', 'nonce', 'ct']);
  const text = JSON.stringify(pkg);
  for (const leak of ['1983', '52.4977', 'ORI', 'UMA', 'CAS', 'refraction']) assert.ok(!text.includes(leak), leak);
  assert.throws(() => C.parsePackage({ ...pkg, observation: OBS }), (e) => e.code === 'FORMAT' && /sky details/.test(e.message));
  assert.throws(() => C.parsePackage({ ...pkg, constellations: IDS }), (e) => e.code === 'FORMAT');
});

test('malformed input is rejected with clear errors, not crashes', async () => {
  const { package: pkg } = await C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: ITER });
  const fmt = (input) => assert.throws(() => C.parsePackage(input), (e) => e.code === 'FORMAT');
  fmt('not json');
  fmt('{"astra":2}');
  fmt({ ...pkg, extra: 1 });
  fmt({ ...pkg, alg: { ...pkg.alg, extra: 1 } });
  fmt({ ...pkg, nonce: 'AAAA' });
  fmt({ ...pkg, alg: { ...pkg.alg, iter: 10 } });
  fmt({ ...pkg, alg: { ...pkg.alg, aead: 'AES-128-CBC' } });
  fmt('-----BEGIN ASTRA DISPATCH-----\n!!!\n-----END ASTRA DISPATCH-----');
  await assert.rejects(C.decrypt({ package: pkg, passphrase: '', observation: OBS, constellations: IDS }), (e) => e.code === 'PARAM');
  await assert.rejects(C.decrypt({ package: pkg, passphrase: SECRET, observation: OBS, constellations: [] }), (e) => e.code === 'PARAM');
  await assert.rejects(C.decrypt({ package: pkg, passphrase: SECRET, observation: { ...OBS, utc: 'yesterday' }, constellations: IDS }), (e) => e.code === 'PARAM');
  await assert.rejects(C.encrypt({ plaintext: '', passphrase: SECRET, observation: OBS, constellations: IDS }), (e) => e.code === 'PARAM');
});

test('unicode plaintext and passphrase round-trip (NFC normalised)', async () => {
  const msg = 'Встреча у моста — 23:00 ★';
  const { package: pkg } = await C.encrypt({ plaintext: msg, passphrase: 'Café', observation: OBS, constellations: ['LYR'], iterations: ITER });
  const out = await C.decrypt({ package: pkg, passphrase: 'Café', observation: OBS, constellations: ['LYR'] });
  assert.strictEqual(out.plaintext, msg);
});

test('numbers-station groups round-trip and catch copying errors', async () => {
  const { package: pkg } = await C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: ITER });
  const groups = C.toNumbers(pkg);
  assert.match(groups, /^\d{5}( \d{5}|\n\d{5})+$/);
  assert.deepStrictEqual(C.parsePackage(groups), C.parsePackage(pkg));
  assert.strictEqual((await C.decrypt({ package: groups, passphrase: SECRET, observation: OBS, constellations: IDS })).plaintext, MSG);
  const digits = groups.replace(/\s/g, '');
  const wrong = digits.slice(0, 20) + ((Number(digits[20]) + 1) % 10) + digits.slice(21);
  const swapped = digits.slice(0, 30) + digits[31] + digits[30] + digits.slice(32);
  assert.throws(() => C.parsePackage(wrong), (e) => e.code === 'FORMAT' && /Check group/.test(e.message));
  if (digits[30] !== digits[31]) assert.throws(() => C.parsePackage(swapped), (e) => e.code === 'FORMAT');
  assert.throws(() => C.parsePackage(digits.slice(0, -1)), (e) => e.code === 'FORMAT');
  assert.throws(() => C.parsePackage(digits.slice(0, 25) + digits.slice(30)), (e) => e.code === 'FORMAT'); // a whole group dropped
});

test('format 2: hand-copied passphrase spacing is forgiven, bad parameters are refused', async () => {
  const { package: pkg } = await C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: ITER });
  assert.strictEqual(pkg.astra, 2);
  const opened = await C.decrypt({ package: pkg, passphrase: `  ${SECRET.replace(/ /g, '   ')}\n`, observation: OBS, constellations: IDS });
  assert.strictEqual(opened.plaintext, MSG);
  await authFails(C.decrypt({ package: pkg, passphrase: SECRET.toLowerCase(), observation: OBS, constellations: IDS })); // case still matters
  await assert.rejects(C.decrypt({ package: pkg, passphrase: '   ', observation: OBS, constellations: IDS }), (e) => e.code === 'PARAM');
  assert.throws(() => C.parsePackage({ ...pkg, astra: 1 }), (e) => e.code === 'FORMAT' && /format 1/.test(e.message));
  await assert.rejects(C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: OBS, constellations: IDS, iterations: 1 }), (e) => e.code === 'PARAM');
  await assert.rejects(C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: { ...OBS, lat: '' }, constellations: IDS }), /Latitude/);
  await assert.rejects(C.encrypt({ plaintext: MSG, passphrase: SECRET, observation: { ...OBS, lon: null }, constellations: IDS }), /Longitude/);
});
