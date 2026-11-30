import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridSizeFor, intrinsicGrc } from '../public/js/sora.js';
const drone = { dimensionM: 1, speedMs: 25 };
const igrc = (perKm2, extra = {}) => intrinsicGrc({ ...drone, ...extra, perKm2 }).igrc;

test('iGRC prema Tablici 2: granice redova i izbor stupca', () => {
  assert.deepEqual(
    [0, 5, 50, 500, 5000, 50000].map((d) => igrc(d)),
    [2, 3, 4, 5, 6, 7],
  );
  assert.equal(igrc(4.9), 2);
  // brzina veca od stupca gura u sljedeci, iako dimenzija stane
  assert.equal(igrc(1000, { speedMs: 30 }), 6);
  assert.equal(igrc(1000, { dimensionM: 15, speedMs: 20 }), 8);
  assert.equal(igrc(60000, { dimensionM: 8 }), null);
  assert.equal(igrc(10, { dimensionM: 41 }), null);
  assert.equal(igrc(60000, { lightweight: true }), 1);
  assert.equal(igrc(1000, { lightweight: true, speedMs: 30 }), 6);
});

test('velicina mreze prema visini (Tablica 4)', () => {
  assert.deepEqual([120, 152, 153, 305, 700].map(gridSizeFor), [200, 200, 400, 400, 1000]);
  assert.equal(gridSizeFor(800), null);
});
