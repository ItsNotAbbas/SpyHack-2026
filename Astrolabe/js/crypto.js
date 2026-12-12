/*
 * ASTRA cryptographic layer (WebCrypto only — no homemade primitives).
 *
 *   F  = ASTRA-FP/1 astronomical fingerprint                     32 bytes  (fingerprint.js)
 *   S  = PBKDF2-HMAC-SHA256(passphrase, salt || F, iter)         32 bytes  (every guess, of the
 *        passphrase OR of the sky, pays the full stretch)
 *   K  = HKDF-SHA256(IKM = S || F, salt, info = "ASTRA/2|AES-256-GCM|<ids>")   256-bit key
 * The passphrase is NFC-normalised, trimmed and has inner whitespace collapsed, so a stray space
 * copied down by hand does not lock the recipient out.
 *   C  = AES-256-GCM(K, nonce = 96 random bits, AAD = canonical package header)
 *
 * The fingerprint is never used alone: it is a deterministic function of parameters that may be
 * guessable (dates, cities, famous constellations). Secrecy rests on the passphrase; the sky adds a
 * second, independently agreed factor. GCM authenticates ciphertext *and* header, so any change to
 * the package, or any wrong parameter, fails with one indistinguishable authentication error.
 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const FP = isNode ? require('./fingerprint.js') : root.AstraFingerprint;
  const subtle = crypto.subtle;
  const enc = new TextEncoder(), dec = new TextDecoder('utf-8', { fatal: true });

  const ALG = { kdf: 'PBKDF2-HMAC-SHA256', hkdf: 'HKDF-SHA256', aead: 'AES-256-GCM', fp: FP.VERSION };
  const VERSION = 2; // 2: the sky fingerprint is inside the PBKDF2 stretch
  const DEFAULT_ITER = 600000; // OWASP 2023 recommendation for PBKDF2-HMAC-SHA256
  const ITER_MIN = 100000, ITER_MAX = 5000000;
  const ARMOR_BEGIN = '-----BEGIN ASTRA DISPATCH-----', ARMOR_END = '-----END ASTRA DISPATCH-----';

  class AstraError extends Error {
    constructor(code, message) { super(message); this.code = code; this.name = 'AstraError'; }
  }

  const concat = (...arrs) => {
    const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
    let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
    return out;
  };
  const b64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
  const unb64 = (str, field) => {
    if (typeof str !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(str)) throw new AstraError('FORMAT', `Field "${field}" is not valid base64`);
    try { return Uint8Array.from(atob(str), (c) => c.charCodeAt(0)); } catch { throw new AstraError('FORMAT', `Field "${field}" is not valid base64`); }
  };

  const normalizePassphrase = (p) => (typeof p === 'string' ? p.normalize('NFC').trim().replace(/\s+/g, ' ') : '');
  async function deriveKey({ passphrase, fp, salt, iterations, ids }) {
    const phrase = normalizePassphrase(passphrase);
    if (!phrase) throw new AstraError('PARAM', 'Shared secret is required');
    const pw = await subtle.importKey('raw', enc.encode(phrase), 'PBKDF2', false, ['deriveBits']);
    const stretched = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: concat(salt, fp.digest), iterations }, pw, 256));
    const ikm = await subtle.importKey('raw', concat(stretched, fp.digest), 'HKDF', false, ['deriveBits']);
    const info = `ASTRA/2|AES-256-GCM|${ids.join(',')}`;
    const raw = new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, ikm, 256));
    const key = await subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    // Key ID: a one-way tag for on-screen comparison only. Never transmitted.
    const keyId = FP.hex(await FP.sha256(concat(enc.encode('ASTRA-KEY-ID'), raw))).slice(0, 16);
    raw.fill(0); stretched.fill(0);
    return { key, keyId, info };
  }

  // Header fields in a fixed order; this exact string is the GCM additional authenticated data.
  // The package never names the sky: constellations, time and place travel out of band with the passphrase.
  function headerOf(p) {
    return {
      astra: VERSION,
      alg: { kdf: p.alg.kdf, iter: p.alg.iter, hkdf: p.alg.hkdf, aead: p.alg.aead, fp: p.alg.fp },
      salt: p.salt, nonce: p.nonce,
    };
  }
  const aadOf = (p) => enc.encode(JSON.stringify(headerOf(p)));

  async function encrypt({ plaintext, passphrase, observation, constellations, iterations = DEFAULT_ITER }) {
    if (typeof plaintext !== 'string' || plaintext.length === 0) throw new AstraError('PARAM', 'Plaintext is empty');
    if (!Number.isInteger(iterations) || iterations < ITER_MIN || iterations > ITER_MAX) throw new AstraError('PARAM', `PBKDF2 iterations must be ${ITER_MIN}–${ITER_MAX}`);
    const fp = await FP.fingerprint(observation, constellations);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const nonce = crypto.getRandomValues(new Uint8Array(12));
    const { key, keyId, info } = await deriveKey({ passphrase, fp, salt, iterations, ids: fp.ids });
    const pkg = { astra: VERSION, alg: { ...ALG, iter: iterations }, salt: b64(salt), nonce: b64(nonce), ct: '' };
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: aadOf(pkg), tagLength: 128 }, key, enc.encode(plaintext)));
    pkg.ct = b64(ct);
    return { package: { ...headerOf(pkg), ct: pkg.ct }, trace: { fp, keyId, info, aad: JSON.stringify(headerOf(pkg)), ctBytes: ct.length } };
  }

  function validatePackage(p) {
    const bad = (m) => { throw new AstraError('FORMAT', m); };
    if (!p || typeof p !== 'object' || Array.isArray(p)) bad('Package is not a JSON object');
    const keys = ['astra', 'alg', 'salt', 'nonce', 'ct'];
    Object.keys(p).forEach((k) => { if (!keys.includes(k)) bad(`Unexpected field "${k}"${k === 'observation' || k === 'constellations' ? ': packages must not carry sky details' : ''}`); });
    if (p.astra !== VERSION) bad(p.astra === 1 ? 'This package was sealed by ASTRA format 1, which is no longer accepted: ask the sender to re-encrypt' : `Unsupported package version (expected astra: ${VERSION})`);
    const a = p.alg || bad('Missing "alg"');
    // Nested fields outside the AAD header would be unauthenticated, so reject them outright.
    const only = (obj, allowed, name) => Object.keys(obj).forEach((k) => { if (!allowed.includes(k)) bad(`Unexpected field "${name}.${k}"`); });
    only(a, ['kdf', 'iter', 'hkdf', 'aead', 'fp'], 'alg');
    if (a.kdf !== ALG.kdf || a.hkdf !== ALG.hkdf || a.aead !== ALG.aead || a.fp !== ALG.fp) bad('Unsupported algorithm suite');
    if (!Number.isInteger(a.iter) || a.iter < ITER_MIN || a.iter > ITER_MAX) bad(`PBKDF2 iterations must be ${ITER_MIN}–${ITER_MAX}`);
    if (unb64(p.salt, 'salt').length !== 16) bad('Salt must be 16 bytes');
    if (unb64(p.nonce, 'nonce').length !== 12) bad('Nonce must be 12 bytes');
    if (unb64(p.ct, 'ct').length < 17) bad('Ciphertext too short');
    return p;
  }

  /*
   * Numbers-station format: the package as five-figure groups that can be read aloud over radio
   * and copied down by hand. Binary layout: 0x01 sentinel | version | iter (u32 BE) | salt 16 |
   * nonce 12 | ciphertext. The bytes become one big decimal number, left-padded to whole groups,
   * then a final check group: sum of digit × (position mod 9 + 1), mod 100000. That catches any
   * single wrong digit and any swap of two neighbouring digits.
   */
  const checkGroup = (digits) => { let s = 0; for (let i = 0; i < digits.length; i++) s += Number(digits[i]) * (i % 9 + 1); return String(s % 100000).padStart(5, '0'); };
  // The compact binary form shared by the numbers groups and the over-the-air modem.
  function packageBytes(input) {
    const p = parsePackage(input);
    const head = new Uint8Array(6); head[0] = 1; head[1] = p.astra; new DataView(head.buffer).setUint32(2, p.alg.iter);
    return concat(head, unb64(p.salt), unb64(p.nonce), unb64(p.ct));
  }
  function packageFromBytes(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes[0] !== 1 || bytes.length < 6 + 16 + 12 + 17) throw new AstraError('FORMAT', 'These figures do not decode to an ASTRA package');
    const iter = new DataView(bytes.buffer, bytes.byteOffset).getUint32(2);
    return validatePackage({ astra: bytes[1], alg: { ...ALG, iter }, salt: b64(bytes.slice(6, 22)), nonce: b64(bytes.slice(22, 34)), ct: b64(bytes.slice(34)) });
  }
  function toNumbers(input) {
    const bytes = packageBytes(input);
    const raw = BigInt('0x' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')).toString(10);
    const body = raw.padStart(Math.ceil(raw.length / 5) * 5, '0');
    return (body + checkGroup(body)).match(/.{5}/g).map((g, i) => (i && i % 10 === 0 ? '\n' : '') + g).join(' ').replace(/ \n/g, '\n');
  }
  function fromNumbers(text) {
    const all = text.replace(/\s+/g, '');
    if (!/^\d+$/.test(all) || all.length % 5 || all.length < 40) throw new AstraError('FORMAT', 'Number groups must be complete five-figure groups');
    const body = all.slice(0, -5);
    if (checkGroup(body) !== all.slice(-5)) throw new AstraError('FORMAT', 'Check group does not match: a figure was copied down wrong');
    let hex = BigInt(body).toString(16); if (hex.length % 2) hex = '0' + hex;
    return packageFromBytes(Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16)));
  }

  // Accepts a package object, its JSON text, the armored text block, or numbers-station groups.
  function parsePackage(input) {
    if (typeof input !== 'string') return validatePackage(input);
    let text = input.trim();
    if (/^[\d\s]+$/.test(text)) return fromNumbers(text);
    if (text.startsWith(ARMOR_BEGIN)) {
      const body = text.slice(ARMOR_BEGIN.length, text.indexOf(ARMOR_END) < 0 ? undefined : text.indexOf(ARMOR_END)).replace(/\s+/g, '');
      try { text = dec.decode(unb64(body, 'armor')); } catch (e) { throw e instanceof AstraError ? e : new AstraError('FORMAT', 'Armored block is corrupt'); }
    }
    let obj;
    try { obj = JSON.parse(text); } catch { throw new AstraError('FORMAT', 'Package is neither valid JSON nor an ASTRA armored block'); }
    return validatePackage(obj);
  }

  function armor(pkg) {
    const body = b64(enc.encode(JSON.stringify(pkg))).match(/.{1,64}/g).join('\n');
    return `${ARMOR_BEGIN}\n${body}\n${ARMOR_END}`;
  }

  async function decrypt({ package: input, passphrase, observation, constellations }) {
    const pkg = parsePackage(input);
    let fp;
    try { fp = await FP.fingerprint(observation, constellations); } catch (e) { throw new AstraError('PARAM', e.message); }
    const { key, keyId, info } = await deriveKey({ passphrase, fp, salt: unb64(pkg.salt), iterations: pkg.alg.iter, ids: fp.ids });
    let pt;
    try {
      pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(pkg.nonce), additionalData: aadOf(pkg), tagLength: 128 }, key, unb64(pkg.ct));
    } catch {
      throw Object.assign(new AstraError('AUTH', 'AUTHENTICATION FAILURE — GCM tag rejected. Wrong sky, wrong secret, or tampered package. No plaintext released.'), { trace: { fp, keyId } });
    }
    return { plaintext: dec.decode(pt), package: pkg, trace: { fp, keyId, info, aad: JSON.stringify(headerOf(pkg)) } };
  }

  const api = { encrypt, decrypt, parsePackage, armor, toNumbers, fromNumbers, packageBytes, packageFromBytes, normalizePassphrase, AstraError, ALG, VERSION, DEFAULT_ITER, b64, unb64 };
  if (isNode) module.exports = api; else root.AstraCrypto = api;
})(typeof self !== 'undefined' ? self : this);
