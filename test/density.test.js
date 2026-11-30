import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bounds, cellsForBox, countCells, encode } from '../public/js/geohash.js';
import { MAX_CELLS, hourSlot, planCells, zoneToArea } from '../server/density/index.js';
import { populationDensity, regionDeviceCount } from '../server/density/mock.js';

const ZAGREB = { west: 15.95, south: 45.79, east: 16.0, north: 45.82 };
const NOW = Date.parse('2026-06-10T10:30:00Z');

test('geohash: poznata vrijednost, rubovi i pokrivanje pravokutnika', () => {
  assert.equal(encode(57.64911, 10.40744, 11), 'u4pruydqqvj');
  const b = bounds(encode(45.813, 15.977, 7));
  assert.ok(b.south <= 45.813 && b.north >= 45.813 && b.west <= 15.977 && b.east >= 15.977);
  assert.equal(bounds('a'), null);
  const cells = cellsForBox(ZAGREB, 6);
  assert.equal(cells.length, countCells(ZAGREB, 6));
  assert.equal(new Set(cells).size, cells.length);
});

test('gustoca: tekuci sat se ne trazi, interval je cijeli u proslosti ili buducnosti', () => {
  assert.equal(hourSlot(0, NOW), null);
  assert.equal(hourSlot(25, NOW), null);
  assert.equal(hourSlot(1.5, NOW), null);
  assert.equal(hourSlot(-1, NOW).endTime, '2026-06-10T10:00:00.000Z');
  assert.equal(hourSlot(1, NOW).startTime, '2026-06-10T11:00:00.000Z');
});

test('gustoca: preciznost se smanjuje za veca podrucja, prevelika se odbijaju', () => {
  const near = planCells(ZAGREB);
  const far = planCells({ west: 15.85, south: 45.73, east: 16.1, north: 45.87 });
  assert.ok(near.precision > far.precision);
  assert.ok(near.geohashes.length <= MAX_CELLS && far.geohashes.length <= MAX_CELLS);
  assert.ok(planCells({ west: 15.5, south: 45.5, east: 16.5, north: 46.1 }).error); // izdaleka nista
  assert.ok(planCells({ west: -100, south: -50, east: 100, north: 50 }).error);
  assert.ok(planCells({ west: 16, south: 45, east: 15, north: 46 }).error);
  assert.ok(planCells({ west: NaN, south: 45, east: 16, north: 46 }).error);
});

test('simulacija: odgovor u CAMARA obliku, deterministican, s granicama procjene', () => {
  const query = { geohashes: planCells(ZAGREB).geohashes, ...hourSlot(-1, NOW) };
  const a = populationDensity(query, NOW);
  assert.deepEqual(a, populationDensity(query, NOW));
  assert.equal(a.status, 'SUPPORTED_AREA');
  for (const c of a.timedPopulationDensityData[0].cellPopulationDensityData) {
    if (c.dataType !== 'DENSITY_ESTIMATION') continue;
    assert.ok(c.minPplDensity <= c.pplDensity && c.pplDensity <= c.maxPplDensity);
  }
  const outside = populationDensity({ geohashes: ['u4pruyd'], ...hourSlot(-1, NOW) }, NOW);
  assert.equal(outside.status, 'AREA_NOT_SUPPORTED');
});

test('simulacija: mrlje i praznine umjesto glatke mape, nesigurnost raste s prognozom', () => {
  const geohashes = planCells(ZAGREB).geohashes;
  const cellsAt = (offset) =>
    populationDensity({ geohashes, ...hourSlot(offset, NOW) }, NOW).timedPopulationDensityData[0]
      .cellPopulationDensityData;
  const past = cellsAt(-1);
  const low = past.filter((c) => c.dataType === 'LOW_DENSITY').length;
  assert.ok(low > 0 && low < past.length / 2);
  const width = (cells) => {
    const known = cells.filter((c) => c.dataType === 'DENSITY_ESTIMATION');
    const sum = known.reduce((s, c) => s + (c.maxPplDensity - c.minPplDensity) / c.pplDensity, 0);
    return sum / known.length;
  };
  assert.ok(width(cellsAt(24)) > width(cellsAt(1)));
  assert.ok(width(cellsAt(1)) > width(past));
  const park = populationDensity(
    { geohashes: [encode(45.899, 15.949, 7)], ...hourSlot(-1, NOW) },
    NOW,
  );
  assert.equal(
    park.timedPopulationDensityData[0].cellPopulationDensityData[0].dataType,
    'LOW_DENSITY',
  );
});

test('simulacija: broj uredjaja po zoni i prag privatnosti', () => {
  const circle = (radiusM, lat = 45.813, lon = 15.977) =>
    zoneToArea({ type: 'circle', center: { lat, lon }, radiusM });
  assert.ok(regionDeviceCount(circle(500), NOW).count > 100);
  assert.equal(
    regionDeviceCount(circle(10, 44.5, 15.5), NOW).status,
    'DENSITY_BELOW_PRIVACY_THRESHOLD',
  );
  assert.equal(regionDeviceCount(circle(500, 57, 10), NOW).status, 'AREA_NOT_SUPPORTED');
});

test('zona s vise od 15 tocaka pojednostavljuje se za CAMARA upit', () => {
  const points = Array.from({ length: 40 }, (_, i) => ({ lat: 45 + i / 1000, lon: 16 }));
  const out = zoneToArea({ type: 'polygon', points });
  assert.equal(out.approximated, true);
  assert.equal(out.area.boundary.length, 15);
});
