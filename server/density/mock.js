// SIMULACIJA operatora: vraca izmisljene brojke u istom obliku kao CAMARA Population Density Data
// i Region Device Count
//
// Da lici na operatorske podatke, a ne na glatku mapu:
//  - polozaj se zna samo do podrucja bazne stanice (gusto u gradu, rijetko izvan), pa susjedne
//    celije imaju gotovo istu vrijednost i nastaju nepravilne mrlje
//  - u parkovima, na jezeru, rijeci i planini gotovo nema ljudi
//  - premalo ljudi u celiji -> LOW_DENSITY (zastita privatnosti)
//  - raspon procjene siri je za male brojeve i za daljnju prognozu
import { areaKm2, bounds } from '../../public/js/geohash.js';
import { zoneContains } from '../../public/js/geo.js';

const PRIVACY_THRESHOLD = 20; // ispod toga operator ne otkriva broj uredjaja u podrucju
const CELL_THRESHOLD = 10; // isto za jednu celiju (k-anonimnost)
// razmak zamisljenih baznih stanica u stupnjevima sirine (oko 450 m i 2.8 km)
const URBAN_SPACING = 0.004;
const RURAL_SPACING = 0.025;
const URBAN_FROM = 1200; // ljudi po km2 od kojih se racuna gusta mreza
// mjesta gdje gotovo nema ljudi: [sirina, duzina, polumjer km]
const EMPTY = [
  [45.828, 16.019, 0.7], // Maksimir
  [45.781, 15.922, 0.9], // Jarun
  [45.899, 15.949, 4.5], // Medvednica
];
const RIVER = [
  // Sava kroz Zagreb
  [45.808, 15.86],
  [45.793, 15.92],
  [45.783, 15.97],
  [45.776, 16.02],
  [45.768, 16.09],
];
const RIVER_HALF_KM = 0.2;
const DEVICES_PER_PERSON = 1.15;
// grubi pravokutnik "pokrivenosti" simuliranog operatora
const COVERAGE = { south: 42.3, north: 46.6, west: 13.4, east: 19.5 };

// zarista: [sirina, duzina, ljudi po km2 u vrhu, polumjer km, vrsta]
const HOTSPOTS = [
  [45.805, 15.98, 3000, 7.0, 'home'], // Zagreb, siri grad
  [45.8131, 15.9775, 11000, 1.6, 'center'], // Zagreb, centar
  [45.8005, 15.995, 9000, 1.3, 'work'], // Radnicka / Heinzelova
  [45.7775, 15.9805, 10000, 2.0, 'home'], // Novi Zagreb
  [45.8, 15.913, 8000, 2.2, 'home'], // Tresnjevka / Spansko
  [45.827, 16.045, 7000, 2.0, 'home'], // Dubrava
  [45.7429, 16.0688, 2500, 1.0, 'work'], // zracna luka
  [43.5081, 16.4402, 8000, 2.5, 'center'], // Split
  [45.3271, 14.4422, 6000, 2.0, 'center'], // Rijeka
  [45.555, 18.6955, 5000, 2.0, 'center'], // Osijek
];
const RURAL_BASE = 150; // ljudi po km2 izvan zarista

const inCoverage = (lat, lon) =>
  lat >= COVERAGE.south && lat <= COVERAGE.north && lon >= COVERAGE.west && lon <= COVERAGE.east;

// udio vrsnog broja ljudi po lokalnom satu
function daily(kind, hour) {
  const day = Math.max(0, Math.sin(((hour - 6) / 14) * Math.PI)); // 6-20 h, vrh u 13 h
  if (kind === 'work') return 0.12 + 0.88 * day;
  if (kind === 'home') return 1 - 0.55 * day;
  return 0.25 + 0.75 * Math.max(day, hour >= 19 && hour <= 23 ? 0.6 : 0);
}

function noise(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000; // 0..1
}

const hourFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/Zagreb',
});
const localHour = (date) => Number(hourFormat.format(date));

const kmBetween = (lat1, lon1, lat2, lon2) =>
  Math.hypot((lat1 - lat2) * 111.32, (lon1 - lon2) * 111.32 * Math.cos((lat1 * Math.PI) / 180));

// udaljenost tocke od duzine, u km (ravninska aproksimacija)
function kmToSegment(lat, lon, [aLat, aLon], [bLat, bLon]) {
  const k = Math.cos((lat * Math.PI) / 180);
  const dx = (bLon - aLon) * k;
  const dy = bLat - aLat;
  const along = ((lon - aLon) * k * dx + (lat - aLat) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return kmBetween(lat, lon, aLat + t * (bLat - aLat), aLon + t * (bLon - aLon));
}

function landFactor(lat, lon) {
  if (EMPTY.some(([eLat, eLon, r]) => kmBetween(lat, lon, eLat, eLon) < r)) return 0.04;
  const onRiver = RIVER.slice(1).some((b, i) => kmToSegment(lat, lon, RIVER[i], b) < RIVER_HALF_KM);
  return onRiver ? 0.08 : 1;
}

// najbliza zamisljena bazna stanica: mreza s nasumicno pomaknutim cvorovima
function station(lat, lon, spacing) {
  const k = Math.cos((45 * Math.PI) / 180);
  const row = Math.floor(lat / spacing);
  const col = Math.floor((lon * k) / spacing);
  let best = null;
  for (let r = row - 1; r <= row + 1; r++) {
    for (let c = col - 1; c <= col + 1; c++) {
      const id = `${spacing}:${r}:${c}`;
      const sLat = (r + noise(`${id}:y`)) * spacing;
      const sLon = ((c + noise(`${id}:x`)) * spacing) / k;
      const d = kmBetween(lat, lon, sLat, sLon);
      if (!best || d < best.d) best = { id, lat: sLat, lon: sLon, d };
    }
  }
  return best;
}

// sto bi operator "znao": gustoca na mjestu stanice, jednako rasporedjena po njezinom podrucju
function observed(lat, lon, hour, time) {
  const dense = smoothDensity(lat, lon, hour) >= URBAN_FROM;
  const s = station(lat, lon, dense ? URBAN_SPACING : RURAL_SPACING);
  const lasting = 0.03 + 1.4 * noise(s.id) ** 2; // neka podrucja su gotovo prazna
  const hourly = 0.85 + 0.3 * noise(`${s.id}:${time}`);
  return smoothDensity(s.lat, s.lon, hour) * lasting * hourly * landFactor(lat, lon);
}

function smoothDensity(lat, lon, hour) {
  let total = RURAL_BASE;
  for (const [hLat, hLon, peak, radiusKm, kind] of HOTSPOTS) {
    const dy = (lat - hLat) * 111.32;
    const dx = (lon - hLon) * 111.32 * Math.cos((hLat * Math.PI) / 180);
    const d2 = (dx * dx + dy * dy) / (radiusKm * radiusKm);
    if (d2 < 12) total += peak * daily(kind, hour) * Math.exp(-d2);
  }
  return total;
}

function cell(geohash, time, hour, hoursAhead) {
  const b = bounds(geohash);
  const lat = (b.south + b.north) / 2;
  const lon = (b.west + b.east) / 2;
  if (!inCoverage(lat, lon)) return { geohash, dataType: 'NO_DATA' };
  const ownVariation = 0.9 + 0.2 * noise(`${geohash}${time}`);
  const people = Math.round(observed(lat, lon, hour, time) * areaKm2(b) * ownVariation);
  if (people < CELL_THRESHOLD) return { geohash, dataType: 'LOW_DENSITY' };
  // prognoza je to nesigurnija sto je dalje; mali brojevi su nesigurniji od velikih
  const forecast = hoursAhead >= 0 ? 0.15 + 0.01 * hoursAhead : 0;
  const spread = Math.min(0.9, 0.15 + 1 / Math.sqrt(people) + forecast);
  return {
    geohash,
    dataType: 'DENSITY_ESTIMATION',
    pplDensity: people,
    minPplDensity: Math.round(people * (1 - spread)),
    maxPplDensity: Math.round(people * (1 + spread)),
  };
}

// jedan sat (CAMARA PopulationDensityResponse) za zadane geohash celije
export function populationDensity({ geohashes, startTime, endTime }, now = Date.now()) {
  const start = new Date(startTime);
  const hoursAhead = (start.getTime() - now) / 3600_000; // negativno = povijest
  const hour = localHour(start); // isti za sve celije
  const cells = geohashes.map((g) => cell(g, start.getTime(), hour, hoursAhead));
  const outside = cells.filter((c) => c.dataType === 'NO_DATA').length;
  if (outside === cells.length)
    return { status: 'AREA_NOT_SUPPORTED', timedPopulationDensityData: [] };
  return {
    status: outside ? 'PART_OF_AREA_NOT_SUPPORTED' : 'SUPPORTED_AREA',
    timedPopulationDensityData: [{ startTime, endTime, cellPopulationDensityData: cells }],
  };
}

const SAMPLES = 24; // mreza tocaka po stranici za priblizni integral gustoce

// trenutni broj uredjaja u podrucju (CAMARA RegionDeviceCountResponse)
export function regionDeviceCount({ area }, now = Date.now()) {
  let box;
  let zone;
  if (area.areaType === 'CIRCLE') {
    const dLat = area.radius / 111320;
    const dLon = dLat / Math.cos((area.center.latitude * Math.PI) / 180);
    const { latitude: lat, longitude: lon } = area.center;
    box = { south: lat - dLat, north: lat + dLat, west: lon - dLon, east: lon + dLon };
    zone = { type: 'circle', center: { lat, lon }, radiusM: area.radius };
  } else {
    const points = area.boundary.map((p) => ({ lat: p.latitude, lon: p.longitude }));
    const lats = points.map((p) => p.lat);
    const lons = points.map((p) => p.lon);
    box = {
      south: Math.min(...lats),
      north: Math.max(...lats),
      west: Math.min(...lons),
      east: Math.max(...lons),
    };
    zone = { type: 'polygon', points };
  }
  const hour = localHour(new Date(now));
  let inside = 0;
  let covered = 0;
  let sum = 0;
  for (let i = 0; i < SAMPLES; i++) {
    for (let j = 0; j < SAMPLES; j++) {
      const lat = box.south + ((i + 0.5) / SAMPLES) * (box.north - box.south);
      const lon = box.west + ((j + 0.5) / SAMPLES) * (box.east - box.west);
      if (!zoneContains(zone, lat, lon)) continue;
      inside++;
      if (!inCoverage(lat, lon)) continue;
      covered++;
      sum += observed(lat, lon, hour, Math.floor(now / 3600_000));
    }
  }
  if (!inside || covered / inside < 0.5) return { status: 'AREA_NOT_SUPPORTED' };
  const km2 = areaKm2(box) * (covered / (SAMPLES * SAMPLES));
  const count = Math.round((sum / covered) * km2 * DEVICES_PER_PERSON);
  if (count < PRIVACY_THRESHOLD) return { status: 'DENSITY_BELOW_PRIVACY_THRESHOLD' };
  return { count, status: covered === inside ? 'SUPPORTED_AREA' : 'PART_OF_AREA_NOT_SUPPORTED' };
}
