/* ASTRA user interface. All computation is local: astro.js, fingerprint.js, crypto.js. */
(() => {
  'use strict';
  const { CONSTELLATIONS, BY_ID } = AstraCatalog;
  const A = AstraAstro, FP = AstraFingerprint, C = AstraCrypto, MISSIONS = AstraMissions;
  const DEMO = MISSIONS.find((m) => m.demo);
  const D2R = Math.PI / 180;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const groupHex = (h) => h.match(/.{1,8}/g).join(' ');
  const hamming = (h1, h2) => { let d = 0; for (let i = 0; i < h1.length; i++) { let x = parseInt(h1[i], 16) ^ parseInt(h2[i], 16); while (x) { d += x & 1; x >>= 1; } } return d; };
  const COLORS = ['#e8a33d', '#8fb8de', '#6fbf8e', '#d98a9e', '#b39ddb', '#d9c27a', '#7fc8c8', '#e07b53', '#a3b86c', '#c99be0', '#9aa7b8'];
  const colorOf = (id) => COLORS[CONSTELLATIONS.findIndex((c) => c.id === id) % COLORS.length];

  function fmtHMS(deg) { const h = A.norm360(deg) / 15; const H = Math.floor(h), m = Math.floor((h - H) * 60), s = ((h - H) * 60 - m) * 60; return `${pad(H)}h ${pad(m)}m ${s.toFixed(1).padStart(4, '0')}s`; }
  function fmtDMS(deg) { const a = Math.abs(deg), d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60); return `${deg < 0 ? '−' : '+'}${pad(d)}° ${pad(m)}′ ${pad(Math.min(s, 59))}″`; }
  const deg = (x, n = 3) => `${x.toFixed(n)}°`;

  const SITES = [
    ['Teufelsberg, West Berlin', 52.4977, 13.2414], ['Glienicke Bridge, Potsdam', 52.4134, 13.0901],
    ['Royal Observatory, Greenwich', 51.4769, -0.0005], ['Alfama, Lisbon', 38.7139, -9.1334],
    ['Malecón, Havana', 23.1365, -82.3594], ['Honeysuckle Creek, ACT', -35.5833, 148.9772],
    ['Höfði House, Reykjavík', 64.1466, -21.9426], ['Ringstraße, Vienna', 48.2082, 16.3738],
    ['Galata Tower, Istanbul', 41.0256, 28.9744], ['Lubyanka Square, Moscow', 55.7601, 37.6266],
    ['Lafayette Square, Washington', 38.8995, -77.0366], ['Giza Plateau, Cairo', 29.9792, 31.1342],
    ['Shinjuku, Tokyo', 35.6938, 139.7034], ['Signal Hill, Cape Town', -33.9180, 18.4040],
  ];
  const ZONES = []; for (let m = -720; m <= 840; m += 30) ZONES.push(m);
  const zoneLabel = (m) => m === 0 ? 'UTC±00:00 (canonical)' : `UTC${m < 0 ? '−' : '+'}${pad(Math.floor(Math.abs(m) / 60))}:${pad(Math.abs(m) % 60)}`;

  /* ---------- observation state ---------- */
  function stateFrom(obs, ids) {
    return { date: obs.utc.slice(0, 10), time: obs.utc.slice(11, 19), tz: 0, lat: obs.lat, lon: obs.lon, refraction: !!obs.refraction, ids: new Set(ids) };
  }
  const isoZ = (d) => d.toISOString().slice(0, 19) + 'Z';
  function entryDate(s) { // the entered wall-clock time as a Date in UTC
    const [Y, M, D] = String(s.date).split('-').map(Number); const [h, mi, se = 0] = String(s.time).split(':').map(Number);
    if (!Y || !M || !D || !Number.isFinite(h) || !Number.isFinite(mi)) throw new Error('Enter a valid date and time');
    const d = new Date(0); d.setUTCFullYear(Y, M - 1, D); d.setUTCHours(h, mi, se || 0);
    return d;
  }
  function toObs(s) {
    const d = entryDate(s); d.setTime(d.getTime() - s.tz * 60000);
    return { utc: isoZ(d), lat: s.lat, lon: s.lon, refraction: s.refraction };
  }
  const mission = stateFrom(DEMO.observation, DEMO.constellations); // shared: Observatory + Encryption
  const recipient = stateFrom(DEMO.observation, DEMO.constellations); // Decryption (independent)

  /* ---------- reusable parameter form ---------- */
  function paramForm(root, state, onChange) {
    const id = root.id;
    root.innerHTML = `
      <label class="f">Constellations (one or more)</label>
      <div class="chips">${CONSTELLATIONS.map((c) => `<button type="button" class="chip" data-id="${c.id}" aria-pressed="false" title="${esc(c.note)}"><b>${c.id}</b>${esc(c.name)}</button>`).join('')}</div>
      <div class="fgrid" style="margin-top:14px">
        <div><label class="f" for="${id}-date">Date</label><input type="date" id="${id}-date" min="0001-01-01" max="9999-12-31"></div>
        <div><label class="f" for="${id}-time">Time</label><input type="time" id="${id}-time" step="1"></div>
        <div class="full"><label class="f" for="${id}-tz">Entry time zone</label><select id="${id}-tz">${ZONES.map((m) => `<option value="${m}">${zoneLabel(m)}</option>`).join('')}</select></div>
        <div class="full"><label class="f" for="${id}-site">Site preset</label><select id="${id}-site"><option value="">Custom coordinates</option>${SITES.map(([n], i) => `<option value="${i}">${esc(n)}</option>`).join('')}</select></div>
        <div><label class="f" for="${id}-lat">Latitude ° (N +)</label><input type="number" id="${id}-lat" step="0.0001" min="-90" max="90"></div>
        <div><label class="f" for="${id}-lon">Longitude ° (E +)</label><input type="number" id="${id}-lon" step="0.0001" min="-180" max="180"></div>
      </div>
      <label class="check"><input type="checkbox" id="${id}-refr"> Atmospheric refraction <span class="muted">(Saemundsson, 10 °C · 1010 hPa)</span></label>
      <div class="canon" id="${id}-canon"></div>`;
    const el = (k) => $(`#${id}-${k}`);
    const changed = () => onChange();
    $$('.chip', root).forEach((b) => b.addEventListener('click', () => {
      state.ids.has(b.dataset.id) ? state.ids.delete(b.dataset.id) : state.ids.add(b.dataset.id); changed();
    }));
    el('date').addEventListener('input', (e) => { state.date = e.target.value; changed(); });
    el('time').addEventListener('input', (e) => { state.time = e.target.value.length === 5 ? e.target.value + ':00' : e.target.value; changed(); });
    el('tz').addEventListener('change', (e) => { state.tz = Number(e.target.value); changed(); });
    el('lat').addEventListener('input', (e) => { state.lat = parseFloat(e.target.value); el('site').value = ''; changed(); });
    el('lon').addEventListener('input', (e) => { state.lon = parseFloat(e.target.value); el('site').value = ''; changed(); });
    el('refr').addEventListener('change', (e) => { state.refraction = e.target.checked; changed(); });
    el('site').addEventListener('change', (e) => { const s = SITES[e.target.value]; if (s) { state.lat = s[1]; state.lon = s[2]; changed(); } });
    function sync() {
      const set = (k, v) => { const x = el(k); if (x !== document.activeElement) x.value = v; };
      $$('.chip', root).forEach((b) => b.setAttribute('aria-pressed', state.ids.has(b.dataset.id)));
      set('date', state.date); set('time', state.time); set('tz', state.tz);
      set('lat', Number.isFinite(state.lat) ? state.lat : ''); set('lon', Number.isFinite(state.lon) ? state.lon : '');
      el('refr').checked = state.refraction;
      const si = SITES.findIndex((s) => s[1] === state.lat && s[2] === state.lon); if (el('site') !== document.activeElement) el('site').value = si < 0 ? '' : si;
      const canon = el('canon');
      try {
        const o = A.normalizeObservation(toObs(state));
        const lst = A.norm360(A.gmstDeg(o.jd) + o.lon);
        canon.innerHTML = `CANONICAL UTC <b>${o.utc}</b><br>JD <b>${o.jd.toFixed(5)}</b> · LST <b>${fmtHMS(lst)}</b><br>SITE <b>${o.lat.toFixed(4)}°, ${o.lon.toFixed(4)}°</b> · IDS <b>${[...state.ids].sort().join(' · ') || '—'}</b>`;
      } catch (e) { canon.innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
    }
    sync();
    return { sync };
  }

  /* ---------- navigation ---------- */
  const TITLES = { dashboard: 'Intelligence Dashboard', observatory: 'Astronomical Observatory', encrypt: 'Encryption Terminal', decrypt: 'Decryption Terminal', analysis: 'Cryptographic Analysis', missions: 'Historical Missions' };
  let currentView = 'dashboard';
  function go(view) {
    currentView = view;
    $$('.nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    const i = Object.keys(TITLES).indexOf(view) + 1;
    $('#crumb').textContent = `${pad(i)} / ${TITLES[view].toUpperCase()}`;
    $('#view-title').textContent = TITLES[view];
    if (view === 'observatory') { drawObservatory(); renderStrip(); }
    if (view === 'analysis') renderAnalysis();
    if (view === 'missions') renderMissions();
    window.scrollTo({ top: 0 });
  }
  $$('.nav button').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
  document.addEventListener('click', (e) => { const g = e.target.closest('[data-goto]'); if (g) go(g.dataset.goto); });
  document.addEventListener('click', (e) => {
    const r = e.target.closest('[data-reveal]'); if (!r) return;
    const inp = $(`#${r.dataset.reveal}`); inp.type = inp.type === 'password' ? 'text' : 'password'; r.textContent = inp.type === 'password' ? 'show' : 'hide';
  });

  /* ---------- activity log ---------- */
  const activity = [];
  function log(kind, text) {
    activity.unshift({ t: new Date(), kind, text });
    $('#act-count').textContent = `${activity.length} OPS`;
    $('#activity').innerHTML = activity.slice(0, 40).map((a) => `<li><time>${a.t.toISOString().slice(11, 19)}</time><span class="ev-${a.kind}">${esc(a.text)}</span></li>`).join('');
  }
  $('#activity').innerHTML = '<li class="empty">No operations yet. Run the demonstration.</li>';

  /* ---------- sky plot ---------- */
  function drawSky(cv, sky, o = {}) {
    const dpr = window.devicePixelRatio || 1, W = cv.clientWidth;
    if (!W) return [];
    cv.width = W * dpr; cv.height = W * dpr;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = W / 2, R = W / 2 - (o.compact ? 3 : 30);
    const P = (alt, az, r0) => { const r = r0 ?? R * (90 - alt) / 90; return [c - r * Math.sin(az * D2R), c - r * Math.cos(az * D2R)]; };
    const sel = o.selected || new Set();
    const grad = g.createRadialGradient(c, c, 0, c, c, R);
    grad.addColorStop(0, '#111c30'); grad.addColorStop(.75, '#0a1120'); grad.addColorStop(1, '#070a11');
    g.fillStyle = grad; g.beginPath(); g.arc(c, c, R, 0, 2 * Math.PI); g.fill();
    g.strokeStyle = 'rgba(70,92,130,.33)'; g.lineWidth = 1; g.setLineDash([2, 4]);
    for (const alt of [30, 60]) { g.beginPath(); g.arc(c, c, R * (90 - alt) / 90, 0, 2 * Math.PI); g.stroke(); }
    for (let az = 0; az < 360; az += 30) { const [x, y] = P(0, az); g.beginPath(); g.moveTo(c, c); g.lineTo(x, y); g.stroke(); }
    g.setLineDash([]);
    g.strokeStyle = 'rgba(232,163,61,.6)'; g.lineWidth = 1.2; g.beginPath(); g.arc(c, c, R, 0, 2 * Math.PI); g.stroke();
    if (!o.compact) {
      for (let az = 0; az < 360; az += 5) {
        const [x1, y1] = P(0, az, R), [x2, y2] = P(0, az, R + (az % 30 ? 4 : 8));
        g.strokeStyle = az % 30 ? 'rgba(232,163,61,.3)' : 'rgba(232,163,61,.7)'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
      g.font = '600 12px ' + getComputedStyle(document.body).getPropertyValue('--mono'); g.textAlign = 'center'; g.textBaseline = 'middle';
      [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, az]) => { const [x, y] = P(0, az, R + 19); g.fillStyle = '#e8a33d'; g.fillText(t, x, y); });
      g.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--mono'); g.fillStyle = 'rgba(138,150,170,.6)';
      [30, 60].forEach((alt) => { const [x, y] = P(alt, 15); g.fillText(`${alt}°`, x, y); });
      g.strokeStyle = 'rgba(232,163,61,.5)'; g.beginPath(); g.moveTo(c - 5, c); g.lineTo(c + 5, c); g.moveTo(c, c - 5); g.lineTo(c, c + 5); g.stroke();
    }
    // constellation figures
    for (const con of sky.constellations) {
      const on = sel.has(con.id); if (o.onlySelected && !on) continue;
      const by = Object.fromEntries(con.stars.map((s) => [s.key, s]));
      g.strokeStyle = on ? (o.color ? colorOf(con.id) : 'rgba(232,163,61,.75)') : 'rgba(80,105,145,.32)';
      g.globalAlpha = on && o.color ? .8 : 1; g.lineWidth = on ? 1.3 : 1;
      for (const [a, b] of BY_ID[con.id].lines) {
        const s1 = by[a], s2 = by[b]; if (s1.alt < 0 || s2.alt < 0) continue;
        const [x1, y1] = P(s1.alt, s1.az), [x2, y2] = P(s2.alt, s2.az); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
      }
      g.globalAlpha = 1;
    }
    // comparison ghost
    if (o.ghost) {
      const cur = new Map(); sky.constellations.forEach((con) => con.stars.forEach((s) => cur.set(s.hip, s)));
      g.strokeStyle = 'rgba(217,69,59,.8)'; g.lineWidth = 1;
      o.ghost.constellations.filter((con) => sel.has(con.id)).forEach((con) => con.stars.forEach((s) => {
        if (s.alt < 0) return; const [x, y] = P(s.alt, s.az);
        g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.stroke();
        const n = cur.get(s.hip); if (n && n.alt >= 0) { const [x2, y2] = P(n.alt, n.az); g.setLineDash([2, 2]); g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]); }
      }));
    }
    // stars
    const pts = [];
    for (const con of sky.constellations) {
      const on = sel.has(con.id); if (o.onlySelected && !on) continue;
      for (const s of con.stars) {
        if (s.alt < 0) continue;
        const [x, y] = P(s.alt, s.az);
        const r = Math.max(.9, 3.7 - .62 * s.mag) * (o.compact ? .55 : 1) * (on ? 1.1 : .85);
        if (on) {
          const gl = g.createRadialGradient(x, y, 0, x, y, r * 4); gl.addColorStop(0, 'rgba(242,200,121,.45)'); gl.addColorStop(1, 'rgba(242,200,121,0)');
          g.fillStyle = gl; g.beginPath(); g.arc(x, y, r * 4, 0, 2 * Math.PI); g.fill();
        }
        g.fillStyle = on ? '#fbe6bd' : 'rgba(159,183,217,.7)'; g.beginPath(); g.arc(x, y, r, 0, 2 * Math.PI); g.fill();
        pts.push({ x, y, s, con });
      }
    }
    if (!o.compact) {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (const con of sky.constellations) {
        const vis = pts.filter((p) => p.con === con); if (!vis.length) continue;
        const on = sel.has(con.id);
        const x = vis.reduce((a, p) => a + p.x, 0) / vis.length, y = vis.reduce((a, p) => a + p.y, 0) / vis.length;
        g.font = `${on ? 600 : 400} ${on ? 11.5 : 10}px ` + getComputedStyle(document.body).getPropertyValue('--mono');
        g.fillStyle = on ? '#e8a33d' : 'rgba(110,128,158,.65)'; g.fillText(con.name.toUpperCase(), x, y - 16);
        if (on) {
          g.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--sans'); g.fillStyle = 'rgba(201,210,224,.75)'; g.textAlign = 'left';
          vis.filter((p) => p.s.mag < 2.4).forEach((p) => g.fillText(p.s.name, p.x + 6, p.y + 6));
          g.textAlign = 'center';
        }
      }
      if (o.hover) { g.strokeStyle = '#f2c879'; g.lineWidth = 1; g.beginPath(); g.arc(o.hover.x, o.hover.y, 9, 0, 2 * Math.PI); g.stroke(); }
    }
    return pts;
  }

  /* ---------- observatory ---------- */
  const sky = { pts: [], current: null, snap: null, hover: null, pinned: null, fp: null };
  function currentSky(state) { return A.observe(A.normalizeObservation(toObs(state)), CONSTELLATIONS); }
  function drawObservatory() {
    try { sky.current = currentSky(mission); } catch { sky.current = null; }
    const cv = $('#sky');
    if (!sky.current) { cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); $('#sky-tag').textContent = 'INVALID PARAMETERS'; return; }
    sky.pts = drawSky(cv, sky.current, { selected: mission.ids, ghost: sky.snap && sky.snap.sky, hover: sky.hover });
    const up = sky.current.constellations.filter((c) => mission.ids.has(c.id)).flatMap((c) => c.stars).filter((s) => s.alt > 0).length;
    const tot = [...mission.ids].reduce((n, id) => n + BY_ID[id].stars.length, 0);
    $('#sky-tag').textContent = `LST ${fmtHMS(sky.current.lst).slice(0, 7)} · ${up}/${tot} SELECTED STARS UP`;
    try { const d = entryDate(mission); $('#scrub').value = d.getUTCHours() * 60 + d.getUTCMinutes(); $('#scrub-label').textContent = `${mission.time.slice(0, 5)} ${mission.tz ? zoneLabel(mission.tz) : 'UTC'}`; } catch { /* invalid date */ }
    updateSnapDiff();
  }
  function starInfoHTML(p) {
    const s = p.s;
    return `<div class="name">${esc(s.name)}</div><div class="bay">${esc(s.bayer)} · ${esc(p.con.name)} · HIP ${s.hip}</div>
      <div class="kvlist">
        <div><span>V magnitude</span><b>${s.mag.toFixed(2)}</b></div>
        <div><span>RA J2000</span><b>${esc(s.raStr.replace(/ /g, ':'))}</b></div>
        <div><span>Dec J2000</span><b>${esc(s.decStr.replace(/ /g, ':'))}</b></div>
        <div><span>RA of date</span><b>${fmtHMS(s.raDate)}</b></div>
        <div><span>Dec of date</span><b>${fmtDMS(s.decDate)}</b></div>
        <div><span>Hour angle</span><b>${fmtHMS(s.ha)}</b></div>
        <div><span>Altitude</span><b>${deg(s.alt)}</b></div>
        <div><span>Azimuth</span><b>${deg(s.az)}</b></div>
        <div><span>Fingerprint bin</span><b>ALT ${Math.floor(s.alt / FP.STEP.POS)} · AZ ${Math.floor(s.az / FP.STEP.POS)}</b></div>
      </div>`;
  }
  const tip = $('#tooltip');
  $('#sky').addEventListener('mousemove', (e) => {
    const r = e.target.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = 12;
    for (const p of sky.pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (best !== sky.hover) { sky.hover = best; drawObservatory(); }
    if (best) {
      tip.hidden = false; tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 12}px`;
      tip.innerHTML = `<b>${esc(best.s.name)}</b> ${esc(best.s.bayer)}<br>alt ${deg(best.s.alt, 2)} · az ${deg(best.s.az, 2)}`;
      if (!sky.pinned) $('#star-info').innerHTML = starInfoHTML(best);
    } else tip.hidden = true;
  });
  $('#sky').addEventListener('mouseleave', () => { tip.hidden = true; sky.hover = null; drawObservatory(); });
  $('#sky').addEventListener('click', () => { sky.pinned = sky.hover; if (sky.hover) $('#star-info').innerHTML = starInfoHTML(sky.hover); });

  function shiftEntry(state, minutes) {
    const d = entryDate(state); d.setTime(d.getTime() + minutes * 60000);
    state.date = `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    state.time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
  }
  $('#scrub').addEventListener('input', (e) => {
    const m = Number(e.target.value); mission.time = `${pad(Math.floor(m / 60))}:${pad(m % 60)}:00`; missionChanged();
  });
  let playTimer = null;
  $('#btn-play').addEventListener('click', () => {
    if (playTimer) { clearInterval(playTimer); playTimer = null; $('#btn-play').textContent = '▶'; return; }
    $('#btn-play').textContent = '❚❚';
    playTimer = setInterval(() => { try { shiftEntry(mission, 3); missionChanged(); } catch { clearInterval(playTimer); } }, 60);
  });
  $('#btn-snap').addEventListener('click', async () => {
    if (!sky.current) return;
    sky.snap = { sky: sky.current, fp: sky.fp, label: toObs(mission).utc };
    $('#btn-snap-clear').hidden = false; drawObservatory();
  });
  $('#btn-snap-clear').addEventListener('click', () => { sky.snap = null; $('#btn-snap-clear').hidden = true; drawObservatory(); });
  function updateSnapDiff() {
    const el = $('#snap-diff');
    if (!sky.snap) { el.textContent = 'Take a snapshot, then change time or place: ghost markers show the old sky.'; return; }
    if (!sky.current) return;
    const old = new Map(); sky.snap.sky.constellations.forEach((c) => c.stars.forEach((s) => old.set(s.hip, s)));
    let maxMove = 0, binsChanged = 0, n = 0;
    sky.current.constellations.filter((c) => mission.ids.has(c.id)).forEach((c) => c.stars.forEach((s) => {
      const o = old.get(s.hip); n++;
      maxMove = Math.max(maxMove, A.separation(o.az, o.alt, s.az, s.alt));
      if (Math.floor(o.alt / FP.STEP.POS) !== Math.floor(s.alt / FP.STEP.POS) || Math.floor(o.az / FP.STEP.POS) !== Math.floor(s.az / FP.STEP.POS)) binsChanged++;
    }));
    const bits = sky.snap.fp && sky.fp ? hamming(sky.snap.fp.hex, sky.fp.hex) : '—';
    el.innerHTML = `Snapshot ${esc(sky.snap.label)} → max star shift <b class="amber">${deg(maxMove, 2)}</b> · ${binsChanged}/${n} star bins changed · fingerprint differs in <b class="amber">${bits}/256</b> bits`;
  }
  window.addEventListener('resize', () => { if (currentView === 'observatory') { drawObservatory(); renderStrip(); } });

  function renderFp(el, partsEl, fp) {
    if (!fp) { el.textContent = '—'; partsEl.innerHTML = ''; return; }
    el.textContent = groupHex(fp.hex);
    partsEl.innerHTML = fp.parts.map((p) => `<div class="fp-part"><b style="color:${colorOf(p.id)}">${p.id}</b><code>D=${p.hex}</code></div>`).join('');
  }

  // Temporal reconstruction strip
  let stripTimer = null;
  function renderStrip() { clearTimeout(stripTimer); stripTimer = setTimeout(renderStripNow, 120); }
  async function renderStripNow() {
    if (currentView !== 'observatory') return;
    const host = $('#strip');
    let base; try { base = A.normalizeObservation(toObs(mission)); } catch { host.innerHTML = '<p class="muted">Fix the observation parameters to reconstruct.</p>'; return; }
    if (!mission.ids.size) { host.innerHTML = '<p class="muted">Select at least one constellation.</p>'; return; }
    const d0 = new Date(Date.parse(base.utc));
    const Y = d0.getUTCFullYear(), yShift = Y > 1000 ? -1000 : 1000;
    const addY = (n) => { const d = new Date(d0); d.setUTCFullYear(Y + n); return d; };
    const frames = [
      ['T₀', d0, 'reference sky'], ['T₀ + 2 h', new Date(+d0 + 7200e3), 'Earth rotation: 30° of hour angle'],
      ['T₀ + 1 day', new Date(+d0 + 86400e3), 'sidereal drift ≈ 0.99°/day'], ['T₀ + 3 months', new Date(+d0 + 91.31 * 86400e3), 'six hours of sidereal drift'],
      ['T₀ + 1 year', addY(1), 'near-identical sky, new epoch'], [`T₀ ${yShift > 0 ? '+' : '−'} 1000 yr`, addY(yShift), `precession ≈ ${(50.3 * 1000 / 3600).toFixed(1)}° along ecliptic`],
    ];
    const ids = [...mission.ids];
    const results = [];
    for (const [label, d, note] of frames) {
      const obs = { utc: isoZ(d), lat: base.lat, lon: base.lon, refraction: base.refraction };
      try { results.push({ label, note, obs, fp: await FP.fingerprint(obs, ids), sky: A.observe(A.normalizeObservation(obs), CONSTELLATIONS) }); } catch { /* out of supported range */ }
    }
    host.innerHTML = results.map((r, i) => `<div class="frame"><canvas data-i="${i}"></canvas><div class="fl">${r.label}</div><div class="fd">${r.obs.utc}</div><div class="fd">${esc(r.note)}</div><div class="fh">F ${r.fp.hex.slice(0, 16)}… ${i ? `· Δ ${hamming(r.fp.hex, results[0].fp.hex)}/256 bits` : ''}</div></div>`).join('');
    $$('canvas', host).forEach((cv) => drawSky(cv, results[cv.dataset.i].sky, { selected: mission.ids, compact: true }));
  }

  /* ---------- shared-state propagation ---------- */
  let fpTimer = null, forms = {};
  function missionChanged() {
    forms.obs.sync(); forms.enc.sync();
    if (currentView === 'observatory') { drawObservatory(); renderStrip(); }
    renderDashConfig();
    clearTimeout(fpTimer);
    fpTimer = setTimeout(async () => {
      try { sky.fp = await FP.fingerprint(toObs(mission), [...mission.ids]); } catch { sky.fp = null; }
      renderFp($('#obs-fp'), $('#obs-fp-parts'), sky.fp);
      if (!lastTrace) renderFp($('#dash-fp'), $('#dash-fp-parts'), sky.fp);
      updateSnapDiff();
    }, 60);
  }
  function renderDashConfig() {
    let o; try { o = A.normalizeObservation(toObs(mission)); } catch (e) { $('#dash-config').innerHTML = `<div><span>Status</span><b class="bad">${esc(e.message)}</b></div>`; return; }
    $('#dash-config').innerHTML = `
      <div><span>UTC</span><b>${o.utc}</b></div>
      <div><span>Site</span><b>${o.lat.toFixed(4)}°, ${o.lon.toFixed(4)}°</b></div>
      <div><span>Constellations</span><b>${[...mission.ids].sort().join(' · ') || '—'}</b></div>
      <div><span>LST</span><b>${fmtHMS(A.norm360(A.gmstDeg(o.jd) + o.lon))}</b></div>
      <div><span>Refraction</span><b>${o.refraction ? 'ON' : 'OFF'}</b></div>`;
  }

  /* ---------- pipeline rendering ---------- */
  function pipe(el, steps) {
    el.innerHTML = steps.map((s) => `<li class="${s.state || ''}"><b>${esc(s.title)}</b><code>${esc(s.detail || '')}</code></li>`).join('');
  }
  const ENC_STEPS = () => [
    { title: 'Canonicalise observation (UTC)' }, { title: 'Compute sky · precession + sidereal time' }, { title: 'Astronomical fingerprint F' },
    { title: 'Stretch secret · PBKDF2-HMAC-SHA256' }, { title: 'HKDF-SHA256(S ‖ F) → AES-256 key' }, { title: 'AES-256-GCM seal (header as AAD)' },
  ];

  /* ---------- encryption terminal ---------- */
  let lastTrace = null, lastPkg = null, outFmt = 'armor';
  const encPlain = $('#enc-plain'), encSecret = $('#enc-secret');
  encPlain.value = DEMO.plaintext; encSecret.value = DEMO.passphrase;
  pipe($('#enc-pipe'), ENC_STEPS());
  $('#btn-template').addEventListener('click', () => {
    let utc = '—'; try { utc = toObs(mission).utc; } catch { /* leave placeholder */ }
    encPlain.value = `OPERATION <CODENAME>\nFROM: <CALLSIGN>    TO: <CALLSIGN>\nDTG: ${utc}\nCLASSIFICATION: FICTIONAL // EXERCISE\n\n<message>\n\n— <CALLSIGN>`;
    encPlain.focus();
  });
  function showOut() {
    $('#enc-out').textContent = lastPkg ? (outFmt === 'armor' ? C.armor(lastPkg) : JSON.stringify(lastPkg, null, 2)) : 'No dispatch sealed yet.';
  }
  $$('#view-encrypt .seg button').forEach((b) => b.addEventListener('click', () => {
    outFmt = b.dataset.fmt; $$('#view-encrypt .seg button').forEach((x) => x.classList.toggle('on', x === b)); showOut();
  }));
  $('#btn-encrypt').addEventListener('click', async () => {
    const btn = $('#btn-encrypt'), err = $('#enc-err'), steps = ENC_STEPS();
    err.hidden = true; btn.disabled = true;
    try {
      const obs = toObs(mission), ids = [...mission.ids];
      steps[0].state = 'run'; pipe($('#enc-pipe'), steps); await sleep(120);
      const fp = await FP.fingerprint(obs, ids);
      steps[0] = { ...steps[0], state: 'done', detail: `${fp.obs.utc} · JD ${fp.obs.jd.toFixed(5)}` };
      steps[1] = { ...steps[1], state: 'done', detail: `LST ${fmtHMS(fp.sky.lst)} · ${fp.sky.constellations.reduce((n, c) => n + c.stars.length, 0)} stars → alt/az` };
      steps[2] = { ...steps[2], state: 'done', detail: fp.hex };
      steps[3].state = 'run'; pipe($('#enc-pipe'), steps); await sleep(150);
      const includeMetadata = $('#enc-meta').checked;
      const res = await C.encrypt({ plaintext: encPlain.value, passphrase: encSecret.value, observation: obs, constellations: ids, includeMetadata });
      steps[3] = { ...steps[3], state: 'done', detail: `${res.package.alg.iter.toLocaleString('en')} iterations · salt ${res.package.salt}` };
      steps[4] = { ...steps[4], state: 'done', detail: `info "${res.trace.info}" · key ID ${res.trace.keyId}` };
      steps[5] = { ...steps[5], state: 'done', detail: `nonce ${res.package.nonce} · ${res.trace.ctBytes} bytes incl. 128-bit tag` };
      pipe($('#enc-pipe'), steps);
      lastPkg = res.package; showOut();
      ['#btn-copy', '#btn-download', '#btn-send'].forEach((s) => { $(s).disabled = false; });
      lastTrace = { kind: 'ENCRYPT', ok: true, fp: res.trace.fp, keyId: res.trace.keyId, info: res.trace.info, aad: res.trace.aad, pkg: res.package };
      renderFp($('#dash-fp'), $('#dash-fp-parts'), res.trace.fp);
      log('enc', `ENCRYPT ${includeMetadata ? 'OPEN' : 'SEALED'} · ${ids.sort().join('+')} · F ${res.trace.fp.hex.slice(0, 8)}`);
    } catch (e) {
      const i = steps.findIndex((s) => s.state === 'run'); if (i >= 0) steps[i] = { ...steps[i], state: 'fail', detail: e.message };
      pipe($('#enc-pipe'), steps); err.textContent = e.message; err.hidden = false;
    } finally { btn.disabled = false; }
  });
  $('#btn-copy').addEventListener('click', async () => {
    const t = $('#enc-out').textContent;
    try { await navigator.clipboard.writeText(t); } catch { const r = document.createRange(); r.selectNodeContents($('#enc-out')); getSelection().removeAllRanges(); getSelection().addRange(r); document.execCommand('copy'); }
    $('#btn-copy').textContent = 'Copied'; setTimeout(() => { $('#btn-copy').textContent = 'Copy'; }, 1200);
  });
  $('#btn-download').addEventListener('click', () => {
    const nonceHex = [...C.unb64(lastPkg.nonce)].slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join('');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([C.armor(lastPkg) + '\n'], { type: 'text/plain' }));
    a.download = `astra-dispatch-${nonceHex}.astra`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#btn-send').addEventListener('click', () => { setPackageText(C.armor(lastPkg)); go('decrypt'); });

  /* ---------- decryption terminal ---------- */
  const decPkg = $('#dec-pkg'), decSecret = $('#dec-secret');
  const DEC_STEPS = () => [
    { title: 'Parse & validate package' }, { title: 'Reconstruct sky independently' }, { title: 'Regenerate fingerprint F′' },
    { title: 'Stretch secret · PBKDF2-HMAC-SHA256' }, { title: 'HKDF-SHA256(S ‖ F′) → AES-256 key' }, { title: 'AES-256-GCM verify tag & decrypt' },
  ];
  pipe($('#dec-pipe'), DEC_STEPS());
  function setPackageText(t) { decPkg.value = t; summarise(); }
  function summarise() {
    const el = $('#dec-summary');
    if (!decPkg.value.trim()) { el.innerHTML = ''; return null; }
    try {
      const p = C.parsePackage(decPkg.value);
      const o = p.observation;
      el.innerHTML = `<div class="kvlist">
        <div><span>Mode</span><b>${o ? '<span class="tag amber">OPEN · metadata included</span>' : '<span class="tag red">SEALED · reconstruct from memory</span>'}</b></div>
        <div><span>Suite</span><b>${esc(p.alg.kdf)} ×${esc(p.alg.iter)} · ${esc(p.alg.hkdf)} · ${esc(p.alg.aead)}</b></div>
        <div><span>Constellations</span><b>${p.constellations ? esc(p.constellations.join(' · ')) : '— withheld —'}</b></div>
        <div><span>Observation</span><b>${o ? esc(`${o.utc} · ${o.lat}, ${o.lon} · refr ${o.refraction ? 'on' : 'off'}`) : '— withheld —'}</b></div>
        <div><span>Ciphertext</span><b>${C.unb64(p.ct).length} bytes · nonce ${esc(p.nonce)}</b></div></div>`;
      return p;
    } catch (e) { el.innerHTML = `<div class="err">${esc(e.message)}</div>`; return null; }
  }
  decPkg.addEventListener('input', summarise);
  $('#dec-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 1e6) { $('#dec-summary').innerHTML = '<div class="err">File too large for an ASTRA package (limit 1 MB)</div>'; return; }
    f.text().then(setPackageText); e.target.value = '';
  });
  $('#btn-prefill').addEventListener('click', () => {
    const p = summarise(); if (!p) return;
    if (!p.observation || !p.constellations) { $('#dec-result').className = 'result idle'; $('#dec-result').textContent = 'SEALED package: no reconstruction metadata to prefill. Enter the agreed sky manually.'; return; }
    Object.assign(recipient, stateFrom(p.observation, p.constellations)); forms.dec.sync();
  });
  $('#btn-tamper').addEventListener('click', () => {
    let p; try { p = C.parsePackage(decPkg.value); } catch { return; }
    const ct = C.unb64(p.ct); const i = Math.floor(ct.length / 2); ct[i] ^= 0x04;
    const t = { ...p, ct: C.b64(ct) };
    setPackageText(decPkg.value.trim().startsWith('{') ? JSON.stringify(t, null, 2) : C.armor(t));
    log('bad', `TAMPER · flipped bit 2 of ciphertext byte ${i}`);
  });
  function hints(p, s) {
    if (!p || !p.observation) return [];
    const out = [];
    let mine; try { mine = A.normalizeObservation(toObs(s)); } catch { return []; }
    const o = p.observation;
    if (o.utc !== mine.utc) out.push(`time: you entered ${mine.utc}, package declares ${o.utc}`);
    if (o.lat !== mine.lat || o.lon !== mine.lon) out.push(`site: you entered ${mine.lat}, ${mine.lon}; package declares ${o.lat}, ${o.lon}`);
    if (o.refraction !== mine.refraction) out.push('refraction setting differs from package');
    if (p.constellations && p.constellations.join() !== [...s.ids].sort().join()) out.push(`constellations: you selected ${[...s.ids].sort().join('+') || 'none'}, package declares ${p.constellations.join('+')}`);
    return out;
  }
  $('#btn-decrypt').addEventListener('click', async () => {
    const btn = $('#btn-decrypt'), res = $('#dec-result'), steps = DEC_STEPS();
    btn.disabled = true; res.className = 'result idle'; res.textContent = 'Reconstructing…';
    let p = null;
    const fail = (i, msg) => { steps[i] = { ...steps[i], state: 'fail', detail: msg }; pipe($('#dec-pipe'), steps); };
    try {
      steps[0].state = 'run'; pipe($('#dec-pipe'), steps); await sleep(100);
      try { p = C.parsePackage(decPkg.value); } catch (e) { fail(0, e.message); throw e; }
      steps[0] = { ...steps[0], state: 'done', detail: `${p.observation ? 'OPEN' : 'SEALED'} · ${C.unb64(p.ct).length} B ciphertext` };
      let fp, obs;
      try { obs = toObs(recipient); fp = await FP.fingerprint(obs, [...recipient.ids]); } catch (e) { fail(1, e.message); throw e; }
      steps[1] = { ...steps[1], state: 'done', detail: `${fp.obs.utc} · LST ${fmtHMS(fp.sky.lst)}` };
      steps[2] = { ...steps[2], state: 'done', detail: fp.hex };
      steps[3].state = 'run'; pipe($('#dec-pipe'), steps); await sleep(120);
      try {
        const out = await C.decrypt({ package: p, passphrase: decSecret.value, observation: obs, constellations: [...recipient.ids] });
        steps[3] = { ...steps[3], state: 'done', detail: `${p.alg.iter.toLocaleString('en')} iterations` };
        steps[4] = { ...steps[4], state: 'done', detail: `key ID ${out.trace.keyId}` };
        steps[5] = { ...steps[5], state: 'done', detail: 'tag verified · authentic' };
        pipe($('#dec-pipe'), steps);
        res.className = 'result ok'; res.innerHTML = '<div class="rh">AUTHENTICATED · PLAINTEXT RECOVERED</div><pre></pre>';
        typewrite($('pre', res), out.plaintext);
        lastTrace = { kind: 'DECRYPT', ok: true, fp: out.trace.fp, keyId: out.trace.keyId, info: out.trace.info, aad: out.trace.aad, pkg: p };
        log('ok', `DECRYPT OK · F′ ${fp.hex.slice(0, 8)} · key ${out.trace.keyId.slice(0, 8)}`);
      } catch (e) {
        if (e.code !== 'AUTH') { fail(3, e.message); throw e; }
        steps[3] = { ...steps[3], state: 'done', detail: `${p.alg.iter.toLocaleString('en')} iterations` };
        steps[4] = { ...steps[4], state: 'done', detail: `key ID ${e.trace.keyId}` };
        fail(5, 'GCM tag mismatch');
        const h = hints(p, recipient);
        res.className = 'result bad';
        res.innerHTML = `<div class="rh">✕ AUTHENTICATION FAILURE</div><p>${esc(e.message)}</p>
          <p class="small">The 128-bit GCM tag did not verify, so decryption was aborted before any plaintext was produced. ASTRA cannot tell which input was wrong; that is by design.</p>
          ${h.length ? `<p class="small"><b>Metadata check (only possible because this package is OPEN):</b><br>${h.map(esc).join('<br>')}</p>` : ''}`;
        lastTrace = { kind: 'DECRYPT', ok: false, fp, keyId: e.trace.keyId, pkg: p, aad: JSON.stringify(p) };
        log('bad', `DECRYPT FAILED · F′ ${fp.hex.slice(0, 8)} · tag rejected`);
      }
    } catch (e) {
      if (res.className.includes('idle')) { res.className = 'result bad'; res.innerHTML = `<div class="rh">✕ INPUT ERROR</div><p>${esc(e.message)}</p>`; }
    } finally { btn.disabled = false; }
  });
  function typewrite(el, text) {
    let i = 0; el.textContent = '';
    const step = () => { i = Math.min(text.length, i + Math.max(2, Math.ceil(text.length / 90))); el.textContent = text.slice(0, i); if (i < text.length) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  /* ---------- dashboard demonstration ---------- */
  const DEMO_A = ['Agreed sky: ORI · UMA · CAS over Teufelsberg', 'Sky computed for 1983-11-08 23:00:00 UTC', 'Fingerprint F = SHA-256(features)', 'PBKDF2 ×600k + HKDF → AES-256 key', 'AES-256-GCM seal · SEALED package'];
  const DEMO_B = ['Package received · no sky metadata inside', 'Independent sky reconstruction', 'Fingerprint F′ regenerated', 'Same derivation → AES-256 key', 'GCM tag verified → plaintext'];
  const steps = (el, labels) => { el.innerHTML = labels.map((l) => `<li>${esc(l)}<em></em></li>`).join(''); return $$('li', el); };
  const mark = (li, cls, detail) => { li.className = cls; if (detail !== undefined) $('em', li).textContent = detail; };
  const MATRIX = [
    ['Baseline', 'All parameters as agreed', {}],
    ['Time', '23:00 → 23:04 UTC (+4 min)', { observation: { ...DEMO.observation, utc: '1983-11-08T23:04:00Z' } }],
    ['Constellation', 'Cassiopeia → Cygnus', { constellations: ['ORI', 'UMA', 'CYG'] }],
    ['Location', 'Teufelsberg → Glienicke Bridge (≈11 km)', { observation: { ...DEMO.observation, lat: 52.4134, lon: 13.0901 } }],
    ['Secret', '"…UNDER CASSIOPEIA" → "…UNDER ANDROMEDA"', { passphrase: 'KESTREL WALTZ UNDER ANDROMEDA' }],
    ['Ciphertext', 'One bit flipped in transit', { tamper: 'ct' }],
    ['Header', 'Forged metadata injected (AAD)', { tamper: 'header' }],
  ];
  function renderMatrix() {
    $('#matrix-body').innerHTML = MATRIX.map(([t, w]) => `<tr><td>${t}</td><td>${esc(w)}</td><td class="fpmini">—</td><td class="res wait">PENDING</td></tr>`).join('');
  }
  renderMatrix();
  steps($('#steps-a'), DEMO_A); steps($('#steps-b'), DEMO_B);
  let demoPkg = null;
  $('#btn-demo').addEventListener('click', async () => {
    const btn = $('#btn-demo'); btn.disabled = true; btn.textContent = 'Running…';
    $('#demo-reveal').hidden = true; renderMatrix();
    const la = steps($('#steps-a'), DEMO_A), lb = steps($('#steps-b'), DEMO_B);
    const dot = $('#transit-dot'); dot.classList.remove('go'); $('#transit-armor').textContent = ''; $('#transit-label').textContent = 'AWAITING DISPATCH';
    const { observation: obs, constellations: ids, passphrase, plaintext } = DEMO;
    try {
      mark(la[0], 'done', `${ids.join(' · ')} · ${obs.lat}° N ${obs.lon}° E`); await sleep(250);
      mark(la[1], 'run'); const fp = await FP.fingerprint(obs, ids); await sleep(300);
      mark(la[1], 'done', `LST ${fmtHMS(fp.sky.lst)} · ${fp.parts.reduce((n, p) => n + p.stars.length, 0)} stars`);
      mark(la[2], 'done', groupHex(fp.hex).slice(0, 35) + '…'); await sleep(250);
      mark(la[3], 'run');
      const enc = await C.encrypt({ plaintext, passphrase, observation: obs, constellations: ids, includeMetadata: false });
      demoPkg = enc.package;
      mark(la[3], 'done', `key ID ${enc.trace.keyId}`);
      mark(la[4], 'done', `${enc.trace.ctBytes} B · nonce ${enc.package.nonce}`);
      log('enc', `DEMO · Agent A sealed dispatch · F ${fp.hex.slice(0, 8)}`);
      $('#transit-label').textContent = 'IN TRANSIT · SEALED · NO METADATA';
      $('#transit-armor').textContent = C.armor(demoPkg); void dot.offsetWidth; dot.classList.add('go'); await sleep(1450);
      mark(lb[0], 'done', 'observation: null · constellations: null'); await sleep(250);
      mark(lb[1], 'run'); const fp2 = await FP.fingerprint({ ...obs }, [...ids].reverse()); await sleep(300);
      mark(lb[1], 'done', `LST ${fmtHMS(fp2.sky.lst)} · from memorised parameters`);
      mark(lb[2], fp2.hex === fp.hex ? 'done' : 'fail', `${groupHex(fp2.hex).slice(0, 35)}… ${fp2.hex === fp.hex ? '✓ identical' : '✕'}`);
      mark(lb[3], 'run');
      const dec = await C.decrypt({ package: C.armor(demoPkg), passphrase, observation: obs, constellations: ids });
      mark(lb[3], 'done', `key ID ${dec.trace.keyId} ${dec.trace.keyId === enc.trace.keyId ? '✓' : ''}`);
      mark(lb[4], 'done', 'authentic · integrity verified');
      $('#demo-reveal').hidden = false; typewrite($('#demo-plain'), dec.plaintext);
      log('ok', 'DEMO · Agent B decrypted dispatch');
      lastTrace = { kind: 'DECRYPT', ok: true, fp: dec.trace.fp, keyId: dec.trace.keyId, info: dec.trace.info, aad: dec.trace.aad, pkg: demoPkg };
      renderFp($('#dash-fp'), $('#dash-fp-parts'), dec.trace.fp);
      await sleep(600);
      await runMatrix(fp.hex);
    } catch (e) {
      log('bad', `DEMO error: ${e.message}`);
    } finally { btn.disabled = false; btn.textContent = '▶ Run demonstration again'; }
  });
  async function runMatrix(baseHex) {
    const rows = $$('#matrix-body tr');
    for (let i = 0; i < MATRIX.length; i++) {
      const [, , over] = MATRIX[i], tr = rows[i];
      tr.classList.add('run'); tr.cells[3].textContent = 'TESTING…';
      let pkg = demoPkg;
      if (over.tamper === 'ct') { const ct = C.unb64(pkg.ct); ct[7] ^= 0x01; pkg = { ...pkg, ct: C.b64(ct) }; }
      if (over.tamper === 'header') pkg = { ...pkg, constellations: ['ORI'] };
      const args = { package: pkg, passphrase: over.passphrase || DEMO.passphrase, observation: over.observation || DEMO.observation, constellations: over.constellations || DEMO.constellations };
      const fp = await FP.fingerprint(args.observation, args.constellations);
      tr.cells[2].className = `fpmini ${fp.hex === baseHex ? 'same' : 'diff'}`;
      tr.cells[2].textContent = `${fp.hex.slice(0, 8)} ${fp.hex === baseHex ? '=' : '≠'}`;
      try {
        await C.decrypt(args);
        tr.cells[3].className = 'res ok'; tr.cells[3].textContent = '✓ DECRYPTED';
      } catch (e) {
        tr.cells[3].className = 'res bad'; tr.cells[3].textContent = e.code === 'AUTH' ? '✕ AUTH FAIL' : `✕ ${e.code}`;
      }
      tr.classList.remove('run');
      log(i ? 'bad' : 'ok', `MATRIX · ${MATRIX[i][0]} · ${tr.cells[3].textContent}`);
    }
  }
  $('#btn-demo-load').addEventListener('click', () => {
    Object.assign(mission, stateFrom(DEMO.observation, DEMO.constellations));
    Object.assign(recipient, stateFrom(DEMO.observation, DEMO.constellations));
    encPlain.value = DEMO.plaintext; encSecret.value = DEMO.passphrase; decSecret.value = DEMO.passphrase;
    setPackageText(C.armor(demoPkg || DEMO.package));
    forms.dec.sync(); missionChanged();
    $('#demo-note').textContent = 'Loaded into Observatory, Encryption and Decryption terminals.';
  });

  /* ---------- analysis ---------- */
  function keyTreeSVG(fp, iter) {
    const n = fp.parts.length, rowH = 40, top = 16;
    const leaves = [...fp.parts.map((p) => ({ t: `${p.id} · ${p.name}`, s: `D = ${p.hex.slice(0, 16)}…`, c: colorOf(p.id) })),
      { t: `Cross relations (${fp.cross.length})`, s: 'centroid separations, ΔALT', c: '#9aa7b8' }, { t: 'Epoch · frame', s: fp.header.slice(1).join('  ').slice(0, 30), c: '#9aa7b8' }];
    const H = top + leaves.length * rowH + 90;
    const fy = top + (leaves.length * rowH) / 2 - 17, sy = top + leaves.length * rowH + 30, hy = (fy + sy) / 2;
    const box = (x, y, w, h, t, s, c = '#243049', hl) => `<g><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${hl ? 'rgba(232,163,61,.08)' : '#0a0e15'}" stroke="${c}"/><text x="${x + 10}" y="${y + 15}" fill="#c9d2e0" font-size="11" font-weight="600">${esc(t)}</text><text x="${x + 10}" y="${y + 28}" fill="#8a96aa" font-size="9.5">${esc(s)}</text></g>`;
    const wire = (x1, y1, x2, y2, c = '#3a4a66') => `<path d="M${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}" fill="none" stroke="${c}" stroke-width="1.2"/>`;
    let s = `<svg viewBox="0 0 980 ${H}" font-family="Consolas, monospace" role="img" aria-label="Key derivation tree">`;
    leaves.forEach((l, i) => { const y = top + i * rowH; s += wire(220, y + 17, 270, fy + 17, l.c) + box(10, y, 210, 34, l.t, l.s, l.c); });
    s += box(270, fy, 170, 34, 'F = SHA-256(composite)', fp.hex.slice(0, 20) + '…', '#e8a33d', true);
    s += box(10, sy, 210, 34, 'Shared secret (passphrase)', 'never stored, never sent', '#d9453b');
    s += wire(220, sy + 17, 270, sy + 17, '#d9453b') + box(270, sy, 170, 34, 'S = PBKDF2-SHA256', `${(iter || C.DEFAULT_ITER).toLocaleString('en')} iterations · salt`, '#d9453b');
    s += wire(440, fy + 17, 490, hy + 17, '#e8a33d') + wire(440, sy + 17, 490, hy + 17, '#d9453b');
    s += box(490, hy, 170, 34, 'HKDF-SHA256', 'IKM = S ‖ F · info = ids', '#e8a33d', true);
    s += wire(660, hy + 17, 700, hy + 17, '#e8a33d') + box(700, hy, 110, 34, 'K · 256-bit', 'AES key', '#e8a33d', true);
    s += box(840, hy - 60, 130, 34, 'Header → AAD', 'alg·salt·nonce·meta', '#8fb8de') + wire(905, hy - 26, 905, hy, '#8fb8de');
    s += wire(810, hy + 17, 840, hy + 17, '#e8a33d') + box(840, hy, 130, 34, 'AES-256-GCM', '96-bit nonce · 128 tag', '#6fbf8e', true);
    return s + '</svg>';
  }
  function renderAnalysis() {
    const host = $('#analysis');
    let t = lastTrace;
    if (!t) { if (!sky.fp) { host.innerHTML = '<p class="muted">Configure a valid observation first.</p>'; return; } t = { kind: 'OBSERVATORY (no key derived yet)', fp: sky.fp }; }
    const fp = t.fp, o = fp.obs, pkg = t.pkg;
    const rows = fp.parts.map((p) => `<tr class="grp"><td colspan="9">${p.id} · ${esc(p.name.toUpperCase())}</td></tr>` + p.stars.map((s) => `<tr><td>${esc(s.name)}</td><td class="dim">${s.hip}</td><td>${esc(s.raStr)}</td><td>${esc(s.decStr)}</td><td>${fmtHMS(s.raDate)}</td><td>${fmtDMS(s.decDate)}</td><td>${deg(s.alt, 3)}</td><td>${deg(s.az, 3)}</td><td class="${s.alt > 0 ? '' : 'dim'}">${s.alt > 0 ? 'UP' : 'BELOW'}</td></tr>`).join('')).join('');
    const total = fp.parts.reduce((n, p) => n + p.lines.length, 0);
    host.innerHTML = `<div class="an">
      <article class="panel wide"><div class="panel-h"><h2>Pipeline · how the sky and the secret become one key</h2><span class="tag amber">${esc(t.kind)}${t.ok === false ? ' · FAILED' : ''}</span></div><div class="tree">${keyTreeSVG(fp, pkg && pkg.alg.iter)}</div></article>
      <article class="panel"><div class="panel-h"><h2>1 · Observation (canonical, UTC)</h2></div><div class="kvlist">
        <div><span>UTC instant</span><b>${o.utc}</b></div><div><span>Julian Day</span><b>${o.jd.toFixed(6)}</b></div>
        <div><span>Julian centuries since J2000</span><b>${((o.jd - 2451545) / 36525).toFixed(8)}</b></div>
        <div><span>GMST (IAU 1982)</span><b>${fmtHMS(fp.sky.gmst)}</b></div><div><span>Local sidereal time</span><b>${fmtHMS(fp.sky.lst)}</b></div>
        <div><span>Site</span><b>${o.lat.toFixed(4)}°, ${o.lon.toFixed(4)}°</b></div><div><span>Refraction</span><b>${o.refraction ? 'Saemundsson ON' : 'OFF'}</b></div>
        <div><span>Precession</span><b>IAU 1976 rigorous, J2000 → date</b></div></div></article>
      <article class="panel"><div class="panel-h"><h2>2 · Feature contribution</h2><span class="tag">${total} FEATURE LINES</span></div>
        ${fp.parts.map((p) => `<div class="fp-part" style="grid-template-columns:38px 1fr 54px;margin-bottom:6px"><b style="color:${colorOf(p.id)}">${p.id}</b><div style="height:8px;background:${colorOf(p.id)};opacity:.7;width:${(100 * p.lines.length / total).toFixed(1)}%;border-radius:1px"></div><span>${p.lines.length}</span></div>`).join('')}
        <div class="prose small" style="margin-top:12px"><p>Each constellation contributes a self-contained digest <code>D_c</code>: ${fp.parts.length > 1 ? 'they are combined, with cross-constellation relations, into one composite record. Removing, adding or swapping any constellation changes the composite and therefore F.' : 'select more constellations to see how they combine.'} Quantisation: alt/az ${FP.STEP.POS}°, separations ${FP.STEP.GEOM}°, orientation ${FP.STEP.ORIENT}°, so time resolution is roughly ${(FP.STEP.POS / 0.25 * 60).toFixed(0)} s and spatial resolution roughly ${(FP.STEP.POS * 111).toFixed(1)} km.</p></div></article>
      <article class="panel wide"><div class="panel-h"><h2>3 · Star positions</h2><span class="tag">J2000 → OF DATE → HORIZONTAL</span></div><div class="tbl-wrap"><table class="data">
        <thead><tr><th>Star</th><th>HIP</th><th>RA J2000</th><th>Dec J2000</th><th>RA date</th><th>Dec date</th><th>Alt</th><th>Az</th><th>Vis</th></tr></thead><tbody>${rows}</tbody></table></div></article>
      ${fp.parts.map((p) => `<article class="panel"><div class="panel-h"><h2>4 · ${p.id} canonical features</h2><span class="tag">${p.lines.length} LINES</span></div><pre class="canonical">${esc(p.canonical)}</pre><div class="fp-part" style="margin-top:8px;grid-template-columns:90px 1fr"><b>SHA-256 →</b><code style="color:${colorOf(p.id)}">${p.hex}</code></div></article>`).join('')}
      <article class="panel ${fp.parts.length % 2 ? '' : 'wide'}"><div class="panel-h"><h2>5 · Composite record → F</h2></div><pre class="canonical">${esc(fp.composite)}</pre><div class="panel-h sub"><h2>Fingerprint F</h2></div><div class="fp-block">${groupHex(fp.hex)}</div></article>
      <article class="panel"><div class="panel-h"><h2>6 · Key derivation</h2></div><div class="kvlist">
        <div><span>Stretch</span><b>PBKDF2-HMAC-SHA256 · ${pkg ? pkg.alg.iter.toLocaleString('en') : C.DEFAULT_ITER.toLocaleString('en')} iter · 32 B</b></div>
        <div><span>Salt (16 B, random)</span><b>${pkg ? esc(pkg.salt) : '— (per message)'}</b></div>
        <div><span>Extract + expand</span><b>HKDF-SHA256, IKM = S ‖ F</b></div>
        <div><span>HKDF info</span><b>${esc(t.info || `ASTRA/1|AES-256-GCM|${fp.ids.join(',')}`)}</b></div>
        <div><span>Key ID (local only)</span><b>${esc(t.keyId || '—')}</b></div>
        <div><span>AEAD</span><b>AES-256-GCM · 96-bit random nonce · 128-bit tag</b></div>
        <div><span>Nonce</span><b>${pkg ? esc(pkg.nonce) : '—'}</b></div></div>
        ${t.aad ? `<div class="panel-h sub"><h2>Additional authenticated data</h2></div><pre class="canonical">${esc(t.aad)}</pre>` : ''}</article>
      <article class="panel"><div class="panel-h"><h2>7 · Security notes</h2><span class="tag red">READ THIS</span></div><div class="prose">
        <ul><li><b>The sky is not a secret.</b> F is a deterministic function of public astronomy and the chosen parameters. Anyone who guesses the date, site and constellations can recompute it.</li>
        <li><b>Hence the shared secret.</b> Confidentiality rests on the passphrase, stretched with PBKDF2 to slow guessing. The sky acts as a second, independently agreed factor and binds the key to a context.</li>
        <li><b>Parameter entropy, honestly.</b> Even uniformly random choices (±50 years at ~12 s resolution, ~5 km cells worldwide, any subset of ${CONSTELLATIONS.length} constellations) give under ~2<sup>60</sup> combinations. Human choices (famous dates, cities, round hours) give far fewer.</li>
        <li><b>Integrity is GCM's job.</b> Ciphertext and header are authenticated; any modification or wrong input yields one indistinguishable failure.</li>
        <li><b>Model limits.</b> Mean places of date (no nutation, aberration, proper motion, ΔT). Accuracy vs the real sky is ~1′, which is irrelevant to key agreement because both sides run identical code.</li>
        <li>Experimental prototype. Not reviewed, not for operational use, makes no claim of "military-grade" security.</li></ul></div></article>
    </div>`;
  }

  /* ---------- missions ---------- */
  let missionsRendered = false;
  function renderMissions() {
    if (missionsRendered) return; missionsRendered = true;
    $('#missions').innerHTML = MISSIONS.map((m, i) => `<article class="panel mission">
        <canvas data-m="${i}"></canvas>
        <div class="era">${esc(m.era)}</div><h3>${esc(m.codename)}</h3>
        <div class="row" style="gap:6px">${m.sealed ? '<span class="tag red">SEALED</span>' : '<span class="tag amber">OPEN</span>'}${m.demo ? '<span class="tag green">DEMO SCENARIO</span>' : ''}<span class="tag">FICTIONAL</span></div>
        <p class="brief">${esc(m.briefing)}</p>
        <div class="meta"><div>FROM <b>${esc(m.from)}</b></div><div>TO <b>${esc(m.to)}</b></div>
          <div>SITE <b>${esc(m.site)}</b></div><div>SKY <b>${m.constellations.map((id) => BY_ID[id].name).join(', ')}</b></div>
          <div>UTC <b>${m.sealed ? '— see briefing —' : esc(m.observation.utc)}</b></div><div>F <b>${m.fingerprint.slice(0, 12)}…</b></div></div>
        <div class="secret-reveal">Shared secret: <button data-secret="${i}">reveal</button></div>
        <div class="row gap">
          <button class="btn small primary" data-load="${i}">Open in Decryption Terminal</button>
          <button class="btn small" data-view-sky="${i}">View sky</button>
        </div></article>`).join('') + `<article class="panel mission"><div class="era">Your operation</div><h3>COMPOSE A DISPATCH</h3>
        <p class="brief">Choose any historical date (years 1–9999) and site in the Observatory, then seal your own fictional dispatch. Untick "include metadata" to send a SEALED package, so your recipient has to know the sky already.</p>
        <div class="row gap"><button class="btn small primary" id="btn-compose">Open Encryption Terminal with template</button></div></article>`;
    $$('#missions canvas').forEach((cv) => {
      const m = MISSIONS[cv.dataset.m];
      drawSky(cv, A.observe(A.normalizeObservation(m.observation), CONSTELLATIONS), { selected: new Set(m.constellations), compact: true, onlySelected: true, color: true });
    });
    $('#missions').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.secret) { b.replaceWith(Object.assign(document.createElement('code'), { textContent: `"${MISSIONS[b.dataset.secret].passphrase}"`, className: 'amber' })); }
      if (b.dataset.load) {
        const m = MISSIONS[b.dataset.load];
        setPackageText(C.armor(m.package)); decSecret.value = '';
        if (!m.sealed) { Object.assign(recipient, stateFrom(m.package.observation, m.package.constellations)); forms.dec.sync(); }
        $('#dec-result').className = 'result idle';
        $('#dec-result').textContent = m.sealed ? `${m.codename}: SEALED. Enter the sky from the briefing and the shared secret.` : `${m.codename}: sky prefilled from package metadata. Enter the shared secret.`;
        go('decrypt'); decSecret.focus();
      }
      if (b.dataset.viewSky) {
        const m = MISSIONS[b.dataset.viewSky]; Object.assign(mission, stateFrom(m.observation, m.constellations)); go('observatory'); missionChanged();
      }
      if (b.id === 'btn-compose') { go('encrypt'); $('#btn-template').click(); }
    });
  }

  /* ---------- boot ---------- */
  forms.obs = paramForm($('#form-obs'), mission, missionChanged);
  forms.enc = paramForm($('#form-enc'), mission, missionChanged);
  forms.dec = paramForm($('#form-dec'), recipient, () => forms.dec.sync());
  setPackageText(C.armor(DEMO.package));
  const nStars = CONSTELLATIONS.reduce((n, c) => n + c.stars.length, 0);
  $('#rail-cat').textContent = `${CONSTELLATIONS.length} CONST · ${nStars} STARS`;
  missionChanged();
  setInterval(() => { $('#utc-clock').textContent = new Date().toISOString().slice(11, 19); }, 1000);
  $('#utc-clock').textContent = new Date().toISOString().slice(11, 19);

  const sys = (rows) => { $('#sys-status').innerHTML = rows.map(([k, v, c]) => `<div><span>${k}</span><b class="${c || ''}">${v}</b></div>`).join(''); };
  const hasCrypto = !!(window.crypto && crypto.subtle);
  $('#pill-crypto').innerHTML = `<i class="dot ${hasCrypto ? 'ok' : 'bad'}"></i>WEBCRYPTO ${hasCrypto ? 'READY' : 'MISSING'}`;
  const baseRows = [['Catalogue', `${nStars} stars · Hipparcos J2000`], ['Constellations', `${CONSTELLATIONS.length} bundled locally`], ['Network calls', '0 · CSP connect-src none', 'ok'], ['Crypto provider', hasCrypto ? 'WebCrypto (native)' : 'unavailable', hasCrypto ? 'ok' : 'bad']];
  sys([...baseRows, ['Golden-vector self-test', 'running…']]);
  (async () => { // known-answer test: a package generated by Node.js must open here, with an identical fingerprint
    try {
      const fp = await FP.fingerprint(DEMO.observation, DEMO.constellations);
      const out = await C.decrypt({ package: DEMO.package, passphrase: DEMO.passphrase, observation: DEMO.observation, constellations: DEMO.constellations });
      const ok = fp.hex === DEMO.fingerprint && out.plaintext === DEMO.plaintext;
      $('#pill-selftest').innerHTML = `<i class="dot ${ok ? 'ok' : 'bad'}"></i>SELF-TEST ${ok ? 'PASS' : 'FAIL'}`;
      sys([...baseRows, ['Golden-vector self-test', ok ? 'PASS · Node.js ≡ this browser' : 'FAIL · fingerprint mismatch', ok ? 'ok' : 'bad'], ['Fingerprint algorithm', FP.VERSION]]);
    } catch (e) {
      $('#pill-selftest').innerHTML = '<i class="dot bad"></i>SELF-TEST FAIL';
      sys([...baseRows, ['Golden-vector self-test', `FAIL · ${esc(e.message)}`, 'bad']]);
    }
  })();
})();
