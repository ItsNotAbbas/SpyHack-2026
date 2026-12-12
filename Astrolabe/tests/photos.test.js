'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { CONSTELLATIONS } = require('../js/catalog.js');
const { PHOTOS } = require('../js/photos.js');

test('every constellation has a bundled JPEG photograph framed on its stars', () => {
  for (const c of CONSTELLATIONS) {
    const p = PHOTOS[c.id];
    assert.ok(p, `${c.id} has no photo`);
    const buf = fs.readFileSync(path.join(__dirname, '..', p.src));
    assert.ok(buf[0] === 0xff && buf[1] === 0xd8, `${c.id} photo is not a JPEG`);
    assert.ok(p.fov >= 12 && p.fov <= 60, `${c.id} fov ${p.fov}`);
  }
});
