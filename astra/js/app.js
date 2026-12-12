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
  // Decryption starts empty: it is filled only by the user, the Transfer button, or a mission's Open button.
  const blankState = () => ({ date: '', time: '', tz: 0, lat: NaN, lon: NaN, refraction: false, ids: new Set() });
  const recipient = blankState();
  const copyState = (s) => ({ ...s, ids: new Set(s.ids) });

  /* ---------- reusable parameter form ---------- */
  function paramForm(root, state, onChange) {
    const id = root.id;
    root.innerHTML = `
      <label class="f">Constellations (one or more)</label>
      <div class="chips">${CONSTELLATIONS.map((c) => `<button type="button" class="chip" data-id="${c.id}" aria-pressed="false" title="${esc(c.note)}"><b>${c.id}</b>${esc(c.name)}</button>`).join('')}</div>
      <div class="fgrid3">
        <div><label class="f" for="${id}-date">Date</label><input type="date" id="${id}-date" min="0001-01-01" max="9999-12-31"></div>
        <div><label class="f" for="${id}-time">Time</label><input type="time" id="${id}-time" step="1"></div>
        <div><label class="f" for="${id}-tz">Zone</label><select id="${id}-tz">${ZONES.map((m) => `<option value="${m}">${zoneLabel(m).replace(' (canonical)', '')}</option>`).join('')}</select></div>
      </div>
      <div class="fgrid3 loc">
        <div><label class="f" for="${id}-site">Site</label><select id="${id}-site"><option value="">Custom</option>${SITES.map(([n], i) => `<option value="${i}">${esc(n)}</option>`).join('')}</select></div>
        <div><label class="f" for="${id}-lat">Lat ° N</label><input type="number" id="${id}-lat" step="0.0001" min="-90" max="90"></div>
        <div><label class="f" for="${id}-lon">Lon ° E</label><input type="number" id="${id}-lon" step="0.0001" min="-180" max="180"></div>
      </div>
      <label class="check"><input type="checkbox" id="${id}-refr"> <span>Atmospheric refraction <span class="muted">· air bends starlight, so stars look slightly higher than they are (about 0.5° at the horizon). Both sides must use the same setting.</span></span></label>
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
      if (!state.date || !state.time) { canon.textContent = 'Enter the agreed date and time.'; return; }
      try {
        const o = A.normalizeObservation(toObs(state));
        canon.innerHTML = `UTC <b>${o.utc}</b> · LST <b>${fmtHMS(A.norm360(A.gmstDeg(o.jd) + o.lon)).slice(0, 7)}</b>`;
      } catch (e) { canon.innerHTML = `<span class="bad">${esc(e.message)}</span>`; }
    }
    sync();
    return { sync };
  }

  /* ---------- navigation ---------- */
  const TITLES = { dashboard: 'Dashboard', encrypt: 'Observe & Encrypt', decrypt: 'Decryption Terminal', navigate: 'Celestial Navigation', analysis: 'Cryptographic Analysis', missions: 'Historical Missions' };
  let currentView = 'dashboard';
  function go(view) {
    currentView = view;
    const navKey = view === 'mission' ? 'missions' : view; // a field assignment lives under Missions
    $$('.nav button').forEach((b) => { const on = b.dataset.view === navKey; b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    const i = Object.keys(TITLES).indexOf(navKey) + 1, title = view === 'mission' ? 'Field Assignment' : TITLES[view];
    $('#crumb').textContent = `${pad(i)} / ${title.toUpperCase()}`;
    $('#view-title').textContent = title;
    if (view === 'encrypt') { drawObservatory(); renderStrip(); }
    if (view === 'analysis') renderAnalysis();
    if (view === 'missions') renderMissions();
    if (view === 'navigate') { if (!nav.fix) { $('#nav-practice-box').hidden = false; $('#nav-sim').click(); $('#nav-fix').click(); } drawNavMap(); } // first visit: show a worked fix
    updateDock();
    if (innerWidth <= 900) $('main').scrollIntoView(); else window.scrollTo({ top: 0 }); // on phones the nav sits above the content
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
    $('#st-ops').textContent = activity.length;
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
          if (W >= 420) vis.filter((p) => p.s.mag < 2.4).forEach((p) => g.fillText(p.s.name, p.x + 6, p.y + 6)); // names pile up on phones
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
    renderPhotos();
  }

  /* ---------- real photographs (bundled DSS2 cut-outs, see tools/fetch-photos.js) ---------- */
  const PH = AstraPhotos.PHOTOS, photoImg = {};
  const imgOf = (id) => photoImg[id] || (photoImg[id] = Object.assign(new Image(), { onload: renderPhotos, src: PH[id].src }));
  // Gnomonic projection matching the cut-outs: x east, y north, in degrees.
  function tanProj(ra, dec, ra0, dec0) {
    const [a, d, a0, d0] = [ra, dec, ra0, dec0].map((v) => v * D2R);
    const c = Math.sin(d0) * Math.sin(d) + Math.cos(d0) * Math.cos(d) * Math.cos(a - a0);
    return { x: Math.cos(d) * Math.sin(a - a0) / c / D2R, y: (Math.cos(d0) * Math.sin(d) - Math.sin(d0) * Math.cos(d) * Math.cos(a - a0)) / c / D2R };
  }
  // Clockwise turn that brings the north-up photo to "zenith up", as an observer facing the constellation sees it.
  function zenithUpAngle(prec, lst, lat, ra, dec) {
    const p = prec(ra, dec), q = prec(ra, dec + 0.2);
    const a = A.altAz(lst - p.ra, p.dec, lat), b = A.altAz(lst - q.ra, q.dec, lat);
    const dAz = ((b.az - a.az + 540) % 360) - 180;
    return Math.atan2(dAz * Math.cos(a.alt * D2R), b.alt - a.alt);
  }
  function renderPhotos() {
    const host = $('#photos');
    if (currentView !== 'encrypt') return;
    let o; try { o = A.normalizeObservation(toObs(mission)); } catch { host.innerHTML = ''; host.dataset.ids = ''; return; }
    const ids = [...mission.ids];
    if (host.dataset.ids !== ids.join()) {
      host.dataset.ids = ids.join();
      host.innerHTML = ids.map((id) => `<figure class="photo"><canvas data-id="${id}" width="440" height="440" role="img" aria-label="Photograph of ${esc(BY_ID[id].name)}"></canvas>
        <figcaption><b style="color:${colorOf(id)}">${esc(BY_ID[id].name)}</b><span data-cap="${id}"></span></figcaption></figure>`).join('') || '<p class="muted small">Select a constellation.</p>';
    }
    const prec = A.precessor(o.jd), lst = A.norm360(A.gmstDeg(o.jd) + o.lon), lines = $('#photo-lines').checked;
    for (const id of ids) {
      const ph = PH[id], img = imgOf(id), cv = $(`canvas[data-id="${id}"]`, host), ctx = cv.getContext('2d'), W = cv.width;
      const k = (W / 2) / (Math.tan(ph.fov / 2 * D2R) / D2R); // hips2fits puts the image edge at angle fov/2 (checked: overlay within ~1 px)
      const c = prec(ph.ra, ph.dec), h = A.altAz(lst - c.ra, c.dec, o.lat), up = h.alt > 0;
      $(`[data-cap="${id}"]`, host).textContent = up ? `alt ${h.alt.toFixed(0)}° · az ${h.az.toFixed(0)}°` : 'below horizon';
      ctx.clearRect(0, 0, W, W); ctx.save();
      ctx.beginPath(); ctx.arc(W / 2, W / 2, W / 2 - 1, 0, 2 * Math.PI); ctx.clip();
      ctx.translate(W / 2, W / 2); ctx.rotate(zenithUpAngle(prec, lst, o.lat, ph.ra, ph.dec));
      if (img.complete && img.naturalWidth) {
        ctx.filter = up ? 'brightness(1.7) contrast(1.15)' : 'brightness(0.55) grayscale(1)';
        ctx.drawImage(img, -W / 2, -W / 2, W, W); ctx.filter = 'none';
      }
      if (lines) {
        const xy = (s) => { const p = tanProj(s.ra, s.dec, ph.ra, ph.dec); return [-p.x * k, -p.y * k]; }; // east is left
        const st = Object.fromEntries(BY_ID[id].stars.map((s) => [s.key, xy(s)]));
        ctx.strokeStyle = colorOf(id); ctx.globalAlpha = 0.55; ctx.lineWidth = 1.6;
        ctx.beginPath(); BY_ID[id].lines.forEach(([u, v]) => { ctx.moveTo(...st[u]); ctx.lineTo(...st[v]); }); ctx.stroke();
        Object.values(st).forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, 9, 0, 2 * Math.PI); ctx.stroke(); });
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
  }
  $('#photo-lines').addEventListener('change', renderPhotos);

  function starInfoHTML(p) {
    const s = p.s;
    return `<b class="amber">${esc(s.name)}</b> ${esc(s.bayer)} · HIP ${s.hip} · mag ${s.mag.toFixed(2)}
      <span class="sep">|</span> ALT <b>${deg(s.alt, 2)}</b> AZ <b>${deg(s.az, 2)}</b>
      <span class="sep">|</span> RA ${esc(s.raStr.replace(/ /g, ':'))} Dec ${esc(s.decStr.replace(/ /g, ':'))} <span class="muted">J2000</span>${sky.pinned === p ? ' <span class="muted">· pinned</span>' : ''}`;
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
  window.addEventListener('resize', () => { if (currentView === 'encrypt') { drawObservatory(); renderStrip(); } });

  const showFp = (sel, fp, n = 64) => { $(sel).textContent = fp ? groupHex(fp.hex.slice(0, n)) + (n < 64 ? ' …' : '') : '—'; };

  // Temporal reconstruction strip (rendered only while its fold is open)
  let stripTimer = null;
  function renderStrip() { clearTimeout(stripTimer); stripTimer = setTimeout(renderStripNow, 120); }
  $('#strip-fold').addEventListener('toggle', renderStrip);
  async function renderStripNow() {
    if (currentView !== 'encrypt' || !$('#strip-fold').open) return;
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
    forms.enc.sync();
    if (currentView === 'encrypt') { drawObservatory(); renderStrip(); }
    renderDashConfig();
    clearTimeout(fpTimer);
    fpTimer = setTimeout(async () => {
      try { sky.fp = await FP.fingerprint(toObs(mission), [...mission.ids]); } catch { sky.fp = null; }
      showFp('#obs-fp', sky.fp);
      if (!lastTrace) showFp('#st-fp', sky.fp, 16);
      updateSnapDiff();
    }, 60);
  }
  function renderDashConfig() {
    let o; try { o = A.normalizeObservation(toObs(mission)); } catch { $('#st-sky').innerHTML = '<span class="bad">invalid</span>'; return; }
    $('#st-sky').textContent = `${[...mission.ids].sort().join('·') || '—'}  ${o.utc.slice(0, 16).replace('T', ' ')}Z`;
  }

  /* ---------- pipeline rendering ---------- */
  function pipe(el, steps) {
    const short = (d = '') => (d.length > 60 ? d.slice(0, 58) + '…' : d); // full values live in Analysis
    el.innerHTML = steps.map((s) => `<li class="${s.state || ''}"><b>${esc(s.title)}</b><code>${esc(short(s.detail))}</code></li>`).join('');
  }
  /* ---------- encryption terminal ---------- */
  let lastTrace = null, lastPkg = null, outFmt = 'armor';
  const encPlain = $('#enc-plain'), encSecret = $('#enc-secret');
  encPlain.value = DEMO.plaintext; encSecret.value = DEMO.passphrase;
  $('#btn-template').addEventListener('click', () => {
    let utc = '—'; try { utc = toObs(mission).utc; } catch { /* leave placeholder */ }
    encPlain.value = `OPERATION <CODENAME>\nFROM: <CALLSIGN>    TO: <CALLSIGN>\nDTG: ${utc}\nCLASSIFICATION: FICTIONAL // EXERCISE\n\n<message>\n\n— <CALLSIGN>`;
    encPlain.focus();
  });
  function showOut() {
    const fmt = { armor: C.armor, json: (p) => JSON.stringify(p, null, 2), numbers: C.toNumbers }[outFmt];
    $('#enc-out').textContent = lastPkg ? fmt(lastPkg) : 'No dispatch sealed yet.';
  }

  /* ---------- numbers station: read the groups aloud, offline (Web Audio + local speech voice) ---------- */
  let station = null;
  function transmit() {
    if (station) { station.stop(); return; }
    if (outFmt !== 'numbers') $('#view-encrypt .seg [data-fmt="numbers"]').click();
    const groups = C.toNumbers(lastPkg).split(/\s+/), out = $('#enc-out'), btn = $('#btn-transmit');
    const synth = window.speechSynthesis, ac = new (window.AudioContext || window.webkitAudioContext)();
    const voices = synth ? synth.getVoices() : [];
    const voice = voices.find((v) => v.localService && /^en/i.test(v.lang)) || voices.find((v) => v.localService);
    let stopped = false;
    const tone = (f, t0, d) => {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + t0;
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 0.02); g.gain.linearRampToValueAtTime(0, t + d);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + 0.05);
    };
    const say = (text) => new Promise((done) => {
      if (stopped) return done();
      if (!synth) return setTimeout(done, 1200); // no speech engine: keep the visual pace
      const u = new SpeechSynthesisUtterance(text); if (voice) u.voice = voice;
      const guard = setTimeout(done, 1500 + text.length * 150); // some engines never fire onend
      u.rate = 0.78; u.pitch = 0.85; u.onend = u.onerror = () => { clearTimeout(guard); done(); }; synth.speak(u);
    });
    const mark = (k) => { out.innerHTML = groups.map((g, i) => `${i && i % 10 === 0 ? '\n' : i ? ' ' : ''}<span class="${i === k ? 'tx' : i < k ? 'sent' : ''}">${g}</span>`).join(''); };
    station = { stop() { stopped = true; if (synth) synth.cancel(); ac.close(); station = null; btn.textContent = '▶ Transmit'; showOut(); } };
    btn.textContent = '■ Stop';
    log('enc', `TRANSMIT · ${groups.length} groups`);
    (async () => {
      [[660, 0], [880, 0.35], [740, 0.7], [520, 1.15]].forEach(([f, t]) => tone(f, t, 0.3)); // station interval signal (original motif)
      await sleep(1800);
      await say(`Attention. Astra station. ${groups.length} groups.`);
      for (let k = 0; k < groups.length && !stopped; k++) { mark(k); await say(groups[k].split('').join(' ')); await sleep(300); }
      if (!stopped) { await say('End of transmission.'); station.stop(); }
    })();
  }
  $('#btn-transmit').addEventListener('click', transmit);

  /* ---------- over the air: the package as tones, speaker to microphone, no network ---------- */
  const AC = window.AudioContext || window.webkitAudioContext;
  // Scrolling spectrogram, 600–7600 Hz, low at the bottom: the two data tones show as twin staircases.
  function waterfall(cv, analyser, rate) {
    const g = cv.getContext('2d'), bins = new Uint8Array(analyser.frequencyBinCount), hz = rate / analyser.fftSize;
    let raf = 0;
    const draw = () => {
      const W = cv.clientWidth, H = cv.clientHeight;
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; g.fillStyle = '#05070b'; g.fillRect(0, 0, W, H); }
      g.drawImage(cv, -2, 0);
      analyser.getByteFrequencyData(bins);
      for (let y = 0; y < H; y++) {
        const v = Math.max(0, bins[Math.round((600 + ((H - y) / H) * 7000) / hz)] / 255 - 0.45) / 0.55; // floor the noise so tones stand out
        g.fillStyle = `rgb(${Math.round(6 + 234 * v)},${Math.round(8 + 160 * v * v)},${Math.round(12 + 40 * v * v * v)})`;
        g.fillRect(W - 2, y, 2, 1);
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }
  const airStatus = (box, html, cls = '') => { const s = $('.air-status', box); s.className = `air-status ${cls}`; s.innerHTML = html; };

  let airTx = null;
  $('#btn-air').addEventListener('click', () => {
    const btn = $('#btn-air'), box = $('#air-tx');
    if (airTx) { airTx.stop(); return; }
    if (station) station.stop();
    const ac = new AC(), bytes = C.packageBytes(lastPkg), pcm = AstraModem.synth(bytes, ac.sampleRate);
    const buf = ac.createBuffer(1, pcm.length, ac.sampleRate); buf.getChannelData(0).set(pcm);
    const src = ac.createBufferSource(), an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0;
    src.buffer = buf; src.connect(an).connect(ac.destination);
    box.hidden = false; const stopDraw = waterfall($('.waterfall', box), an, ac.sampleRate);
    const secs = pcm.length / ac.sampleRate, t0 = ac.currentTime;
    const tick = setInterval(() => airStatus(box, `TRANSMITTING · ${bytes.length} bytes · ${Math.max(0, Math.ceil(secs - (ac.currentTime - t0)))} s left · keep the receiver within a few metres`, 'amber'), 250);
    airTx = { stop() { clearInterval(tick); stopDraw(); try { src.stop(); } catch { /* already ended */ } ac.close(); airTx = null; btn.textContent = '📡 Send by sound'; airStatus(box, 'Transmission stopped.'); } };
    src.onended = () => { if (airTx) { airTx.stop(); airStatus(box, `SENT · ${bytes.length} bytes in ${secs.toFixed(1)} s. No network was used.`, 'ok'); } };
    src.start(); btn.textContent = '■ Stop sending';
    log('enc', `AIR · ${bytes.length} bytes as ${Math.round(secs)} s of tones`);
  });

  let airRx = null;
  async function listen() {
    const btn = $('#btn-listen'), box = $('#air-rx'), bar = $('.air-bar i', box);
    if (airRx) { airRx.stop(); return; }
    box.hidden = false;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { airStatus(box, 'This page cannot use the microphone here. Open it at http://localhost (npm start) or over https.', 'bad'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); } // speech filters would erase the tones
    catch (e) { airStatus(box, `Microphone unavailable: ${esc(e.message)}`, 'bad'); return; }
    const ac = new AC(), mic = ac.createMediaStreamSource(stream), an = ac.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0;
    const proc = ac.createScriptProcessor(4096, 1, 1), mute = ac.createGain(); mute.gain.value = 0;
    mic.connect(an); mic.connect(proc); proc.connect(mute).connect(ac.destination);
    const stopDraw = waterfall($('.waterfall', box), an, ac.sampleRate);
    bar.style.width = '0';
    airStatus(box, 'LISTENING · waiting for a carrier tone…', 'amber');
    const rx = new AstraModem.Receiver(ac.sampleRate, (e) => {
      if (e.type === 'sync') { bar.style.width = '0'; airStatus(box, 'CARRIER FOUND · receiving…', 'amber'); }
      if (e.type === 'progress') { bar.style.width = `${(100 * e.got) / e.total}%`; airStatus(box, `RECEIVING · ${Math.round((100 * e.got) / e.total)}% · ${Math.ceil(e.secsLeft)} s left`, 'amber'); }
      if (e.type === 'error') airStatus(box, `${esc(e.message)} · still listening`, 'bad');
      if (e.type === 'done') {
        try {
          const pkg = C.packageFromBytes(e.bytes);
          $('#dec-pkg').value = C.toNumbers(pkg); $('#dec-pkg').dispatchEvent(new Event('input'));
          airStatus(box, `RECEIVED · ${e.bytes.length} bytes, CRC good${e.fixed ? `, ${e.fixed} noisy bytes repaired` : ''}. Copied below as figures. Enter the agreed sky and passphrase, then Decrypt.`, 'ok');
          log('ok', `AIR · received ${e.bytes.length} bytes`);
          airRx.stop(false);
        } catch (err) { airStatus(box, `${esc(err.message)} · still listening`, 'bad'); }
      }
    });
    proc.onaudioprocess = (ev) => rx.push(ev.inputBuffer.getChannelData(0));
    airRx = { stop(reset = true) { proc.onaudioprocess = null; stopDraw(); stream.getTracks().forEach((t) => t.stop()); ac.close(); airRx = null; btn.textContent = '📡 Listen'; if (reset) airStatus(box, 'Stopped listening.'); } };
    btn.textContent = '■ Stop listening';
    log('dec', 'AIR · listening on the microphone');
  }
  $('#btn-listen').addEventListener('click', listen);
  $$('#view-encrypt .seg button').forEach((b) => b.addEventListener('click', () => {
    if (station) station.stop();
    outFmt = b.dataset.fmt; $$('#view-encrypt .seg button').forEach((x) => x.classList.toggle('on', x === b)); showOut();
  }));
  $('#btn-encrypt').addEventListener('click', async () => {
    const btn = $('#btn-encrypt'), err = $('#enc-err');
    err.hidden = true; btn.disabled = true; btn.textContent = 'Encrypting…';
    try {
      const obs = toObs(mission), ids = [...mission.ids];
      const res = await C.encrypt({ plaintext: encPlain.value, passphrase: encSecret.value, observation: obs, constellations: ids });
      lastPkg = res.package; showOut();
      if (station) station.stop();
      if (airTx) airTx.stop();
      ['#btn-copy', '#btn-download', '#btn-transmit', '#btn-air'].forEach((s) => { $(s).disabled = false; });
      $('#btn-air').title = `Play the package as ${Math.round(AstraModem.duration(C.packageBytes(res.package).length))} s of tones; a second machine running ASTRA hears it through its microphone`;
      lastSent = { pkg: res.package, state: copyState(mission), secret: encSecret.value };
      updateDock();
      lastTrace = { kind: 'ENCRYPT', ok: true, fp: res.trace.fp, keyId: res.trace.keyId, info: res.trace.info, aad: res.trace.aad, pkg: res.package };
      showFp('#st-fp', res.trace.fp, 16);
      log('enc', `ENCRYPT · ${ids.sort().join('+')} · F ${res.trace.fp.hex.slice(0, 8)}`);
      $('#enc-result').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); // output sits below the sky
    } catch (e) {
      err.textContent = e.message; err.hidden = false;
    } finally { btn.disabled = false; btn.textContent = 'Encrypt'; }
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
  // The one explicit hand-off: package, sky and passphrase exactly as they were at encryption time.
  // Same tab on both terminals: "Transfer to Decrypt" on Encrypt, "Import from Encrypt" on Decrypt.
  let lastSent = null;
  function updateDock() {
    const dock = $('#btn-transfer');
    dock.hidden = !(lastSent && (currentView === 'encrypt' || currentView === 'decrypt'));
    dock.textContent = currentView === 'decrypt' ? '← Import from Encrypt' : 'Transfer to Decrypt →';
  }
  $('#btn-transfer').addEventListener('click', () => {
    setPackageText(C.armor(lastSent.pkg));
    Object.assign(recipient, copyState(lastSent.state)); forms.dec.sync();
    decSecret.value = lastSent.secret;
    pipe($('#dec-pipe'), DEC_STEPS()); idleResult('Imported: package, sky and passphrase. Press Decrypt.');
    log('enc', 'TRANSFER · encryption → decryption');
    go('decrypt');
  });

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
      el.innerHTML = `<span class="tag green">VALID</span> ${C.unb64(p.ct).length} B ciphertext · no sky details inside`;
      return p;
    } catch (e) { el.innerHTML = `<div class="err">${esc(e.message)}</div>`; return null; }
  }
  decPkg.addEventListener('input', summarise);
  $('#dec-file').addEventListener('change', (e) => {
    const f = e.target.files[0]; if (!f) return;
    if (f.size > 1e6) { $('#dec-summary').innerHTML = '<div class="err">File too large for an ASTRA package (limit 1 MB)</div>'; return; }
    f.text().then(setPackageText); e.target.value = '';
  });
  ['#dec-pkg', '#dec-secret'].forEach((s) => $(s).addEventListener('input', () => { if (!$('#dec-result').classList.contains('idle')) idleResult(IDLE); })); // a stale verdict must not outlive its inputs
  $('#dec-secret').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btn-decrypt').click(); });
  function idleResult(msg) { const r = $('#dec-result'); r.className = 'result idle'; r.textContent = msg; }
  const IDLE = 'Paste a package, or seal one in Encrypt and press Transfer.';
  $('#btn-clear').addEventListener('click', () => {
    setPackageText(''); Object.assign(recipient, blankState()); forms.dec.sync(); decSecret.value = '';
    pipe($('#dec-pipe'), DEC_STEPS()); idleResult(IDLE);
  });
  $('#btn-tamper').addEventListener('click', () => {
    let p; try { p = C.parsePackage(decPkg.value); } catch { return; }
    const ct = C.unb64(p.ct); const i = Math.floor(ct.length / 2); ct[i] ^= 0x04;
    const t = { ...p, ct: C.b64(ct) };
    setPackageText(decPkg.value.trim().startsWith('{') ? JSON.stringify(t, null, 2) : C.armor(t));
    log('bad', `TAMPER · flipped bit 2 of ciphertext byte ${i}`);
  });
  $('#btn-decrypt').addEventListener('click', async () => {
    const btn = $('#btn-decrypt'), res = $('#dec-result'), steps = DEC_STEPS();
    btn.disabled = true; res.className = 'result idle'; res.textContent = 'Reconstructing…';
    let p = null;
    const fail = (i, msg) => { steps[i] = { ...steps[i], state: 'fail', detail: msg }; pipe($('#dec-pipe'), steps); };
    try {
      steps[0].state = 'run'; pipe($('#dec-pipe'), steps); await sleep(100);
      try { p = C.parsePackage(decPkg.value); } catch (e) { fail(0, e.message); throw e; }
      steps[0] = { ...steps[0], state: 'done', detail: `${C.unb64(p.ct).length} B ciphertext` };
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
        res.className = 'result bad';
        res.innerHTML = `<div class="rh">✕ AUTHENTICATION FAILURE</div><p>${esc(e.message)}</p>
          <p class="small">The 128-bit GCM tag did not verify, so decryption was aborted before any plaintext was produced. ASTRA cannot tell which input was wrong; that is by design.</p>`;
        lastTrace = { kind: 'DECRYPT', ok: false, fp, keyId: e.trace.keyId, pkg: p };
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
  const DEMO_A = ['Agreed sky: Orion · Great Bear · Cassiopeia', 'Compute sky', 'Fingerprint', 'Derive key', 'Seal (AES-256-GCM)'];
  const DEMO_B = ['Receive sealed package', 'Rebuild sky from memory', 'Fingerprint', 'Derive key', 'Verify tag · open'];
  const steps = (el, labels) => { el.innerHTML = labels.map((l) => `<li>${esc(l)}<em></em></li>`).join(''); return $$('li', el); };
  const mark = (li, cls, detail) => { li.className = cls; if (detail !== undefined) $('em', li).textContent = detail; };
  const MATRIX = [
    ['None (baseline)', {}],
    ['Time +4 min', { observation: { ...DEMO.observation, utc: '1983-11-08T23:04:00Z' } }],
    ['Cassiopeia → Cygnus', { constellations: ['ORI', 'UMA', 'CYG'] }],
    ['Site moved ≈11 km', { observation: { ...DEMO.observation, lat: 52.4134, lon: 13.0901 } }],
    ['Wrong passphrase', { passphrase: 'KESTREL WALTZ UNDER ANDROMEDA' }],
    ['1 ciphertext bit flipped', { tamper: 'ct' }],
    ['Forged header (AAD)', { tamper: 'header' }],
  ];
  function renderMatrix() {
    $('#matrix-body').innerHTML = MATRIX.map(([t]) => `<tr><td>${esc(t)}</td><td class="fpmini">—</td><td class="res wait">·</td></tr>`).join('');
  }
  renderMatrix();
  steps($('#steps-a'), DEMO_A); steps($('#steps-b'), DEMO_B);
  let demoPkg = null;
  $('#btn-demo').addEventListener('click', async () => {
    const btn = $('#btn-demo'); btn.disabled = true; btn.textContent = 'Running…';
    $('#demo-reveal').hidden = true; renderMatrix();
    const la = steps($('#steps-a'), DEMO_A), lb = steps($('#steps-b'), DEMO_B);
    const dot = $('#transit-dot'); dot.classList.remove('go'); $('#transit-label').textContent = 'AWAITING DISPATCH';
    const { observation: obs, constellations: ids, passphrase, plaintext } = DEMO;
    try {
      mark(la[0], 'done'); await sleep(250);
      mark(la[1], 'run'); const fp = await FP.fingerprint(obs, ids); await sleep(300);
      mark(la[1], 'done', `LST ${fmtHMS(fp.sky.lst).slice(0, 7)}`);
      mark(la[2], 'done', `${fp.hex.slice(0, 16)}…`); await sleep(250);
      mark(la[3], 'run');
      const enc = await C.encrypt({ plaintext, passphrase, observation: obs, constellations: ids });
      demoPkg = enc.package;
      mark(la[3], 'done', `key ${enc.trace.keyId.slice(0, 8)}`);
      mark(la[4], 'done', `${enc.trace.ctBytes} bytes`);
      log('enc', `DEMO · Agent A sealed dispatch · F ${fp.hex.slice(0, 8)}`);
      $('#transit-label').textContent = 'SEALED · IN TRANSIT';
      void dot.offsetWidth; dot.classList.add('go'); await sleep(1450);
      mark(lb[0], 'done'); await sleep(250);
      mark(lb[1], 'run'); const fp2 = await FP.fingerprint({ ...obs }, [...ids].reverse()); await sleep(300);
      mark(lb[1], 'done', `LST ${fmtHMS(fp2.sky.lst).slice(0, 7)}`);
      mark(lb[2], fp2.hex === fp.hex ? 'done' : 'fail', `${fp2.hex.slice(0, 16)}… ${fp2.hex === fp.hex ? '✓ match' : '✕'}`);
      mark(lb[3], 'run');
      const dec = await C.decrypt({ package: C.armor(demoPkg), passphrase, observation: obs, constellations: ids });
      mark(lb[3], 'done', `key ${dec.trace.keyId.slice(0, 8)} ${dec.trace.keyId === enc.trace.keyId ? '✓' : ''}`);
      mark(lb[4], 'done');
      $('#demo-reveal').hidden = false; typewrite($('#demo-plain'), dec.plaintext);
      log('ok', 'DEMO · Agent B decrypted dispatch');
      lastTrace = { kind: 'DECRYPT', ok: true, fp: dec.trace.fp, keyId: dec.trace.keyId, info: dec.trace.info, aad: dec.trace.aad, pkg: demoPkg };
      showFp('#st-fp', dec.trace.fp, 16);
      await sleep(600);
      await runMatrix(fp.hex);
    } catch (e) {
      log('bad', `DEMO error: ${e.message}`);
    } finally { btn.disabled = false; btn.textContent = '▶ Run again'; }
  });
  async function runMatrix(baseHex) {
    const rows = $$('#matrix-body tr');
    for (let i = 0; i < MATRIX.length; i++) {
      const [, over] = MATRIX[i], tr = rows[i];
      tr.classList.add('run'); tr.cells[2].textContent = '…';
      let pkg = demoPkg;
      if (over.tamper === 'ct') { const ct = C.unb64(pkg.ct); ct[7] ^= 0x01; pkg = { ...pkg, ct: C.b64(ct) }; }
      if (over.tamper === 'header') pkg = { ...pkg, alg: { ...pkg.alg, iter: pkg.alg.iter + 1 } }; // authenticated header field edited
      const args = { package: pkg, passphrase: over.passphrase || DEMO.passphrase, observation: over.observation || DEMO.observation, constellations: over.constellations || DEMO.constellations };
      const fp = await FP.fingerprint(args.observation, args.constellations);
      tr.cells[1].className = `fpmini ${fp.hex === baseHex ? 'same' : 'diff'}`;
      tr.cells[1].textContent = `${fp.hex.slice(0, 8)} ${fp.hex === baseHex ? '=' : '≠'}`;
      try {
        await C.decrypt(args);
        tr.cells[2].className = 'res ok'; tr.cells[2].textContent = '✓ OPENED';
      } catch (e) {
        tr.cells[2].className = 'res bad'; tr.cells[2].textContent = e.code === 'AUTH' ? '✕ REJECTED' : `✕ ${e.code}`;
      }
      tr.classList.remove('run');
      log(i ? 'bad' : 'ok', `MATRIX · ${MATRIX[i][0]} · ${tr.cells[2].textContent}`);
    }
  }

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
      <article class="panel"><div class="panel-h"><h2>4 · Canonical features per constellation</h2></div>
        ${fp.parts.map((p) => `<details class="feat"><summary><b style="color:${colorOf(p.id)}">${p.id}</b> ${p.lines.length} lines → <code>${p.hex.slice(0, 24)}…</code></summary><pre class="canonical">${esc(p.canonical)}</pre></details>`).join('')}</article>
      <article class="panel"><div class="panel-h"><h2>5 · Composite record → F</h2></div><pre class="canonical">${esc(fp.composite)}</pre><div class="panel-h sub"><h2>Fingerprint F</h2></div><div class="fp-block">${groupHex(fp.hex)}</div></article>
      <article class="panel"><div class="panel-h"><h2>6 · Key derivation</h2></div><div class="kvlist">
        <div><span>Stretch</span><b>PBKDF2-HMAC-SHA256 · ${pkg ? pkg.alg.iter.toLocaleString('en') : C.DEFAULT_ITER.toLocaleString('en')} iter · 32 B</b></div>
        <div><span>Salt (16 B, random)</span><b>${pkg ? esc(pkg.salt) : '— (per message)'}</b></div>
        <div><span>Extract + expand</span><b>HKDF-SHA256, IKM = S ‖ F</b></div>
        <div><span>HKDF info</span><b>${esc(t.info || `ASTRA/2|AES-256-GCM|${fp.ids.join(',')}`)}</b></div>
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

  /* ---------- celestial navigation: position from measured star altitudes ---------- */
  const ALL_STARS = CONSTELLATIONS.flatMap((c) => c.stars.map((s) => ({ ...s, con: c.id }))).sort((a, b) => a.mag - b.mag);
  const starByKey = Object.fromEntries(ALL_STARS.map((s) => [s.key, s]));
  const kmBetween = (a, b) => A.separation(a.lon, a.lat, b.lon, b.lat) * 111.19;
  const fmtLat = (v) => `${Math.abs(v).toFixed(3)}° ${v < 0 ? 'S' : 'N'}`, fmtLon = (v) => `${Math.abs(v).toFixed(3)}° ${v < 0 ? 'W' : 'E'}`;
  let nav = { fix: null, sights: null, truth: null, zoom: true };
  $('#nav-rows').innerHTML = [0, 1, 2].map((k) => `<div class="navrow">
      <div><label class="f" for="nav-star-${k}">Star ${k + 1}${k === 2 ? ' (optional)' : ''}</label>
        <select id="nav-star-${k}"><option value="">${k === 2 ? '— none —' : 'Choose a star'}</option>${ALL_STARS.map((s) => `<option value="${s.key}">${esc(s.name)} · ${esc(s.bayer)} · mag ${s.mag.toFixed(1)}</option>`).join('')}</select></div>
      <div><label class="f" for="nav-alt-${k}">Altitude °</label><input type="number" id="nav-alt-${k}" step="0.1" min="-1" max="90"></div></div>`).join('');
  $('#nav-site').innerHTML = SITES.map(([n], i) => `<option value="${i}">${esc(n)}</option>`).join('');
  $('#nav-practice').addEventListener('click', () => { $('#nav-practice-box').hidden = !$('#nav-practice-box').hidden; });
  const navJd = () => {
    const d = $('#nav-date').value, t = $('#nav-time').value;
    if (!d || !t) throw new Error('Enter the UTC date and time of the sightings');
    return A.normalizeObservation({ utc: `${d}T${t.length === 5 ? t + ':00' : t}Z`, lat: 0, lon: 0 }).jd;
  };
  $('#nav-sim').addEventListener('click', () => {
    if (!$('#nav-date').value) { $('#nav-date').value = DEMO.observation.utc.slice(0, 10); $('#nav-time').value = DEMO.observation.utc.slice(11, 19); }
    const [, lat, lon] = SITES[$('#nav-site').value], jd = navJd(), prec = A.precessor(jd), lst = A.norm360(A.gmstDeg(jd) + lon);
    const seen = ALL_STARS.map((s) => { const p = prec(s.ra, s.dec); return { s, ...A.altAz(lst - p.ra, p.dec, lat) }; }).filter((x) => x.alt > 15 && x.alt < 75);
    const pick = []; // brightest stars, spread round the sky so the circles cross cleanly
    for (const x of seen) if (pick.length < 3 && pick.every((p) => Math.abs(((x.az - p.az + 540) % 360) - 180) > 50)) pick.push(x);
    if (pick.length < 2) { $('#nav-err').textContent = 'Too few catalogue stars well placed from that site at that time; try another time.'; $('#nav-err').hidden = false; return; }
    [0, 1, 2].forEach((k) => {
      const x = pick[k];
      $(`#nav-star-${k}`).value = x ? x.s.key : '';
      $(`#nav-alt-${k}`).value = x ? ($('#nav-refr').checked ? A.refract(x.alt) : x.alt).toFixed(1) : ''; // a sextant reads to about 0.1°
    });
    nav.truth = { name: SITES[$('#nav-site').value][0], lat, lon };
    $('#nav-err').hidden = true;
  });
  $('#nav-fix').addEventListener('click', () => {
    const err = $('#nav-err'); err.hidden = true;
    try {
      const jd = navJd();
      const sights = [0, 1, 2].map((k) => ({ s: starByKey[$(`#nav-star-${k}`).value], alt: parseFloat($(`#nav-alt-${k}`).value) }))
        .filter((x) => x.s && Number.isFinite(x.alt)).map((x) => ({ ra: x.s.ra, dec: x.s.dec, alt: x.alt, name: x.s.name }));
      if (sights.length < 2) throw new Error('Choose at least two stars and enter their altitudes');
      if (new Set(sights.map((x) => x.name)).size < sights.length) throw new Error('Use different stars for each sighting');
      const fix = A.celestialFix(jd, sights, $('#nav-refr').checked);
      nav = { ...nav, fix, sights, jd, zoom: true };
      renderNavResult(); drawNavMap();
      log('ok', `FIX · ${fmtLat(fix[0].lat)} ${fmtLon(fix[0].lon)} from ${sights.length} stars`);
    } catch (e) { err.textContent = e.message; err.hidden = false; }
  });
  function nearestSite(p) {
    return SITES.map(([name, lat, lon]) => ({ name, km: kmBetween(p, { lat, lon }) })).sort((a, b) => a.km - b.km)[0];
  }
  function renderNavResult() {
    const { fix, sights, truth } = nav, r = $('#nav-result');
    const single = sights.length >= 3 || fix.length < 2 || fix[1].rms > 5 * fix[0].rms + 0.05;
    const line = (c, i) => {
      const near = nearestSite(c);
      return `<div class="fixline"><b>${single ? 'Fix' : `Position ${'AB'[i]}`}</b> ${fmtLat(c.lat)} · ${fmtLon(c.lon)} <span class="muted">· residual ${(c.rms * 60).toFixed(1)}′ · ${near.km < 300 ? `${near.km.toFixed(near.km < 10 ? 1 : 0)} km from ${esc(near.name)}` : 'far from any listed site'}</span></div>`;
    };
    const shown = single ? fix.slice(0, 1) : fix;
    const err = truth ? Math.min(...shown.map((c) => kmBetween(c, truth))) : null;
    r.className = 'result ok';
    r.innerHTML = `<div class="rh">${single ? 'POSITION FIXED' : 'TWO POSSIBLE POSITIONS'}</div>${shown.map(line).join('')}
      ${single ? '' : '<p class="small">Two circles cross twice. Add a third star, or take the one that matches where you roughly think you are.</p>'}
      ${fix[0].cut < 15 ? `<p class="small warn">Weak cut: the star bearings differ by only ${fix[0].cut.toFixed(0)}°, so the circles nearly touch and a 0.1° reading error can move the fix by tens of km. Choose stars about 90° apart in azimuth.</p>` : ''}
      ${err !== null ? `<p class="small">Practice check: true site ${esc(truth.name)}, error <b>${err.toFixed(err < 10 ? 2 : 0)} km</b> (altitudes rounded to 0.1°, like a sextant reading).</p>` : ''}`;
    $('#nav-tag').textContent = `${sights.length} STARS · ${single ? 'UNIQUE' : 'AMBIGUOUS'}`;
  }
  // Circle of position: centred where the star is overhead, radius = its zenith distance.
  function circleOfPosition(jd, s, refraction) {
    const p = A.precessor(jd)(s.ra, s.dec), gpLat = p.dec * D2R, gpLon = (p.ra - A.gmstDeg(jd)) * D2R;
    const trueAlt = refraction ? s.alt - (A.refract(s.alt) - s.alt) : s.alt, z = (90 - trueAlt) * D2R, pts = [];
    for (let b = 0; b <= 360; b += 2) {
      const br = b * D2R, lat = Math.asin(Math.sin(gpLat) * Math.cos(z) + Math.cos(gpLat) * Math.sin(z) * Math.cos(br));
      const lon = gpLon + Math.atan2(Math.sin(br) * Math.sin(z) * Math.cos(gpLat), Math.cos(z) - Math.sin(gpLat) * Math.sin(lat));
      pts.push([lat / D2R, ((lon / D2R + 540) % 360) - 180]);
    }
    return pts;
  }
  function drawNavMap() {
    const cv = $('#nav-map'), dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = W / 2;
    if (!W) return;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.height = `${H}px`;
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const best = nav.fix && nav.fix[0], zoom = best && nav.zoom;
    const v = zoom ? { lon0: best.lon - 20, lon1: best.lon + 20, lat0: Math.max(-90, best.lat - 10), lat1: Math.min(90, best.lat + 10) } : { lon0: -180, lon1: 180, lat0: -90, lat1: 90 };
    const X = (lon) => ((lon - v.lon0) / (v.lon1 - v.lon0)) * W, Y = (lat) => ((v.lat1 - lat) / (v.lat1 - v.lat0)) * H;
    g.fillStyle = '#070b12'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(143,184,222,.12)'; g.lineWidth = 1; g.font = '10px ' + getComputedStyle(document.body).getPropertyValue('--mono'); g.fillStyle = 'rgba(143,184,222,.45)';
    const stepG = zoom ? 5 : 30;
    for (let lon = Math.ceil(v.lon0 / stepG) * stepG; lon <= v.lon1; lon += stepG) { g.beginPath(); g.moveTo(X(lon), 0); g.lineTo(X(lon), H); g.stroke(); g.fillText(`${lon}°`, X(lon) + 3, H - 4); }
    for (let lat = Math.ceil(v.lat0 / stepG) * stepG; lat <= v.lat1; lat += stepG) { g.beginPath(); g.moveTo(0, Y(lat)); g.lineTo(W, Y(lat)); g.stroke(); g.fillText(`${lat}°`, 3, Y(lat) - 3); }
    g.fillStyle = 'rgba(201,210,224,.5)';
    SITES.forEach(([name, lat, lon]) => { g.beginPath(); g.arc(X(lon), Y(lat), 2.2, 0, 2 * Math.PI); g.fill(); if (zoom) g.fillText(name.split(',')[0], X(lon) + 5, Y(lat) + 3); });
    if (nav.sights) nav.sights.forEach((s, i) => {
      g.strokeStyle = COLORS[i + 1]; g.lineWidth = 1.5; g.beginPath(); let prev = null;
      for (const [lat, lon] of circleOfPosition(nav.jd, s, $('#nav-refr').checked)) {
        const x = X(lon), y = Y(lat);
        if (prev && Math.abs(x - prev) < W / 2) g.lineTo(x, y); else g.moveTo(x, y);
        prev = x;
      }
      g.stroke(); g.fillStyle = COLORS[i + 1]; g.fillText(s.name, 8, 14 + i * 13);
    });
    if (nav.fix) nav.fix.forEach((c, i) => {
      const x = X(c.lon), y = Y(c.lat);
      g.strokeStyle = i ? 'rgba(232,163,61,.6)' : '#e8a33d'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); g.stroke();
      g.beginPath(); g.arc(x, y, 6, 0, 2 * Math.PI); g.stroke();
    });
    if (nav.truth && zoom) { g.strokeStyle = '#6fbf8e'; g.beginPath(); g.arc(X(nav.truth.lon), Y(nav.truth.lat), 10, 0, 2 * Math.PI); g.stroke(); }
    if (best) { g.fillStyle = 'rgba(143,184,222,.6)'; g.fillText(zoom ? 'click: world view' : 'click: zoom to fix', W - 110, 14); }
  }
  $('#nav-map').addEventListener('click', () => { if (nav.fix) { nav.zoom = !nav.zoom; drawNavMap(); } });
  window.addEventListener('resize', () => { if (currentView === 'navigate') drawNavMap(); });

  /* ---------- missions ---------- */
  let missionsRendered = false;
  function renderMissions() {
    if (missionsRendered) return; missionsRendered = true;
    const done = doneSet();
    $('#missions').innerHTML = MISSIONS.map((m, i) => `<article class="panel mission">
        <canvas data-m="${i}"></canvas>
        <div class="era">${esc(m.era)}</div><h3>${esc(m.codename)}</h3>
        <div class="row" style="gap:6px"><span class="tag green" data-done="${esc(m.id)}" ${done.has(m.id) ? '' : 'hidden'}>✓ COMPLETED</span><span class="tag">FICTIONAL</span></div>
        <p class="brief">${esc(m.briefing)}</p>
        <div class="meta"><div>FROM <b>${esc(m.from)}</b></div><div>TO <b>${esc(m.to)}</b></div><div>SITE <b>${esc(m.site)}</b></div></div>
        <div class="row gap">
          <button class="btn small primary" data-enter="${i}" aria-label="Enter ${esc(m.codename)}">Enter mission →</button>
        </div></article>`).join('') + `<article class="panel mission"><div class="era">Your operation</div><h3>COMPOSE A DISPATCH</h3>
        <p class="brief">Choose any historical date (years 1–9999) and site, then seal your own fictional dispatch. The package never carries the sky, so give your recipient the sky together with the passphrase.</p>
        <div class="row gap"><button class="btn small primary" id="btn-compose">Open Encryption Terminal with template</button></div></article>`;
    $$('#missions canvas').forEach((cv) => {
      const m = MISSIONS[cv.dataset.m];
      drawSky(cv, A.observe(A.normalizeObservation(m.observation), CONSTELLATIONS), { selected: new Set(m.constellations), compact: true, onlySelected: true, color: true });
    });
    $('#missions').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.enter) enterMission(Number(b.dataset.enter));
      if (b.id === 'btn-compose') { go('encrypt'); $('#btn-template').click(); }
    });
  }

  /* ---------- field assignment: you are the courier ---------- */
  const DONE_KEY = 'astra.missions.done';
  function doneSet() { try { return new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]')); } catch { return new Set(); } }
  function markDone(id) {
    try { localStorage.setItem(DONE_KEY, JSON.stringify([...doneSet().add(id)])); } catch { /* storage disabled: progress just isn't kept */ }
    const tag = $(`#missions [data-done="${id}"]`); if (tag) tag.hidden = false;
  }
  const ITEMS = [
    ['pkg', 'Encrypted package', 'The ciphertext block you produce in step 2.'],
    ['plain', 'Original dispatch', 'The plain-text message you were handed.'],
    ['pass', 'Passphrase', 'The shared secret from your orders.'],
    ['sky', 'Sky details', 'Constellations, date, time, place and refraction setting.'],
  ];
  // Where each courier's route is searched (fictional scenarios, real places).
  const CHECKPOINTS = {
    ASTROLABE: 'Checkpoint Charlie', NIGHTFERRY: 'the PVDE police post at Cais do Sodré', SWANSONG: 'a militia roadblock on the Malecón',
    SOUTHERNCROSS: 'the gate at Honeysuckle Creek tracking station', NORTHERNLANTERN: 'the security cordon round Höfði House',
  };
  const checkpointOf = (m) => CHECKPOINTS[m.id] || 'a checkpoint';
  const redact = (html) => `<span class="redact" aria-hidden="true">${html}</span>`; // hidden from screen readers too until accepted
  let job = null; // { m, sky, form, pkg, used: { obs, ids, pass } }
  function enterMission(i) {
    const m = MISSIONS[i], o = m.observation;
    job = { m, sky: blankState(), pkg: null, used: null };
    $('#assignment').innerHTML = `
      <div class="mhead">
        <button class="link" data-goto="missions">← All missions</button>
        <div class="era">${esc(m.era)}</div><h2 class="mtitle">${esc(m.codename)}</h2>
        <ol class="mstepper">${['Orders', 'Encrypt', 'Pack', 'Deliver'].map((t, k) => `<li data-s="${k + 1}" class="${k ? '' : 'on'}"><span>${k + 1}</span>${t}</li>`).join('')}</ol>
      </div>
      <div class="grid mgrid">
        <article class="panel orders dossier" id="ms-orders">
          <div class="stamp top">TOP SECRET</div><div class="stamp eyes">EYES ONLY · ${esc(m.to.split(' ')[0])}</div>
          <div class="fileno">FILE ${esc(m.id)}/${esc(m.observation.utc.slice(0, 4))} · COPY 1 OF 1 · FICTIONAL EXERCISE</div>
          <div class="panel-h"><h2>Courier orders</h2></div>
          <p class="role">You are the courier. <b>${esc(m.from)}</b> hands you a dispatch for <b>${esc(m.to)}</b>. Encrypt it, then carry to ${esc(m.to)} <b>only what they need</b> to read it. Your route crosses ${esc(checkpointOf(m))}.</p>
          <p class="brief">${esc(m.briefing)}</p>
          <div class="panel-h sub"><h2>Dispatch</h2></div>
          <pre class="dispatch">${esc(m.plaintext)}</pre>
          <div class="panel-h sub"><h2>Agreed in advance by ${esc(m.from.split(' ')[0])} and ${esc(m.to.split(' ')[0])}</h2></div>
          <dl class="kv">
            <dt>Constellations</dt><dd>${redact(m.constellations.map((id) => esc(BY_ID[id].name)).join(', '))}</dd>
            <dt>Date and time</dt><dd>${redact(`${esc(o.utc.slice(0, 10))} · ${esc(o.utc.slice(11, 19))} UTC`)}</dd>
            <dt>Place</dt><dd>${esc(m.site)} · ${redact(`${o.lat}, ${o.lon}`)}</dd>
            <dt>Refraction</dt><dd>${redact(o.refraction ? 'on' : 'off')}</dd>
            <dt>Passphrase</dt><dd>${redact(`<code>${esc(m.passphrase)}</code>`)}</dd>
          </dl>
        </article>
        <div class="stack">
          <article class="panel mstep" id="ms-1">
            <div class="panel-h"><h2>1 · Orders</h2></div>
            <p class="small">Read your orders. The key material is redacted until you accept. ${esc(m.to)} already knows the sky and the passphrase; they were agreed in person, long before today.</p>
            <div class="row gap"><button class="btn primary" id="ms-accept">Accept assignment</button></div>
          </article>
          <article class="panel mstep" id="ms-2" hidden>
            <div class="panel-h"><h2>2 · Encrypt the dispatch</h2></div>
            <p class="small muted">Set the sky and passphrase exactly as in your orders. Get one wrong and ${esc(m.to)} cannot open it.</p>
            <div class="mencgrid"><div id="form-courier"></div><canvas class="msky" id="ms-sky" aria-label="Preview of the sky you entered"></canvas></div>
            <button class="link small" id="ms-fill" type="button">Fill sky from orders</button>
            <label class="f" for="ms-pass">Passphrase</label>
            <div class="secret"><input type="password" id="ms-pass" autocomplete="off"><button class="btn small" data-reveal="ms-pass">show</button></div>
            <div class="row gap"><button class="btn primary" id="ms-encrypt">Encrypt dispatch</button></div>
            <div class="err" id="ms-err" hidden></div>
            <pre class="out" id="ms-out" hidden></pre>
          </article>
          <article class="panel mstep" id="ms-3" hidden>
            <div class="panel-h"><h2>3 · Pack your satchel</h2></div>
            <p class="small muted">Tick what you carry to ${esc(m.to)}. Anything in the satchel can be found at the checkpoint.</p>
            <div class="satchel">${ITEMS.map(([k, t, d]) => `<label class="item"><input type="checkbox" value="${k}"><span><b>${t}</b><em>${d}</em></span></label>`).join('')}</div>
            <div class="row gap"><button class="btn primary" id="ms-go">Set off →</button></div>
          </article>
          <article class="panel mstep" id="ms-4" hidden>
            <div class="panel-h"><h2>4 · Delivery</h2></div>
            <ol class="journey" id="ms-journey"></ol>
            <div id="ms-verdict" role="status" aria-live="polite"></div>
            <div class="row gap"><button class="btn small" id="ms-retry">Try again</button><button class="btn small" data-goto="missions">All missions</button></div>
          </article>
        </div>
      </div>`;
    const drawPreview = () => {
      const cv = $('#ms-sky'); let s = null;
      try { s = currentSky(job.sky); } catch { /* incomplete entry */ }
      if (s) drawSky(cv, s, { selected: job.sky.ids, compact: true, color: true }); else cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
    };
    job.form = paramForm($('#form-courier'), job.sky, () => { job.form.sync(); drawPreview(); });
    const reveal = (n) => {
      $$('.mstepper li').forEach((li) => li.classList.toggle('on', Number(li.dataset.s) <= n));
      for (let k = n + 1; k <= 4; k++) $(`#ms-${k}`).hidden = true;
      $(`#ms-${n}`).hidden = false; $(`#ms-${n}`).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    };
    $('#ms-accept').addEventListener('click', () => { $('#ms-orders').classList.add('declassified'); $$('#ms-orders .redact').forEach((r) => r.removeAttribute('aria-hidden')); reveal(2); drawPreview(); });
    $('#ms-fill').addEventListener('click', () => { Object.assign(job.sky, stateFrom(m.observation, m.constellations)); job.form.sync(); drawPreview(); }); // passphrase stays manual
    $('#ms-encrypt').addEventListener('click', async () => {
      const btn = $('#ms-encrypt'), err = $('#ms-err');
      err.hidden = true; btn.disabled = true; btn.textContent = 'Encrypting…';
      try {
        const pass = $('#ms-pass').value;
        const res = await C.encrypt({ plaintext: m.plaintext, passphrase: pass, observation: toObs(job.sky), constellations: [...job.sky.ids] });
        job.pkg = res.package; job.used = { obs: res.trace.fp.obs, ids: res.trace.fp.ids, pass };
        $('#ms-out').textContent = C.armor(res.package); $('#ms-out').hidden = false;
        $$('.satchel input').forEach((x) => { x.checked = false; });
        log('enc', `MISSION ${m.codename} · dispatch encrypted`);
        reveal(3);
      } catch (e) { err.textContent = e.message; err.hidden = false; } finally { btn.disabled = false; btn.textContent = 'Encrypt dispatch'; }
    });
    $('#ms-go').addEventListener('click', () => deliver(reveal));
    $('#ms-retry').addEventListener('click', () => { $('#ms-out').hidden = true; reveal(2); }); // keep what was typed
    go('mission');
  }

  // Where the courier's encryption differs from what the recipient agreed (training feedback only).
  function keyMismatch(m, used) {
    const want = A.normalizeObservation(m.observation), out = [];
    if (used.obs.utc !== want.utc) out.push('date or time');
    if (used.obs.lat !== want.lat || used.obs.lon !== want.lon) out.push('place');
    if (used.obs.refraction !== want.refraction) out.push('refraction setting');
    if (used.ids.join() !== FP.canonicalIds(m.constellations).join()) out.push('constellations');
    if (C.normalizePassphrase(used.pass) !== C.normalizePassphrase(m.passphrase)) out.push('passphrase');
    return out;
  }

  async function deliver(reveal) {
    const { m } = job, cp = checkpointOf(m).replace(/^./, (c) => c.toUpperCase()), J = $('#ms-journey'), V = $('#ms-verdict'), btn = $('#ms-go');
    const carry = Object.fromEntries(ITEMS.map(([k]) => [k, $(`.satchel input[value="${k}"]`).checked]));
    const names = ITEMS.filter(([k]) => carry[k]).map(([, t]) => t.toLowerCase());
    const extras = [carry.plain && 'the original dispatch', carry.pass && 'the passphrase', carry.sky && 'the sky details'].filter(Boolean);
    btn.disabled = true; reveal(4); J.innerHTML = ''; V.innerHTML = '';
    const step = async (cls, html) => { J.insertAdjacentHTML('beforeend', `<li class="${cls}">${html}</li>`); await sleep(700); };

    await step('', `You leave ${esc(m.site)} carrying ${names.length ? esc(names.join(', ')) : 'an empty satchel'}.`);
    // The checkpoint copies everything; real crypto decides what that gets them.
    let compromised = false;
    if (carry.plain) { compromised = true; await step('bad', `${esc(cp)}: your satchel is searched. The guards read the original dispatch in plain text.`); }
    else if (carry.pkg && carry.pass && carry.sky) {
      await C.decrypt({ package: job.pkg, passphrase: job.used.pass, observation: job.used.obs, constellations: job.used.ids });
      compromised = true; await step('bad', `${esc(cp)}: your satchel is searched. With the package, passphrase and sky all together, the guards rebuild the key and decrypt the dispatch.`);
    } else if (carry.pkg) {
      await step(extras.length ? 'warn' : 'ok', `${esc(cp)}: your satchel is searched. The guards copy the ciphertext but cannot read it; the key needs the passphrase <i>and</i> the exact sky.${extras.length ? ` They also copy ${esc(extras.join(' and '))}.` : ''}`);
    } else await step(extras.length ? 'warn' : '', `${esc(cp)}: your satchel is searched.${extras.length ? ` The guards copy ${esc(extras.join(' and '))}.` : ' There is nothing to find.'}`);

    let plaintext = null, mismatch = [];
    if (!carry.pkg) await step('bad', `${esc(m.to)} receives no encrypted package, so there is nothing to decrypt.`);
    else {
      try {
        plaintext = (await C.decrypt({ package: job.pkg, passphrase: m.passphrase, observation: m.observation, constellations: m.constellations })).plaintext;
        await step('ok', `${esc(m.to)} rebuilds the agreed sky from memory, derives the key and opens the dispatch.`);
      } catch {
        mismatch = keyMismatch(m, job.used);
        await step('bad', `${esc(m.to)} rebuilds the agreed sky, but the GCM tag fails: your key does not match theirs.`);
      }
    }

    let ok = false, title, body;
    if (compromised) { title = 'MISSION FAILED · DISPATCH COMPROMISED'; body = `You carried ${esc(extras.join(' and '))}. The ciphertext is safe to carry only because the key never travels with it.`; }
    else if (!carry.pkg) { title = 'MISSION FAILED · NOTHING DELIVERED'; body = 'The encrypted package is the one thing that has to travel.'; }
    else if (plaintext === null) { title = 'MISSION FAILED · RECIPIENT CANNOT DECRYPT'; body = `You encrypted with a different ${esc(mismatch.join(', ') || 'key')} than the one agreed. Re-encrypt using exactly the values in your orders.${extras.length ? ` Worse, the guards also copied ${esc(extras.join(' and '))}: that secret is burned.` : ''}`; }
    else if (extras.length) { title = 'DELIVERED · BUT A SECRET IS BURNED'; body = `${esc(m.to)} read the dispatch, but the enemy now holds ${esc(extras.join(' and '))}. ${esc(m.to)} already knew it, so it never needed to travel, and every future dispatch on this key is at risk.`; }
    else { ok = true; title = 'MISSION COMPLETE'; body = 'You carried only the ciphertext. The guards copied it and learned nothing; the recipient rebuilt the key from the sky and passphrase agreed in advance.'; }
    V.innerHTML = `<div class="result ${ok ? 'ok' : 'bad'}"><div class="rh">${title}</div><p>${body}</p>${plaintext !== null ? `<pre>${esc(plaintext)}</pre>` : ''}</div>`;
    log(ok ? 'ok' : 'bad', `MISSION ${m.codename} · ${title}`);
    if (ok) markDone(m.id);
    btn.disabled = false; V.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* ---------- boot ---------- */
  forms.enc = paramForm($('#form-enc'), mission, missionChanged);
  forms.dec = paramForm($('#form-dec'), recipient, () => forms.dec.sync());
  idleResult(IDLE);
  const nStars = CONSTELLATIONS.reduce((n, c) => n + c.stars.length, 0);
  $('#rail-cat').textContent = `${CONSTELLATIONS.length} CONST · ${nStars} STARS`;
  missionChanged();
  setInterval(() => { $('#utc-clock').textContent = new Date().toISOString().slice(11, 19); }, 1000);
  $('#utc-clock').textContent = new Date().toISOString().slice(11, 19);

  const sys = (rows) => { $('#sys-status').innerHTML = rows.map(([k, v, c]) => `<div><span>${k}</span><b class="${c || ''}">${v}</b></div>`).join(''); };
  const hasCrypto = !!(window.crypto && crypto.subtle);
  const baseRows = [['Catalogue', `${nStars} stars · Hipparcos J2000`], ['Constellations', `${CONSTELLATIONS.length} bundled locally`], ['Network calls', '0 · CSP: local files only', 'ok'], ['Crypto provider', hasCrypto ? 'WebCrypto (native)' : 'unavailable', hasCrypto ? 'ok' : 'bad']];
  sys([...baseRows, ['Golden-vector self-test', 'running…']]);
  (async () => { // known-answer test: a package generated by Node.js must open here, with an identical fingerprint
    try {
      const fp = await FP.fingerprint(DEMO.observation, DEMO.constellations);
      const out = await C.decrypt({ package: DEMO.package, passphrase: DEMO.passphrase, observation: DEMO.observation, constellations: DEMO.constellations });
      let match = 0; // every mission plus 200 random skies, fingerprinted by Node.js at build time
      const known = [...MISSIONS, ...(window.AstraVectors || [])];
      for (const v of known) if ((await FP.fingerprint(v.observation, v.constellations)).hex === v.fingerprint) match++;
      const ok = fp.hex === DEMO.fingerprint && out.plaintext === DEMO.plaintext && match === known.length;
      const engine = (navigator.userAgent.match(/(Firefox|Edg|Chrome|Safari)\/[\d.]+/) || ['this browser'])[0];
      $('#pill-selftest').innerHTML = `<i class="dot ${ok ? 'ok' : 'bad'}"></i>SELF-TEST ${ok ? 'PASS' : 'FAIL'}`;
      $('#st-self').innerHTML = ok ? `<span class="ok">PASS</span> ${known.length} skies match` : '<span class="bad">FAIL</span>';
      sys([...baseRows, ['Known-answer self-test', `${ok ? 'PASS' : 'FAIL'} · ${match}/${known.length} fingerprints Node.js ≡ ${esc(engine)}`, ok ? 'ok' : 'bad'], ['Fingerprint algorithm', FP.VERSION]]);
    } catch (e) {
      $('#pill-selftest').innerHTML = '<i class="dot bad"></i>SELF-TEST FAIL';
      $('#st-self').innerHTML = '<span class="bad">FAIL</span>';
      sys([...baseRows, ['Golden-vector self-test', `FAIL · ${esc(e.message)}`, 'bad']]);
    }
  })();
})();
