# ASTRA: Astronomical Temporal Reconstruction & Authentication

*SpyHack 2026 · Intelligence & Cryptography · experimental prototype*

ASTRA is an offline encryption terminal. Two people can exchange a message by agreeing on two things in advance: **a shared secret** and **a sky**. The sky means one or more constellations, seen from one place at one moment. ASTRA computes where every star of those constellations stood. It reduces that geometry to a deterministic SHA-256 *astronomical fingerprint*, combines the fingerprint with the stretched passphrase in HKDF, and seals the message with AES-256-GCM. The recipient recomputes the same sky independently and opens the message. A wrong time, place, constellation or secret, or any tampering with the package, gives one indistinguishable authentication failure.

> All scenarios are fictional. ASTRA does not claim that the sky provides secrecy (it does not; see [Security](#security-honestly)), and it is not "military-grade" anything.

---

## Quick start

No dependencies, no build step, no network.

```powershell
npm start          # serves the app at http://127.0.0.1:8765 (python -m http.server)
npm test           # 35 automated tests (Node.js ≥ 20)
```

You can also open `index.html` directly from disk. Every script is a classic local file, and WebCrypto runs in `file://` contexts in Chromium and Firefox. If your browser refuses, use `npm start`.

The **Intelligence Dashboard** opens with the demonstration ready. Press **▶ Run demonstration**.

## What is in the box

| Section | What it does |
|---|---|
| 01 Intelligence Dashboard | Live Agent A → Agent B demo (Operation Astrolabe), then a 7-trial **failure matrix**, a status strip (sky, fingerprint, operations, self-test), and a folded activity log and system status |
| 02 Observe & Encrypt | One form drives everything. Pick constellations, date/time/zone and site, and the zenith-centred sky plot (11 constellations, 80 stars) and fingerprint update live. Also: hover/click star readout, time scrubber with animation, **snapshot comparison** (ghost overlay, star-bin and fingerprint-bit diff), and a folded **temporal reconstruction** strip (T₀, +2 h, +1 day, +3 months, +1 year, ±1000 years). Beside it, **real sky photographs** of each selected constellation, turned to how it looks at that moment and place (zenith up), with optional figure lines, and greyed when below the horizon. Then message (with template), passphrase, Encrypt, armored, JSON or **NUMBERS** output (no sky inside), a **📡 Send by sound** button that plays the package as tones for a second machine to hear (live spectrogram), a **▶ Transmit** button that reads the five-figure groups aloud like a shortwave numbers station (Web Audio interval signal + the browser's local speech voice), copy, `.astra` export, and a side **Transfer to Decrypt** tab that moves the package, sky and passphrase across in one press |
| 03 Decryption Terminal | Starts empty. **📡 Listen** decodes a package from the microphone, or paste or import one (armored, JSON, or five-figure groups copied down by ear; the check group catches a mis-copied figure), or press the side **Import from Encrypt** tab. Enter the agreed sky (independent reconstruction), a "tamper 1 bit" button, and plaintext recovery or authentication failure |
| 04 Celestial Navigation | The "where am I?" half of going dark. Enter the UTC time and the measured altitudes of two or three catalogue stars and ASTRA fixes your latitude and longitude (circles of equal altitude, global grid search then refinement, refraction removed). Draws the circles of position on a world grid, flags the two-way ambiguity of a two-star fix, and names the nearest known site. **Practice from a site** computes what a sextant would read (rounded to 0.1°) so you can check the error, typically a few km |
| 05 Cryptographic Analysis | Key-derivation tree, canonical observation (JD, GMST, LST), star table (J2000 → of date → alt/az), every canonical feature line and digest, composite record, KDF parameters, AAD, security notes |
| 06 Historical Missions | Five fictional scenarios (Berlin 1983, Lisbon 1943, Havana 1962, Canberra 1969, Reykjavík 1986). **Enter mission** opens a field assignment where you play the courier: read your orders, a typed and stamped dossier whose key material stays redacted until you accept, (dispatch, agreed sky, passphrase), encrypt the dispatch by entering the sky yourself, pack your satchel, and cross a named checkpoint (Checkpoint Charlie, a PVDE post in 1943 Lisbon, and so on) that copies everything you carry. Real decryption decides the outcome: carry only the encrypted package to succeed. Carrying the plaintext, or package + passphrase + sky, compromises the dispatch; carrying the passphrase or sky "burns" a secret the recipient already had; a wrong sky or passphrase leaves the recipient unable to decrypt. Completed missions are remembered in local storage |

```
index.html            app shell (CSP default-src 'none': only the app's own local files load; no fetch, XHR or WebSocket)
css/astra.css         design system
js/catalog.js         Hipparcos J2000 star catalogue and stick figures (bundled data)
js/astro.js           Julian Day, GMST, IAU-1976 precession, alt/az, refraction (Meeus)
js/fingerprint.js     ASTRA-FP/1 fingerprint
js/crypto.js          PBKDF2 → HKDF → AES-256-GCM, package format, validation
js/modem.js           over-the-air modem: package → tones → package (Goertzel receiver)
js/missions.js        GENERATED fictional scenarios with pre-built packages (golden vectors)
js/vectors.js         GENERATED 200 random skies with Node.js fingerprints (browser known-answer test)
js/photos.js          GENERATED framing for the bundled photographs
img/sky/*.jpg         real DSS2 survey photographs, one per constellation (~20 KB each)
js/app.js             user interface
tools/build-missions.js   regenerates js/missions.js and js/vectors.js
tools/fetch-photos.js     re-downloads img/sky/ and writes js/photos.js (the only script that uses the network)
tests/                astronomy, pipeline, golden-vector and photo-bundle tests (node:test)
```

## The astronomical fingerprint (ASTRA-FP/1)

**Data.** Each star is stored with its ICRS J2000.0 position from the Hipparcos catalogue (ESA 1997, via SIMBAD), its V magnitude and its HIP number. The data covers Orion, Ursa Major, Ursa Minor, Cassiopeia, Cygnus, Scorpius, Leo, Andromeda, Lyra, Crux and Canis Major. Tests check catalogue geometry against known separations, for example Dubhe–Merak at 5.37°.

**Astronomy** (`astro.js`, algorithms from Meeus, *Astronomical Algorithms*):
1. The observation is canonicalised: UTC `YYYY-MM-DDTHH:MM:SSZ`, latitude and longitude rounded to 4 decimals (about 11 m), and a refraction flag. Entry in any time zone is converted to UTC first, and the UTC value is shown on screen.
2. Julian Day, then Greenwich mean sidereal time (IAU 1982), then local sidereal time.
3. Rigorous IAU-1976 precession (ζ, z, θ) from J2000 to the mean equator of date.
4. Hour angle, then altitude and azimuth for the observer, with optional Saemundsson refraction.

Tests reproduce Meeus examples 7.a, 12.a, 12.b, 13.b and 21.b to their published precision.

**Features**, all quantised to integers before hashing:

| Feature | Per | Bin |
|---|---|---|
| `STAR` altitude, azimuth, above-horizon flag | star | 0.05° |
| `GEOM` angular separation of every star pair (RA/Dec of date) | star pair | 0.01° |
| `ORIENT` position angle of the figure's first → second star in the horizon frame | constellation | 0.1° |
| `CENTROID` alt/az of the constellation's mean direction | constellation | 0.05° |
| `X` centroid separation and altitude difference | constellation pair | 0.01° / 0.05° |
| `EPOCH` Julian Day Number, `FRAME` refraction flag | observation | — |

**Combination.** Each constellation's feature lines are hashed into an independent component `D_c = SHA-256(lines_c)`. The composite record has a version line, epoch, frame, every `D_c` in sorted-ID order, and the cross-constellation relations. `F = SHA-256(composite)`. This tree-like design was chosen over weighted mixing or XOR for three reasons:
- it is order-independent (IDs are sorted) and trivially deterministic;
- each constellation is a separately inspectable key component (the Analysis view draws the tree);
- the cross terms make the *relationship* between constellations part of the key, not just their union.

**Resolution.** Each feature uses 0.05° bins, but there are dozens of features and F changes when any one of them crosses a bin edge. Measured: 111 distinct fingerprints across 120 consecutive seconds, and 198 of 200 steps of 0.0001° in latitude changed F. In practice F changes about every second and every ~11 m. Both parties enter the exact agreed parameters (the site is canonicalised to 4 decimals), so this describes sensitivity, not a tolerance.

**Determinism across machines.** Only integers reach SHA-256. The only floating-point operations are IEEE-754 basic arithmetic and `Math.sin/cos/atan2`, which agree across engines to within a few ulps. Two machines therefore differ only if a value lands within about 1e-12° of a bin edge, about 1e-10 per feature. ECMA-262 does not require identical `Math.sin` results across engines, so this is checked rather than assumed. `js/missions.js` and `js/vectors.js` (200 seeded random skies) were fingerprinted by Node.js; on every page load the browser re-derives all 205 fingerprints, opens the demo package, and shows the result with its engine name ("205/205 fingerprints Node.js ≡ Chrome/…").

## Cryptographic architecture

```
F  = ASTRA-FP/1 fingerprint                                            32 B
S  = PBKDF2-HMAC-SHA256(passphrase, salt ‖ F, 600 000 iter)            32 B
K  = HKDF-SHA256(IKM = S ‖ F, salt, info = "ASTRA/2|AES-256-GCM|<ids>")  256-bit
C  = AES-256-GCM(K, nonce = 96 random bits, AAD = canonical header)    128-bit tag
```

- All primitives come from **WebCrypto**, with nothing homemade. Node.js uses the same API, so tests run the production code.
- A fresh 16-byte salt and 12-byte nonce are drawn from `crypto.getRandomValues` for every message.
- The **header is AAD**: version, algorithm suite, KDF iterations, salt and nonce. Forging or editing any field fails authentication, exactly like editing the ciphertext.
- The fingerprint is never used as a key by itself. It enters the PBKDF2 salt, so **every guess pays the full 600 000-iteration stretch, whether it guesses the passphrase or the sky** (format 2). In format 1 the sky joined only at HKDF: one fingerprint costs ~0.35 ms against ~150 ms for PBKDF2, so an attacker holding the passphrase could try ~3 000 skies a second. Now it is ~7.
- The passphrase is NFC-normalised, trimmed and has runs of whitespace collapsed to one space, so a stray space copied by hand does not lock the recipient out. Case still matters.
- Every failure (wrong time, place, constellation, refraction setting, secret, ciphertext or header) produces the same GCM tag rejection. No partial plaintext is ever released, and ASTRA cannot report which input was wrong.
- Input validation at the trust boundary: unknown fields are rejected, and so are bad base64, wrong salt or nonce lengths, unsupported suites, and KDF iterations outside 100 k–5 M (a forged package cannot request a billion iterations).

**Package** (JSON, or base64 inside `-----BEGIN ASTRA DISPATCH-----` armor):

```json
{ "astra": 2,
  "alg": { "kdf": "PBKDF2-HMAC-SHA256", "iter": 600000, "hkdf": "HKDF-SHA256", "aead": "AES-256-GCM", "fp": "ASTRA-FP/1" },
  "salt": "…", "nonce": "…",
  "ct": "…" }
```

The package **never** names the sky. Constellations, date, time, place and the refraction setting travel out of band together with the passphrase. A package carrying `observation` or `constellations` fields is rejected as malformed.

## Over the air: two machines, no network

ASTRA can send a sealed package from one machine to another as sound, like a numbers station that actually carries data.

**Live demo with two laptops** (both serving ASTRA with `npm start`, so the microphone is allowed on localhost):
1. Laptop B: **Decrypt → 📡 Listen**, and allow the microphone.
2. Laptop A: write a short dispatch, **Encrypt**, then **📡 Send by sound**. Hold the laptops within a few metres.
3. Both screens show the tones as a scrolling spectrogram. B fills the package in as five-figure groups when the CRC checks out.
4. On B, enter the agreed sky and passphrase and **Decrypt**. Nothing crossed a network; only sound crossed the room.

One laptop works too: open ASTRA in two tabs, listen in one, send from the other.

**How it works** (`js/modem.js`). The package's compact binary form (the same bytes as the numbers groups) is framed with a length and a CRC-32 and protected by Reed-Solomon error correction (each 48-byte block carries 16 parity bytes). It is sent one byte per 40 ms symbol as two simultaneous tones, one per nibble: 16 tones in 1.0–4.1 kHz and 16 in 4.3–7.4 kHz. Even and odd symbols use tone sets 100 Hz apart, so the reverb of one symbol never lands on a tone the next is choosing between, and each tone is scored by how much it rose since two symbols earlier, which cancels the room's ringing. A four-note start chord wakes the receiver; it then searches half a second for a known 8-symbol training pattern and locks its clock to it, so a missed or false trigger costs nothing (the old "asks for a repeat after one second" failure). Uncertain symbols are retried as Reed-Solomon erasures, so a block repairs up to 8 wrong bytes, or up to 16 the detector flagged. Through a simulated room (small laptop speaker, half a second of reverb, background voices as loud as the signal) it decoded 57 of 60 trials (the old design managed 3 of 15), and the receiver re-finds its symbol clock every 12 symbols, so drifting sound cards and browsers that drop audio under load do not break it. Throughput is about 200 bit/s: a one-line dispatch takes about 5 seconds, the long demo dispatch about 23. A garbled reception fails the CRC and asks for a repeat; AES-GCM then authenticates the package itself, so a bad copy can never produce wrong plaintext.

## Demonstration scenario: Operation Astrolabe

CARDINAL (Agent A) and HALCYON (Agent B) agreed on the passphrase `KESTREL WALTZ UNDER CASSIOPEIA` and on Orion, Ursa Major and Cassiopeia seen from Teufelsberg, West Berlin (52.4977 N, 13.2414 E) at 23:00:00 UTC on 8 November 1983. Agent A seals a dispatch. Agent B reconstructs the sky, regenerates an identical fingerprint and decrypts. The failure matrix then runs one trial per change:

| Trial | Change | Fingerprint | Result |
|---|---|---|---|
| Baseline | none | identical | ✓ decrypted |
| Time | +4 minutes | differs | ✕ auth fail |
| Constellation | Cassiopeia → Cygnus | differs | ✕ auth fail |
| Location | → Glienicke Bridge (≈11 km) | differs | ✕ auth fail |
| Secret | wrong passphrase | identical | ✕ auth fail |
| Ciphertext | 1 bit flipped | identical | ✕ auth fail |
| Header | KDF iteration count edited | identical | ✕ auth fail |

`tests/pipeline.test.js` asserts the same matrix plus date, refraction and KDF-parameter changes.

## For the judges: why it matters

**What is innovative.** ASTRA turns a *shared observation* into key material. Celestial navigation already lets two strangers who never communicate agree on facts such as "where Vega stood above Berlin at that moment". ASTRA makes that agreement cryptographic. The astronomy is canonicalised, quantised and hashed, so any two machines produce the same 256 bits, and those bits are bound into a modern KDF alongside a passphrase.

**Why the astronomical information matters.** It acts as a second agreed factor that is easy to remember and hard to write down wrongly. "Orion over the Alfama, 21:30 Zulu, 15 January 1943" is memorable, and it can be checked against the real sky. The context is also bound into the key, so a message keyed to one rendezvous cannot be opened with another. If the passphrase leaks, the sky still has to be guessed, and since format 2 each sky guess costs a full PBKDF2 stretch (~150 ms). That buys time; it is not secrecy: a known city and night with the minute unknown is ~1 440 guesses, a few minutes of work.

**How multiple constellations contribute.** Each constellation yields an independent digest `D_c`. These digests, plus pairwise relations between constellation centroids, form the composite record. Adding, removing or swapping a constellation changes F, and so does changing how two constellations relate in the sky.

**Why a shared secret is still required.** Astronomy is public and deterministic. Anyone who guesses the parameters recomputes F. Even uniformly random parameters give fewer than about 2⁶⁰ combinations, and human choices give far fewer. The passphrase, stretched by PBKDF2, supplies the confidentiality; the sky never supplies it on its own.

**Fit for the "Going Dark" challenge.** No internet, power or signal: ASTRA needs none. Keys are agreed face to face, messages travel as sound between two machines, as five-figure groups over voice radio, or on paper, and the Navigate view turns a few star sightings into a position. Nothing is centralised.

**Relevance to offline intelligence communication.** Everything runs offline from local files: the catalogue, the ephemeris maths and the crypto. Parameters can be agreed face to face years in advance and recovered from memory or a printed almanac. Packages are plain ASCII and survive paper, QR, radio or sneakernet, and packages reveal nothing about the sky they need.

## Security, honestly

- Prototype. It has not been audited, and it is not for real operational use.
- The fingerprint adds structure and context, not secrecy. Strength equals the passphrase's strength, slowed by 600 k PBKDF2 iterations. Argon2 or scrypt would be stronger, but WebCrypto does not offer them natively.
- Astronomical model: mean places of date. Nutation (≤17″), aberration (≤20″), proper motion and ΔT/ΔUT1 are omitted. The positions are accurate to about 1′ against the real sky, which does not matter for key agreement because both parties run identical code. Dates before 1582 use the proleptic Gregorian calendar, and precession accuracy degrades over millennia, though results stay deterministic.
- Changing `astro.js`, `fingerprint.js` or the catalogue changes fingerprints and breaks old packages. The golden-vector tests exist to catch that. Run `npm run build:missions` only for an intentional new version.

## Photograph credits

The sky photographs in `img/sky/` are cut-outs of the **Digitized Sky Survey** (DSS2 colour), made with the CDS hips2fits service (`CDS/P/DSS2/color`). The plates are from the Second Palomar Sky Survey and the UK Schmidt surveys, 1976–2004. Digitized Sky Survey: STScI/NASA; colour and HEALPix tiling by CDS, Strasbourg. The images are used under **CC BY-NC-SA 4.0** (non-commercial, attribution, share-alike) per the [DSS terms](https://archive.stsci.edu/dss/copyright.html). Copyright in the plates stays with Caltech, the UK STFC and the Anglo-Australian Observatory Board.

Star patterns change by far less than a pixel of these images over centuries, so one photograph serves every date. The app only rotates it so that the local zenith is up for the chosen time and place.
