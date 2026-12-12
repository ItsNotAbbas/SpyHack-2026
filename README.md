# ASTRA: Astronomical Temporal Reconstruction & Authentication

*SpyHack 2026 · Intelligence & Cryptography · experimental prototype*

ASTRA is an offline encryption terminal. Two people can exchange a message by agreeing on two things in advance: **a shared secret** and **a sky**. The sky means one or more constellations, seen from one place at one moment. ASTRA computes where every star of those constellations stood. It reduces that geometry to a deterministic SHA-256 *astronomical fingerprint*, combines the fingerprint with the stretched passphrase in HKDF, and seals the message with AES-256-GCM. The recipient recomputes the same sky independently and opens the message. A wrong time, place, constellation or secret, or any tampering with the package, gives one indistinguishable authentication failure.

> All scenarios are fictional. ASTRA does not claim that the sky provides secrecy (it does not; see [Security](#security-honestly)), and it is not "military-grade" anything.

---

## Quick start

No dependencies, no build step, no network.

```powershell
npm start          # serves the app at http://127.0.0.1:8765 (python -m http.server)
npm test           # 22 automated tests (Node.js ≥ 20)
```

You can also open `index.html` directly from disk. Every script is a classic local file, and WebCrypto runs in `file://` contexts in Chromium and Firefox. If your browser refuses, use `npm start`.

The **Intelligence Dashboard** opens with the demonstration ready. Press **▶ Run demonstration**.

## What is in the box

| Section | What it does |
|---|---|
| 01 Intelligence Dashboard | Live Agent A → Agent B demo (Operation Astrolabe), then a 7-trial **failure matrix**, a status strip (sky, fingerprint, operations, self-test), and a folded activity log and system status |
| 02 Astronomical Observatory | Zenith-centred alt-az sky plot of 11 constellations and 80 stars, hover/click star intelligence, date/time/zone/site controls, time scrubber with animation, **snapshot comparison** (ghost overlay, star-bin and fingerprint-bit diff), and a **temporal reconstruction** strip (T₀, +2 h, +1 day, +3 months, +1 year, ±1000 years) |
| 03 Encryption Terminal | Plaintext with a dispatch template, constellation and sky config, shared secret, OPEN/SEALED toggle, animated 6-step pipeline, armored or JSON output, copy, `.astra` export, and a side **Transfer to Decrypt** tab that moves the package, sky and passphrase across in one press |
| 04 Decryption Terminal | Starts empty. Paste or import a package with a live summary, "use sky from package" (OPEN only), independent sky reconstruction, a "tamper 1 bit" button, and plaintext recovery or authentication failure |
| 05 Cryptographic Analysis | Key-derivation tree, canonical observation (JD, GMST, LST), star table (J2000 → of date → alt/az), every canonical feature line and digest, composite record, KDF parameters, AAD, security notes |
| 06 Historical Missions | Five fictional scenarios (Berlin 1983, Lisbon 1943, Havana 1962, Canberra 1969, Reykjavík 1986). Two are SEALED, so you must type the sky in from the briefing |

```
index.html            app shell (CSP: connect-src 'none'; the page cannot make network requests)
css/astra.css         design system
js/catalog.js         Hipparcos J2000 star catalogue and stick figures (bundled data)
js/astro.js           Julian Day, GMST, IAU-1976 precession, alt/az, refraction (Meeus)
js/fingerprint.js     ASTRA-FP/1 fingerprint
js/crypto.js          PBKDF2 → HKDF → AES-256-GCM, package format, validation
js/missions.js        GENERATED fictional scenarios with pre-built packages (golden vectors)
js/app.js             user interface
tools/build-missions.js   regenerates js/missions.js
tests/                astronomy, pipeline and golden-vector tests (node:test)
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

**Resolution.** At 0.05° bins the fingerprint resolves roughly 12 s of Earth rotation and roughly 5 km of observer movement. Both parties enter the exact agreed parameters, so these values only describe sensitivity.

**Determinism across machines.** Only integers reach SHA-256. The only floating-point operations are IEEE-754 basic arithmetic and `Math.sin/cos/atan2`, which agree across engines to within a few ulps. Two machines therefore differ only if a value lands within about 1e-12° of a bin edge, about 1e-10 per feature. The golden-vector test proves this in practice: `js/missions.js` was produced by Node.js, and on every page load the browser re-derives the same fingerprints and opens the same packages ("SELF-TEST PASS").

## Cryptographic architecture

```
S  = PBKDF2-HMAC-SHA256(passphrase (NFC), salt, 600 000 iter)         32 B
F  = ASTRA-FP/1 fingerprint                                            32 B
K  = HKDF-SHA256(IKM = S ‖ F, salt, info = "ASTRA/1|AES-256-GCM|<ids>")  256-bit
C  = AES-256-GCM(K, nonce = 96 random bits, AAD = canonical header)    128-bit tag
```

- All primitives come from **WebCrypto**, with nothing homemade. Node.js uses the same API, so tests run the production code.
- A fresh 16-byte salt and 12-byte nonce are drawn from `crypto.getRandomValues` for every message.
- The **header is AAD**: version, algorithm suite, KDF iterations, salt, nonce, and the optional metadata. Forging or editing any field fails authentication, exactly like editing the ciphertext.
- The fingerprint is never used as a key by itself. It is one of two inputs to HKDF.
- Every failure (wrong time, place, constellation, refraction setting, secret, ciphertext or header) produces the same GCM tag rejection. No partial plaintext is ever released, and ASTRA cannot report which input was wrong.
- Input validation at the trust boundary: unknown fields are rejected, and so are bad base64, wrong salt or nonce lengths, unsupported suites, and KDF iterations outside 100 k–5 M (a forged package cannot request a billion iterations).

**Package** (JSON, or base64 inside `-----BEGIN ASTRA DISPATCH-----` armor):

```json
{ "astra": 1,
  "alg": { "kdf": "PBKDF2-HMAC-SHA256", "iter": 600000, "hkdf": "HKDF-SHA256", "aead": "AES-256-GCM", "fp": "ASTRA-FP/1" },
  "salt": "…", "nonce": "…",
  "constellations": ["CAS","ORI","UMA"],
  "observation": { "utc": "1983-11-08T23:00:00Z", "lat": 52.4977, "lon": 13.2414, "refraction": true },
  "ct": "…" }
```

In **SEALED** mode `constellations` and `observation` are `null`, so the recipient must already know the sky.

## Demonstration scenario: Operation Astrolabe

CARDINAL (Agent A) and HALCYON (Agent B) agreed on the passphrase `KESTREL WALTZ UNDER CASSIOPEIA` and on Orion, Ursa Major and Cassiopeia seen from Teufelsberg, West Berlin (52.4977 N, 13.2414 E) at 23:00:00 UTC on 8 November 1983. Agent A seals a SEALED dispatch. Agent B reconstructs the sky, regenerates an identical fingerprint and decrypts. The failure matrix then runs one trial per change:

| Trial | Change | Fingerprint | Result |
|---|---|---|---|
| Baseline | none | identical | ✓ decrypted |
| Time | +4 minutes | differs | ✕ auth fail |
| Constellation | Cassiopeia → Cygnus | differs | ✕ auth fail |
| Location | → Glienicke Bridge (≈11 km) | differs | ✕ auth fail |
| Secret | wrong passphrase | identical | ✕ auth fail |
| Ciphertext | 1 bit flipped | identical | ✕ auth fail |
| Header | forged metadata injected | identical | ✕ auth fail |

`tests/pipeline.test.js` asserts the same matrix plus date, refraction and KDF-parameter changes.

## For the judges: why it matters

**What is innovative.** ASTRA turns a *shared observation* into key material. Celestial navigation already lets two strangers who never communicate agree on facts such as "where Vega stood above Berlin at that moment". ASTRA makes that agreement cryptographic. The astronomy is canonicalised, quantised and hashed, so any two machines produce the same 256 bits, and those bits are bound into a modern KDF alongside a passphrase.

**Why the astronomical information matters.** It acts as a second agreed factor that is easy to remember and hard to write down wrongly. "Orion over the Alfama, 21:30 Zulu, 15 January 1943" is memorable, and it can be checked against the real sky. The context is also bound into the key, so a message keyed to one rendezvous cannot be opened with another. A changed meeting time or place breaks the key even when the passphrase leaks.

**How multiple constellations contribute.** Each constellation yields an independent digest `D_c`. These digests, plus pairwise relations between constellation centroids, form the composite record. Adding, removing or swapping a constellation changes F, and so does changing how two constellations relate in the sky.

**Why a shared secret is still required.** Astronomy is public and deterministic. Anyone who guesses the parameters recomputes F. Even uniformly random parameters give fewer than about 2⁶⁰ combinations, and human choices give far fewer. The passphrase, stretched by PBKDF2, supplies the confidentiality; the sky never supplies it on its own.

**Relevance to offline intelligence communication.** Everything runs offline from local files: the catalogue, the ephemeris maths and the crypto. Parameters can be agreed face to face years in advance and recovered from memory or a printed almanac. Packages are plain ASCII and survive paper, QR, radio or sneakernet, and SEALED packages reveal nothing about the sky they need.

## Security, honestly

- Prototype. It has not been audited, and it is not for real operational use.
- The fingerprint adds structure and context, not secrecy. Strength equals the passphrase's strength, slowed by 600 k PBKDF2 iterations. Argon2 or scrypt would be stronger, but WebCrypto does not offer them natively.
- Astronomical model: mean places of date. Nutation (≤17″), aberration (≤20″), proper motion and ΔT/ΔUT1 are omitted. The positions are accurate to about 1′ against the real sky, which does not matter for key agreement because both parties run identical code. Dates before 1582 use the proleptic Gregorian calendar, and precession accuracy degrades over millennia, though results stay deterministic.
- Changing `astro.js`, `fingerprint.js` or the catalogue changes fingerprints and breaks old packages. The golden-vector tests exist to catch that. Run `npm run build:missions` only for an intentional new version.
