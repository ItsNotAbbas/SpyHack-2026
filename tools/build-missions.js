// Regenerates js/missions.js: fictional scenarios with pre-encrypted packages and golden fingerprints.
// Run: node tools/build-missions.js   (only needed if scenarios or the fingerprint algorithm change)
const fs = require('node:fs');
const path = require('node:path');
const C = require('../js/crypto.js');

const MISSIONS = [
  {
    id: 'ASTROLABE', codename: 'OPERATION ASTROLABE', demo: true, sealed: false,
    era: 'Berlin · November 1983', from: 'CARDINAL (Agent A)', to: 'HALCYON (Agent B)',
    site: 'Teufelsberg, West Berlin',
    briefing: 'Two operatives on opposite sides of a divided city cannot risk a radio or a phone line. Months earlier, at a brush pass, they agreed a passphrase and a sky: Orion, the Great Bear and Cassiopeia as seen from the Teufelsberg ridge at 23:00 UTC on 8 November 1983. CARDINAL seals the dispatch; HALCYON, working entirely offline, reconstructs the same sky and opens it.',
    passphrase: 'KESTREL WALTZ UNDER CASSIOPEIA',
    observation: { utc: '1983-11-08T23:00:00Z', lat: 52.4977, lon: 13.2414, refraction: true },
    constellations: ['ORI', 'UMA', 'CAS'],
    plaintext: 'FLASH // EYES ONLY HALCYON\n\nTraffic on the eastern net has gone silent since 2200Z. Do not mistake silence for calm.\nCourier VESPER crosses at Checkpoint Charlie 0600Z; the film is in the spine of a Baedeker.\nIf the lamp in the third window is dark, abort and fall back to the Glienicke rendezvous.\n\nThe sky will vouch for me.  — CARDINAL',
  },
  {
    id: 'NIGHTFERRY', codename: 'OPERATION NIGHT FERRY', sealed: true,
    era: 'Lisbon · January 1943', from: 'GANNET', to: 'HERON',
    site: 'Alfama, Lisbon',
    briefing: 'SEALED PACKAGE — no sky metadata travels with it. HERON memorised the parameters before leaving London: Orion and Canis Major over the Alfama rooftops (38.7139 N, 9.1334 W) at 21:30 UTC on 15 January 1943, refraction ON. Passphrase: "the tide turns at Belem". Enter them by hand in the Decryption Terminal.',
    passphrase: 'the tide turns at Belem',
    observation: { utc: '1943-01-15T21:30:00Z', lat: 38.7139, lon: -9.1334, refraction: true },
    constellations: ['ORI', 'CMA'],
    plaintext: 'HERON — The neutral ferry sails Thursday. Two passengers in cabin 14 carry Abwehr papers; the third is ours. Sirius will stand over the harbour mouth when the gangway lifts. Do not approach before then. — GANNET',
  },
  {
    id: 'SWANSONG', codename: 'OPERATION SWAN SONG', sealed: false,
    era: 'Havana · October 1962', from: 'MARLIN', to: 'OSPREY',
    site: 'Malecón, Havana',
    briefing: 'Thirteen tense days. Under the Summer Triangle\'s last autumn appearance, the Swan, the Lyre and Andromeda over the Malecón at 01:00 UTC on 27 October 1962 key a short warning to a listening post.',
    passphrase: 'swans fly south over the malecon',
    observation: { utc: '1962-10-27T01:00:00Z', lat: 23.1365, lon: -82.3594, refraction: true },
    constellations: ['CYG', 'LYR', 'AND'],
    plaintext: 'OSPREY — Crates at Mariel are too long for agricultural equipment. Photographs follow by the usual route. Keep the frequency closed until the swan sets. — MARLIN',
  },
  {
    id: 'SOUTHERNCROSS', codename: 'OPERATION SOUTHERN CROSSING', sealed: false,
    era: 'Canberra · July 1969', from: 'WOMBAT', to: 'LYREBIRD',
    site: 'Near Honeysuckle Creek, ACT',
    briefing: 'A southern-hemisphere key: the Southern Cross and Scorpius above the Australian high country at 12:00 UTC (22:00 AEST) on 20 July 1969, while the world watched the Moon.',
    passphrase: 'pointers lead to the pole',
    observation: { utc: '1969-07-20T12:00:00Z', lat: -35.5833, lon: 148.9772, refraction: true },
    constellations: ['CRU', 'SCO'],
    plaintext: 'LYREBIRD — While every antenna faces the Moon, nobody watches the ground. The package moves tonight on the Cooma road. Antares will be your bearing. — WOMBAT',
  },
  {
    id: 'NORTHERNLANTERN', codename: 'OPERATION NORTHERN LANTERN', sealed: true,
    era: 'Reykjavík · October 1986', from: 'PUFFIN', to: 'ARCTIC TERN',
    site: 'Höfði House, Reykjavík',
    briefing: 'SEALED PACKAGE. Circumpolar key — the Great Bear, the Little Bear and Cassiopeia never set from 64° N, so the sky is available all night. Parameters (agreed in person): 64.1466 N, 21.9426 W, 22:00:00 UTC on 11 October 1986, refraction OFF. Passphrase: "the bears circle the summit".',
    passphrase: 'the bears circle the summit',
    observation: { utc: '1986-10-11T22:00:00Z', lat: 64.1466, lon: -21.9426, refraction: false },
    constellations: ['UMA', 'UMI', 'CAS'],
    plaintext: 'ARCTIC TERN — Both delegations stay past midnight. Talks are closer than the press believes. Hold the courier until Sunday evening. — PUFFIN',
  },
];

(async () => {
  const out = [];
  for (const m of MISSIONS) {
    const { package: pkg, trace } = await C.encrypt({ plaintext: m.plaintext, passphrase: m.passphrase, observation: m.observation, constellations: m.constellations, includeMetadata: !m.sealed });
    out.push({ ...m, fingerprint: trace.fp.hex, package: pkg });
  }
  const js = `// GENERATED by tools/build-missions.js — fictional scenarios; do not edit by hand.
(function (root) {
  const MISSIONS = ${JSON.stringify(out, null, 2)};
  if (typeof module !== 'undefined' && module.exports) module.exports = MISSIONS; else root.AstraMissions = MISSIONS;
})(typeof self !== 'undefined' ? self : this);
`;
  fs.writeFileSync(path.join(__dirname, '..', 'js', 'missions.js'), js);
  console.log(`wrote ${out.length} missions`);
})();
