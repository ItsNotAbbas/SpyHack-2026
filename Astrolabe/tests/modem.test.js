// Over-the-air modem: a package survives being turned into sound and heard back through a bad channel.
const test = require('node:test');
const assert = require('node:assert');
const M = require('../js/modem.js');
const C = require('../js/crypto.js');

let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const bytesOf = (n) => Uint8Array.from({ length: n }, () => Math.floor(rnd() * 256));

// Speaker to microphone: quiet, delayed, echoing, noisy, at another sample rate and a slightly different clock.
function channel(x, fromRate, toRate, { gain = 0.08, snrDb = 10, echo = 0.5, drift = 1.0001 } = {}) {
  const n = Math.floor((x.length * toRate * drift) / fromRate), y = new Float32Array(n + Math.round(0.6 * toRate));
  const lead = Math.round(0.37 * toRate), d1 = Math.round(0.017 * toRate), d2 = Math.round(0.043 * toRate);
  for (let i = 0; i < n; i++) { const t = (i * fromRate) / (toRate * drift), k = Math.floor(t), f = t - k; y[lead + i] = gain * ((x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f); }
  for (let i = y.length - 1; i >= d2; i--) y[i] += echo * y[i - d1] + 0.5 * echo * y[i - d2];
  const sig = gain * 0.3, amp = (sig / 10 ** (snrDb / 20)) * Math.sqrt(3);
  for (let i = 0; i < y.length; i++) y[i] += amp * (rnd() * 2 - 1);
  return y;
}
// A real room: small laptop speaker (little below 1 kHz), half a second of reverb, voices in the background.
function room(x, sr, { hp = 1000, rt60 = 0.5, snrDb = 10 } = {}) {
  const filt = (v, fc, high) => { const a = Math.exp((-2 * Math.PI * fc) / sr); let p = 0, q = 0; return v.map((s) => (high ? (p = a * (p + s - q), q = s, p) : (p = (1 - a) * s + a * p))); };
  const gauss = () => { let g = 0; for (let i = 0; i < 6; i++) g += rnd(); return (g - 3) * 1.41; };
  const s = filt(filt(x, hp, true), hp, true), n = Math.round(rt60 * sr), lead = Math.round(0.45 * sr), k = 6.9 / n;
  const y = new Float32Array(lead + s.length + n);
  for (let i = 0; i < s.length; i++) y[lead + i] += s[i];
  for (let d = Math.round(0.004 * sr); d < n; d += 5) { const g = gauss() * Math.exp(-k * d) * Math.sqrt(5 * 2 * k); for (let i = 0; i < s.length; i++) y[lead + i + d] += g * s[i]; }
  let ps = 0; for (const v of y) ps += v * v; ps /= s.length;
  const b = filt(filt(Float32Array.from(y, gauss), 300, true), 3400, false); let pb = 0; for (const v of b) pb += v * v; pb /= b.length;
  const g = Math.sqrt(ps / pb) * 10 ** (-snrDb / 20); for (let i = 0; i < y.length; i++) y[i] = 0.05 * (y[i] + g * b[i]);
  return y;
}
function hear(samples, rate) {
  const events = []; const rx = new M.Receiver(rate, (e) => events.push(e));
  for (let i = 0; i < samples.length; i += 2048) rx.push(samples.subarray(i, i + 2048));
  return events;
}
const doneOf = (ev) => ev.find((e) => e.type === 'done');

test('Reed-Solomon repairs up to p/2 wrong bytes, up to p flagged ones, and refuses more', () => {
  for (let trial = 0; trial < 50; trial++) {
    const msg = bytesOf(1 + Math.floor(rnd() * 48)), cw = M.rsEncode(msg, 16);
    const bad = Uint8Array.from(cw), idx = [...cw.keys()].sort(() => rnd() - 0.5);
    const nErase = 2 * (trial % 5), nErr = Math.floor((16 - nErase) / 2), erase = idx.slice(0, nErase);
    idx.slice(0, nErase + nErr).forEach((j) => { bad[j] ^= 1 + Math.floor(rnd() * 255); });
    const out = M.rsDecode(bad, 16, erase);
    assert.ok(out, `trial ${trial}`); assert.deepStrictEqual([...out.data], [...msg]);
  }
  const msg = bytesOf(40), cw = M.rsEncode(msg, 16);
  for (let j = 0; j < 9; j++) cw[j * 5] ^= 0x5a; // 9 unflagged errors: beyond what 16 parity bytes can fix
  const out = M.rsDecode(cw, 16);
  assert.ok(out === null || [...out.data].join() !== [...msg].join());
});

test('bytes survive speaker → echoing noisy room → microphone at another rate and clock', () => {
  const data = bytesOf(150);
  for (const [tx, rx] of [[48000, 48000], [48000, 44100], [44100, 48000]]) {
    const ev = hear(channel(M.synth(data, tx), tx, rx), rx), done = doneOf(ev);
    assert.ok(done, `${tx}→${rx}: ${JSON.stringify(ev.filter((e) => e.type === 'error'))}`);
    assert.deepStrictEqual([...done.bytes], [...data]);
    assert.ok(ev.some((e) => e.type === 'sync') && ev.some((e) => e.type === 'progress'));
  }
});

test('heavy noise: decodes at 0 dB signal-to-noise and repairs the bytes it got wrong', () => {
  const data = bytesOf(120);
  const done = doneOf(hear(channel(M.synth(data, 48000), 48000, 48000, { snrDb: 0, echo: 0.6 }), 48000));
  assert.ok(done); assert.deepStrictEqual([...done.bytes], [...data]);
});

test('a real room: tiny speaker, reverb and background voices', () => {
  const data = bytesOf(120);
  const ev = hear(room(M.synth(data, 48000), 48000), 48000), done = doneOf(ev);
  assert.ok(done, JSON.stringify(ev.filter((e) => e.type === 'error')));
  assert.deepStrictEqual([...done.bytes], [...data]);
});

test('a false start (a chord, then no data) costs nothing: the real dispatch after it still decodes', () => {
  const data = bytesOf(60), sr = 48000, x = M.synth(data, sr), chord = x.subarray(0, Math.round(M.START_S * sr));
  const both = new Float32Array(chord.length + sr + x.length); both.set(chord); both.set(x, chord.length + sr);
  const ev = hear(channel(both, sr, sr), sr), done = doneOf(ev);
  assert.ok(done); assert.deepStrictEqual([...done.bytes], [...data]);
  assert.ok(!ev.some((e) => e.type === 'error'), 'no "ask for a repeat" for the stray chord');
});

test('clock slips: the browser drops 10 ms of audio every few seconds and the clocks differ by 0.25 %', () => {
  const data = bytesOf(390), sr = 48000, y = channel(M.synth(data, sr), sr, sr, { drift: 0.9975 });
  const step = Math.round(2.5 * sr), cut = Math.round(0.01 * sr), parts = [];
  for (let i = 0; i < y.length; i += step) parts.push(y.subarray(i, Math.min(y.length, i + step - cut)));
  const z = new Float32Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { z.set(p, o); o += p.length; }
  const done = doneOf(hear(z, sr));
  assert.ok(done); assert.deepStrictEqual([...done.bytes], [...data]);
});

test('a short dropout is repaired; a long one is reported, never delivered', () => {
  const data = bytesOf(100), sr = 48000;
  const cut = (ms) => { const x = M.synth(data, sr), s = Math.round((M.START_S + 40 * M.T) * sr); x.fill(0, s, s + Math.round((ms / 1000) * sr)); return hear(channel(x, sr, sr), sr); };
  const short = doneOf(cut(150));
  assert.ok(short && short.fixed > 0); assert.deepStrictEqual([...short.bytes], [...data]);
  const long = cut(1200);
  assert.ok(!doneOf(long)); assert.ok(long.some((e) => e.type === 'error'));
});

test('a sealed package goes over the air quickly and still decrypts', async () => {
  const obs = { utc: '1983-11-08T23:00:00Z', lat: 52.4977, lon: 13.2414, refraction: true };
  const { package: pkg } = await C.encrypt({ plaintext: 'Meet at the bridge.', passphrase: 'kestrel', observation: obs, constellations: ['ORI'], iterations: 100000 });
  const bytes = C.packageBytes(pkg);
  assert.ok(M.duration(bytes.length) < 6, `${M.duration(bytes.length)} s`);
  assert.ok(M.duration(400) < 25, `long dispatch ${M.duration(400)} s`);
  const done = doneOf(hear(channel(M.synth(bytes, 48000), 48000, 44100), 44100));
  const out = await C.decrypt({ package: C.packageFromBytes(done.bytes), passphrase: 'kestrel', observation: obs, constellations: ['ORI'] });
  assert.strictEqual(out.plaintext, 'Meet at the bridge.');
});
