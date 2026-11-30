// Gustoca SIM-ova: priprema upita po CAMARA pravilima i odabir izvora. Za sada postoji samo
// simulacija (mock.js). Pravi operator dodaje se kao jos jedan izvor s istim dvjema funkcijama
// (populationDensity, regionDeviceCount), koje tada postaju asinkrone; sucelje se ne mijenja.
import { cellsForBox, countCells } from '../../public/js/geohash.js';
import { validLat, validLon } from '../../lib/validate.js';
import * as mock from './mock.js';

const HOUR_MS = 3600_000;
export const MAX_CELLS = 1500; // vise od toga preglednik tesko crta po terenu
export const MAX_OFFSET_H = 24;

const PRECISIONS = [7, 6];
const CAMARA_MAX_POINTS = 15;

const SOURCES = { mock };
export const sourceFor = (name) => (Object.hasOwn(SOURCES, name) ? SOURCES[name] : null);

// CAMARA trazi interval koji je cijeli u proslosti ili cijeli u buducnosti, pa tekuci sat
// otpada: offset -1 je zadnji puni sat, +1 prvi sljedeci
export function hourSlot(offset, now = Date.now()) {
  if (!Number.isInteger(offset) || offset === 0 || Math.abs(offset) > MAX_OFFSET_H) return null;
  const current = Math.floor(now / HOUR_MS) * HOUR_MS;
  const start = current + offset * HOUR_MS;
  return {
    startTime: new Date(start).toISOString(),
    endTime: new Date(start + HOUR_MS).toISOString(),
  };
}

// vidljivi dio karte -> geohash celije najfinije razine koja stane u ogranicenje
export function planCells(box) {
  const { west, south, east, north } = box;
  if (![south, north].every(validLat) || ![west, east].every(validLon)) {
    return { error: 'neispravno područje' };
  }
  if (west >= east || south >= north) return { error: 'neispravno područje' };
  const precision = PRECISIONS.find((p) => countCells(box, p) <= MAX_CELLS);
  if (!precision) return { error: 'Približi kartu za prikaz gustoće.' };
  return { precision, geohashes: cellsForBox(box, precision) };
}

// nasa zona -> CAMARA podrucje; poligon s vise od 15 tocaka mora se pojednostaviti
export function zoneToArea(zone) {
  if (zone.type === 'circle') {
    return {
      approximated: false,
      area: {
        areaType: 'CIRCLE',
        center: { latitude: zone.center.lat, longitude: zone.center.lon },
        radius: zone.radiusM,
      },
    };
  }
  const step = zone.points.length / Math.min(zone.points.length, CAMARA_MAX_POINTS);
  const boundary = [];
  for (let i = 0; i < zone.points.length - 1e-9; i += step) {
    const p = zone.points[Math.floor(i)];
    boundary.push({ latitude: p.lat, longitude: p.lon });
  }
  return {
    approximated: zone.points.length > CAMARA_MAX_POINTS,
    area: { areaType: 'POLYGON', boundary },
  };
}
