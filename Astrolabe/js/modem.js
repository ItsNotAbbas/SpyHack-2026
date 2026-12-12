/*
 * ASTRA over-the-air modem: carries a sealed package between two machines as sound, with no network.
 *
 *   Signal    START chord (0.3 s) | 8 training symbols | header | body | END chord (0.15 s)
 *   Symbol    40 ms, two tones at once, one per nibble (one byte per symbol, ~200 bit/s raw).
 *             Even and odd symbols use interleaved tone sets 100 Hz apart, so the echo of the previous
 *             symbol never sits on a tone the receiver is choosing between.
 *   Detection each tone is scored by how much it rose since two symbols back (same tone set), which
 *             cancels the room's ringing. Measured over the middle 24 ms of the symbol (Goertzel).
 *   Sync      the START chord sits on 50 Hz offsets, where a 40 ms window nulls every data tone. Once
 *             the chord ends, the receiver searches half a second for the known training pattern and
 *             only proceeds if it matches, so a false or early trigger costs nothing.
 *   Frame     header: length (u16) + 10 Reed-Solomon parity bytes
 *             body:   package bytes + CRC-32, in codewords of up to 48 bytes + 16 parity bytes. Uncertain
 *                     symbols are tried as erasures, so a codeword repairs up to 8 wrong bytes, or up to
 *                     16 that the detector flagged. CRC-32 and then AES-GCM reject anything left.
 */
(function (root) {
  'use strict';
  const T = 0.04, SKIP = 0.012, WIN = 0.024, START_S = 0.3, END_S = 0.15, AMP = 0.3, CHORD_AMP = 0.22, ONSET = 0.7;
  const grid = (f0) => Array.from({ length: 16 }, (_, i) => f0 + 200 * i);
  const SETS = [[grid(1000), grid(1100)], [grid(4300), grid(4400)]]; // [band][symbol parity][nibble]
  const CHORD = [1050, 2350, 3650, 5050];
  const TRAIN = [0x0f, 0xf0, 0x5a, 0xa5, 0x3c, 0xc3, 0x96, 0x69];
  const HEAD_P = 10, K = 48, P = 16, MAX_LEN = 4096, DATA0 = TRAIN.length + 2 + HEAD_P;

  /* ---- CRC-32 and Reed-Solomon over GF(256), polynomial 0x11d, roots α^0..α^(p-1) ---- */
  const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  const div = (a, b) => (a ? EXP[(LOG[a] + 255 - LOG[b]) % 255] : 0);
  const apow = (e) => EXP[((e % 255) + 255) % 255];
  const evalAt = (cw, x) => { let y = 0; for (const c of cw) y = mul(y, x) ^ c; return y; }; // cw[0] is the highest power
  const gens = {};
  function generator(p) {
    if (gens[p]) return gens[p];
    let g = [1];
    for (let i = 0; i < p; i++) { const r = new Array(g.length + 1).fill(0); g.forEach((c, j) => { r[j] ^= c; r[j + 1] ^= mul(c, apow(i)); }); g = r; }
    return (gens[p] = g);
  }
  function rsEncode(msg, p) {
    const g = generator(p), out = new Uint8Array(msg.length + p); out.set(msg);
    for (let i = 0; i < msg.length; i++) { const c = out[i]; if (c) for (let j = 1; j <= p; j++) out[i + j] ^= mul(g[j], c); }
    out.set(msg);
    return out;
  }
  // Errors-and-erasures decoding: Forney syndromes, Berlekamp–Massey, Chien search, then solve for values.
  function rsDecode(cw, p, erase = []) {
    const n = cw.length, S = Array.from({ length: p }, (_, i) => evalAt(cw, apow(i)));
    if (S.every((s) => !s)) return { data: cw.slice(0, n - p), fixed: 0 };
    const e = erase.length;
    if (e > p) return null;
    let G = [1]; // erasure locator, lowest degree first
    for (const j of erase) { const Z = apow(n - 1 - j), r = G.concat([0]); for (let i = 1; i <= G.length; i++) r[i] ^= mul(G[i - 1], Z); G = r; }
    const Tn = [];
    for (let m = e; m < p; m++) { let v = 0; for (let k = 0; k <= e && k <= m; k++) v ^= mul(G[k], S[m - k]); Tn.push(v); }
    let C = [1], B = [1], L = 0, m = 1, b = 1;
    for (let r = 0; r < Tn.length; r++) {
      let d = Tn[r]; for (let i = 1; i <= L; i++) d ^= mul(C[i] || 0, Tn[r - i]);
      if (!d) { m++; continue; }
      const coef = div(d, b), prev = C.slice();
      while (C.length < B.length + m) C.push(0);
      B.forEach((v, i) => { C[i + m] ^= mul(coef, v); });
      if (2 * L <= r) { L = r + 1 - L; B = prev; b = d; m = 1; } else m++;
    }
    if (2 * L + e > p) return null;
    const Psi = new Array(C.length + G.length - 1).fill(0);
    C.forEach((c, i) => G.forEach((g, k) => { Psi[i + k] ^= mul(c, g); }));
    const pos = [], X = [];
    for (let j = 0; j < n; j++) {
      const ex = n - 1 - j, xinv = apow(-ex); let v = 0;
      for (let i = Psi.length - 1; i >= 0; i--) v = mul(v, xinv) ^ Psi[i];
      if (!v) { pos.push(j); X.push(apow(ex)); }
    }
    const nu = pos.length;
    if (nu !== L + e || nu > p) return null;
    const A = Array.from({ length: nu }, (_, i) => X.map((x) => apow(LOG[x] * i)).concat([S[i]]));
    for (let col = 0; col < nu; col++) {
      let piv = col; while (piv < nu && !A[piv][col]) piv++;
      if (piv === nu) return null;
      [A[col], A[piv]] = [A[piv], A[col]];
      const inv = div(1, A[col][col]); A[col] = A[col].map((v) => mul(v, inv));
      for (let r = 0; r < nu; r++) if (r !== col && A[r][col]) { const f = A[r][col]; A[r] = A[r].map((v, k) => v ^ mul(f, A[col][k])); }
    }
    const out = Uint8Array.from(cw); pos.forEach((j, k) => { out[j] ^= A[k][nu]; });
    for (let i = 0; i < p; i++) if (evalAt(out, apow(i))) return null;
    let fixed = 0; pos.forEach((j) => { if (out[j] !== cw[j]) fixed++; });
    return { data: out.slice(0, n - p), fixed };
  }
  // Plain decoding first; then treat the least certain symbols as erasures, a few more each try.
  function rsRepair(cw, conf, p) {
    let r = rsDecode(cw, p);
    if (r) return r;
    const order = Array.from(conf.keys()).sort((a, b) => conf[a] - conf[b]);
    for (let e = 2; e <= p - 2 && !r; e += 2) r = rsDecode(cw, p, order.slice(0, e));
    return r;
  }

  /* ---- framing and transmission ---- */
  function encodeFrame(bytes) {
    if (!bytes.length || bytes.length > MAX_LEN) throw new Error(`Dispatch must be 1–${MAX_LEN} bytes to send by sound`);
    const body = new Uint8Array(bytes.length + 4); body.set(bytes); new DataView(body.buffer).setUint32(bytes.length, crc32(bytes));
    const parts = [Uint8Array.from(TRAIN), rsEncode(Uint8Array.of(bytes.length >> 8, bytes.length & 255), HEAD_P)];
    for (let i = 0; i < body.length; i += K) parts.push(rsEncode(body.subarray(i, i + K), P));
    const out = new Uint8Array(parts.reduce((a, x) => a + x.length, 0)); let o = 0;
    for (const x of parts) { out.set(x, o); o += x.length; }
    return out;
  }
  const symbolCount = (len) => DATA0 + len + 4 + Math.ceil((len + 4) / K) * P;
  const duration = (len) => START_S + symbolCount(len) * T + END_S;

  function synth(bytes, sr) {
    const syms = encodeFrame(bytes), tEnd = START_S + syms.length * T, segs = [[CHORD, CHORD_AMP, 0, START_S]];
    syms.forEach((b, j) => segs.push([[SETS[0][j % 2][b >> 4], SETS[1][j % 2][b & 15]], AMP, START_S + j * T, START_S + (j + 1) * T]));
    segs.push([CHORD, CHORD_AMP, tEnd, tEnd + END_S]);
    const out = new Float32Array(Math.round((tEnd + END_S) * sr)), ramp = Math.round(0.003 * sr);
    for (const [fs, a, t0, t1] of segs) {
      const i0 = Math.round(t0 * sr), i1 = Math.round(t1 * sr);
      for (let i = i0; i < i1; i++) {
        const env = a * Math.min(1, (i - i0) / ramp, (i1 - 1 - i) / ramp);
        for (const f of fs) out[i] += env * Math.sin((2 * Math.PI * f * i) / sr);
      }
    }
    return out;
  }

  /* ---- reception ---- */
  const hann = (n) => Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));

  class Receiver {
    // on(event): {type:'sync'} | {type:'progress', got, total, secsLeft} | {type:'done', bytes, fixed} | {type:'error', message}
    constructor(sr, on) {
      this.sr = sr; this.on = on; this.symS = T * sr;
      this.N = Math.round(0.04 * sr); this.H = Math.round(0.01 * sr); this.hN = hann(this.N);
      this.wN = Math.round(WIN * sr); this.hW = hann(this.wN);
      const co = (f) => 2 * Math.cos((2 * Math.PI * f) / sr);
      this.cChord = CHORD.map(co); this.cGrid = SETS.flat(2).map(co); this.cSets = SETS.map((pair) => pair.map((set) => set.map(co)));
      this.buf = new Float32Array(sr * 8); this.len = 0; this.base = 0; this.reset(0);
    }
    reset(at) { this.state = 'idle'; this.scan = at; this.run = 0; this.gap = 0; this.cache = new Map(); }
    get end() { return this.base + this.len; }
    push(samples) {
      if (this.len + samples.length > this.buf.length) { const b = new Float32Array(Math.max(this.buf.length * 2, this.len + samples.length)); b.set(this.buf.subarray(0, this.len)); this.buf = b; }
      this.buf.set(samples, this.len); this.len += samples.length;
      this.step();
      const keep = this.state === 'idle' ? this.scan - this.sr : this.t0 - Math.round(0.1 * this.sr);
      if (keep - this.base > 2 * this.sr) { const k = keep - this.base; this.buf.copyWithin(0, k, this.len); this.len -= k; this.base = keep; }
    }
    power(pos, len, win, c) {
      let s1 = 0, s2 = 0; const h = this.buf, o = pos - this.base;
      for (let i = 0; i < len; i++) { const s = h[o + i] * win[i] + c * s1 - s2; s2 = s1; s1 = s; }
      return s1 * s1 + s2 * s2 - c * s1 * s2;
    }
    energy(pos, len) { let e = 0; const o = pos - this.base; for (let i = 0; i < len; i++) e += this.buf[o + i] * this.buf[o + i]; return e; }
    isStart(pos) {
      const e = this.energy(pos, this.N);
      if (e / this.N < 1e-8) return false;
      let ps = 0; for (const c of this.cChord) ps += this.power(pos, this.N, this.hN, c);
      if (ps < 0.03 * e * this.N) return false;
      for (const c of this.cGrid) if (3 * this.power(pos, this.N, this.hN, c) > ps) return false;
      return true;
    }
    at(j, off) { return this.origin + Math.round((j * T + SKIP) * this.sr) + off; }
    powers(j, off) { // tone powers of symbol j, both bands, cached
      const key = j * 100003 + off;
      let v = this.cache.get(key);
      if (!v) { const pos = this.at(j, off); v = this.cSets.map((pair) => pair[j % 2].map((c) => this.power(pos, this.wN, this.hW, c))); this.cache.set(key, v); }
      return v;
    }
    decide(j, off) {
      const cur = this.powers(j, off), prev = j >= 2 ? this.powers(j - 2, off) : null;
      let byte = 0, conf = Infinity, score = 0;
      for (let b = 0; b < 2; b++) {
        let k1 = 0, v1 = -Infinity, v2 = -Infinity;
        for (let k = 0; k < 16; k++) { const v = cur[b][k] - (prev ? ONSET * prev[b][k] : 0); if (v > v1) { v2 = v1; v1 = v; k1 = k; } else if (v > v2) v2 = v; }
        byte = (byte << 4) | k1;
        conf = Math.min(conf, (v1 - Math.max(v2, 0)) / (cur[b][k1] + 1e-12));
        score += Math.log(Math.max(v1, 1e-12) / Math.max(v2, 0.01 * v1, 1e-12)); // capped, so one clean symbol cannot outvote the rest
      }
      return { byte, conf, score };
    }
    trainScore(off) { // share of window energy in the expected training tones: cheap, for the wide search
      let s = 0;
      TRAIN.forEach((t, j) => {
        const pos = this.at(j, off), e = this.energy(pos, this.wN) + 1e-12;
        s += (this.power(pos, this.wN, this.hW, this.cSets[0][j % 2][t >> 4]) + this.power(pos, this.wN, this.hW, this.cSets[1][j % 2][t & 15])) / (e * this.wN);
      });
      return s;
    }
    step() {
      const sr = this.sr, symS = this.symS, margin = Math.round(0.03 * sr);
      if (this.state === 'idle') {
        for (; this.scan + this.N <= this.end; this.scan += this.H) {
          if (this.isStart(this.scan)) { this.run = this.gap <= 3 ? this.run + 1 : 1; this.gap = 0; this.lastS = this.scan; continue; }
          if (++this.gap === 4 && this.run >= 6) { this.t0 = this.lastS + Math.round(0.5 * this.N); this.state = 'sync'; break; }
        }
      }
      if (this.state === 'sync' && this.end >= this.t0 + Math.round(0.4 * sr) + TRAIN.length * symS + this.wN + margin) {
        this.origin = this.t0;
        const coarse = Math.max(1, Math.round(0.002 * sr)), fine = Math.max(1, Math.round(0.00025 * sr));
        let best = 0, bs = -1;
        for (let off = -Math.round(0.08 * sr); off <= Math.round(0.4 * sr); off += coarse) { const s = this.trainScore(off); if (s > bs) { bs = s; best = off; } }
        for (let off = best - coarse; off <= best + coarse; off += fine) { const s = this.trainScore(off); if (s > bs) { bs = s; best = off; } }
        const hits = TRAIN.filter((t, j) => this.decide(j, best).byte === t).length;
        if (hits < 6) { this.reset(this.t0 + Math.round(0.05 * sr)); return this.step(); } // not our signal: keep listening
        this.off = best; this.state = 'head'; this.on({ type: 'sync' });
      }
      if (this.state === 'head' && this.end >= this.at(DATA0, this.off) + this.wN + margin) {
        const idx = Array.from({ length: 2 + HEAD_P }, (_, i) => TRAIN.length + i), d = idx.map((j) => this.decide(j, this.off));
        const head = rsRepair(Uint8Array.from(d, (x) => x.byte), Float32Array.from(d, (x) => x.conf), HEAD_P);
        const len = head ? (head.data[0] << 8) | head.data[1] : 0;
        if (!len || len > MAX_LEN) { const at = this.at(DATA0, this.off); this.on({ type: 'error', message: 'Could not read the header: ask for a repeat' }); this.reset(at); return this.step(); }
        this.len0 = len; this.total = symbolCount(len); this.state = 'body'; this.lastTick = 0;
        this.syms = new Uint8Array(this.total); this.conf = new Float32Array(this.total); this.next = DATA0;
      }
      if (this.state === 'body') {
        // Re-find the symbol clock every 12 symbols, ±10 ms: sound cards drift and browsers drop samples under load.
        const B = 12, R = Math.round(0.01 * sr), step = Math.max(1, Math.round(0.001 * sr));
        while (this.next < this.total) {
          const j = this.next, n = Math.min(B, this.total - j);
          if (this.end < this.at(j + n, this.off) + R + this.wN + margin) break;
          let best = this.off, bs = -Infinity;
          for (let o = this.off - R; o <= this.off + R; o += step) {
            let s = 0; for (let k = j; k < j + n; k++) s += this.decide(k, o).score;
            if (s > bs + 1e-9 || (Math.abs(s - bs) <= 1e-9 && Math.abs(o - this.off) < Math.abs(best - this.off))) { bs = s; best = o; }
          }
          this.off = best;
          for (let k = j; k < j + n; k++) { const d = this.decide(k, best); this.syms[k] = d.byte; this.conf[k] = d.conf; }
          this.next = j + n;
          if (this.cache.size > 20000) this.cache = new Map();
        }
        const got = Math.max(0, Math.min(this.total, Math.floor((this.end - this.at(0, this.off)) / symS)));
        if (got - this.lastTick >= 25 || got === this.total) { this.lastTick = got; this.on({ type: 'progress', got, total: this.total, secsLeft: (this.total - got) * T }); }
        if (this.next >= this.total) this.finish();
      }
    }
    finish() {
      const syms = this.syms, conf = this.conf, at = this.at(this.total, this.off);
      const body = new Uint8Array(this.len0 + 4); let o = 0, i = DATA0, fixed = 0;
      while (o < body.length) {
        const k = Math.min(K, body.length - o), cw = rsRepair(syms.subarray(i, i + k + P), conf.subarray(i, i + k + P), P);
        if (!cw) { this.reset(at); return this.on({ type: 'error', message: 'Too much noise to repair: ask for a repeat' }); }
        body.set(cw.data, o); fixed += cw.fixed; o += k; i += k + P;
      }
      const bytes = body.slice(0, this.len0);
      this.reset(at);
      if (new DataView(body.buffer).getUint32(this.len0) !== crc32(bytes)) return this.on({ type: 'error', message: 'Reception garbled (CRC mismatch): ask for a repeat' });
      this.on({ type: 'done', bytes, fixed });
    }
  }

  const api = { T, START_S, TRAIN, synth, duration, symbolCount, crc32, rsEncode, rsDecode, Receiver };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.AstraModem = api;
})(typeof self !== 'undefined' ? self : this);
