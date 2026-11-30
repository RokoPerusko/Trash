import { test } from 'node:test';
import assert from 'node:assert/strict';
import { riskFor } from '../public/js/risk.js';
import {
  HALF_WIDTH_M,
  LOW_ASSUMED_PEOPLE,
  densityAlong,
  planFootprint,
} from '../server/density/route.js';

const route = [
  { lat: 45.81, lon: 15.97 },
  { lat: 45.81, lon: 15.98 },
  { lat: 45.815, lon: 15.98 },
];
const fill = (plan, cell) => plan.geohashes.map(() => cell);

test('razine rizika po gustoci', () => {
  assert.deepEqual(
    [0, 999, 1000, 4999, 5000, 40000].map((d) => riskFor(d).key),
    ['low', 'low', 'medium', 'medium', 'high', 'high'],
  );
});

test('pojas: jednolika gustoca daje istu usrednjenu vrijednost na svim dionicama', () => {
  const plan = planFootprint(route);
  assert.equal(plan.halfM, HALF_WIDTH_M);
  assert.equal(plan.legs, 2);
  const out = densityAlong(plan, fill(plan, { dataType: 'DENSITY_ESTIMATION', pplDensity: 100 }));
  // 100 ljudi po celiji ~ 100 / 0,0166 km2; mreza ne smije mijenjati prosjek
  assert.ok(out.max.perKm2 > 5500 && out.max.perKm2 < 6500, String(out.max.perKm2));
  assert.ok(out.legs.every((l) => Math.abs(l - out.max.perKm2) < 1));
  assert.equal(out.incomplete, false);
});

test('pojas: celije bez broja nisu nula i same ne dizu rizik, bez pokrivenosti je nepotpuno', () => {
  const plan = planFootprint(route);
  const low = densityAlong(plan, fill(plan, { dataType: 'LOW_DENSITY' }));
  assert.ok(LOW_ASSUMED_PEOPLE > 0 && low.max.perKm2 > 0);
  assert.equal(riskFor(low.max.perKm2).key, 'low');
  assert.equal(densityAlong(plan, fill(plan, { dataType: 'NO_DATA' })).incomplete, true);
});

test('pojas: preduga ruta se odbija', () => {
  assert.ok(planFootprint([route[0], { lat: 46.3, lon: 15.97 }]).error);
});
