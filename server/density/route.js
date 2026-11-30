// Gustoca ljudi duz rute drona: pojas stalne sirine oko rute, usrednjen na mrezi 200 x 200 m;
// mjerodavan je najgusci dio. Cista logika: celije iz izvora gustoce predaju se izvana.
import { cellSize, encode } from '../../public/js/geohash.js';
import { validLat, validLon } from '../../lib/validate.js';
import { riskFor } from '../../public/js/risk.js';

const PRECISION = 7;
export const HALF_WIDTH_M = 150; // pojas sa svake strane rute
export const GRID_M = 200;
export const MAX_ROUTE_M = 30_000;
const MAX_CELLS = 4000;
// celija bez broja (LOW_DENSITY) nije prazna: racuna se kao da u njoj ima ovoliko ljudi.
// Pravi prag privatnosti treba saznati od operatora.
export const LOW_ASSUMED_PEOPLE = 9;
const M_PER_DEG = 111_320;

// tocke u kojima se ocjenjuje gustoca: mreza po pojasu oko dionica i krug oko svake tocke rute
function samplePoints(xy, halfM, stepM) {
  const out = [];
  const spread = (from, to) => {
    const n = Math.max(1, Math.ceil((to - from) / stepM));
    return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  };
  const across = halfM > 0 ? spread(-halfM, halfM) : [0];
  for (let i = 1; i < xy.length; i++) {
    const [a, b] = [xy[i - 1], xy[i]];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (!length) continue;
    const ux = (b.x - a.x) / length;
    const uy = (b.y - a.y) / length;
    for (const s of spread(0, length)) {
      for (const t of across) {
        out.push({ leg: i - 1, x: a.x + ux * s - uy * t, y: a.y + uy * s + ux * t });
      }
    }
  }
  xy.forEach((p, i) => {
    const legs = [i - 1, i].filter((l) => l >= 0 && l < xy.length - 1);
    for (const dx of across) {
      for (const dy of across) {
        if (Math.hypot(dx, dy) > halfM) continue;
        for (const leg of legs) out.push({ leg, x: p.x + dx, y: p.y + dy });
      }
    }
  });
  return out;
}

// za svaku tocku: koje celije prekriva njezin kvadrat mreze i s kolikim udjelom celije
export function planFootprint(points) {
  if (points.some((p) => !validLat(p.lat) || !validLon(p.lon))) return { error: 'neispravna ruta' };
  const gridM = GRID_M;
  const halfM = HALF_WIDTH_M;
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const lon0 = points[0].lon;
  const mx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180);
  const xy = points.map((p) => ({ x: (p.lon - lon0) * mx, y: (p.lat - lat0) * M_PER_DEG }));
  const length = xy.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - xy[i].x, p.y - xy[i].y), 0);
  if (length > MAX_ROUTE_M) return { error: `ruta je dulja od ${MAX_ROUTE_M / 1000} km` };

  const size = cellSize(PRECISION);
  const cellW = size.lon * mx;
  const cellH = size.lat * M_PER_DEG;
  const geohashes = [];
  const index = new Map(); // "ix,iy" -> redni broj celije
  const cellAt = (ix, iy) => {
    const key = `${ix},${iy}`;
    let i = index.get(key);
    if (i === undefined) {
      i = geohashes.length;
      geohashes.push(encode((iy + 0.5) * size.lat - 90, (ix + 0.5) * size.lon - 180, PRECISION));
      index.set(key, i);
    }
    return i;
  };
  // zapadni/juzni rub celije u metrima
  const west = (ix) => (ix * size.lon - 180 - lon0) * mx;
  const south = (iy) => (iy * size.lat - 90 - lat0) * M_PER_DEG;
  const column = (x) => Math.floor((lon0 + x / mx + 180) / size.lon);
  const row = (y) => Math.floor((lat0 + y / M_PER_DEG + 90) / size.lat);

  const samples = [];
  for (const p of samplePoints(xy, halfM, gridM / 4)) {
    const [x0, x1] = [p.x - gridM / 2, p.x + gridM / 2];
    const [y0, y1] = [p.y - gridM / 2, p.y + gridM / 2];
    const parts = [];
    for (let ix = column(x0); ix <= column(x1); ix++) {
      const w = Math.min(x1, west(ix) + cellW) - Math.max(x0, west(ix));
      if (w <= 0) continue;
      for (let iy = row(y0); iy <= row(y1); iy++) {
        const h = Math.min(y1, south(iy) + cellH) - Math.max(y0, south(iy));
        if (h > 0) parts.push([cellAt(ix, iy), (w * h) / (cellW * cellH)]);
      }
    }
    if (geohashes.length > MAX_CELLS) {
      return { error: 'područje je preveliko: skrati rutu' };
    }
    samples.push({
      leg: p.leg,
      lat: lat0 + p.y / M_PER_DEG,
      lon: lon0 + p.x / mx,
      parts,
    });
  }
  if (!samples.length) return { error: 'ruta nema duljinu' };
  return { gridM, halfM, legs: points.length - 1, geohashes, samples };
}

// najveca usrednjena gustoca za jedan sat; cells su zapisi redom kao plan.geohashes
export function densityAlong(plan, cells) {
  const km2 = (plan.gridM / 1000) ** 2;
  const legs = new Array(plan.legs).fill(0);
  const max = { perKm2: 0, lat: plan.samples[0].lat, lon: plan.samples[0].lon };
  let incomplete = false;
  for (const s of plan.samples) {
    let people = 0;
    for (const [i, share] of s.parts) {
      const c = cells[i];
      if (!c || c.dataType === 'NO_DATA') incomplete = true;
      else if (c.dataType === 'LOW_DENSITY') people += LOW_ASSUMED_PEOPLE * share;
      else people += c.pplDensity * share;
    }
    const perKm2 = people / km2;
    legs[s.leg] = Math.max(legs[s.leg], perKm2);
    if (perKm2 > max.perKm2) Object.assign(max, { perKm2, lat: s.lat, lon: s.lon });
  }
  return { max, legs, incomplete };
}

export const grade = (perKm2) => ({ perKm2: Math.round(perKm2), risk: riskFor(perKm2).key });
