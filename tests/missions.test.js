// Golden vectors: packages generated earlier must still open, and fingerprints must match bit-for-bit.
// A failure here means the fingerprint algorithm or catalogue drifted — which breaks interoperability.
const test = require('node:test');
const assert = require('node:assert');
const FP = require('../js/fingerprint.js');
const C = require('../js/crypto.js');
const MISSIONS = require('../js/missions.js');

for (const m of MISSIONS) {
  test(`mission ${m.id}: golden fingerprint and decryption`, async () => {
    assert.strictEqual((await FP.fingerprint(m.observation, m.constellations)).hex, m.fingerprint);
    const out = await C.decrypt({ package: m.package, passphrase: m.passphrase, observation: m.observation, constellations: m.constellations });
    assert.strictEqual(out.plaintext, m.plaintext);
    assert.ok(!('observation' in m.package) && !('constellations' in m.package));
  });
}
