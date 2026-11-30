// SORA 2.5, korak 2: intrinzicni razred rizika na tlu (iGRC). Cista logika, bez DOM-a.
// Izvor: JARUS SORA Main Body 2.5 (JAR doc 25), Tablica 2 (iGRC) i Tablica 4 (velicina mreze).
// Koriste je backend i sucelje, testira se s `npm test`.

// stupci: najveca dimenzija letjelice (m) i najveca brzina (m/s)
export const COLUMNS = [
  { dimensionM: 1, speedMs: 25 },
  { dimensionM: 3, speedMs: 35 },
  { dimensionM: 8, speedMs: 75 },
  { dimensionM: 20, speedMs: 120 },
  { dimensionM: 40, speedMs: 200 },
];

// redovi: gornja granica gustoce (ljudi/km2); null = izvan podrucja primjene SORA-e.
// Red "kontrolirano podrucje" nije ovdje jer se ono ne moze izracunati iz gustoce.
export const BANDS = [
  { below: 5, label: '< 5', igrc: [2, 3, 4, 5, 6] },
  { below: 50, label: '< 50', igrc: [3, 4, 5, 6, 7] },
  { below: 500, label: '< 500', igrc: [4, 5, 6, 7, 8] },
  { below: 5000, label: '< 5 000', igrc: [5, 6, 7, 8, 9] },
  { below: 50000, label: '< 50 000', igrc: [6, 7, 8, 9, 10] },
  { below: Infinity, label: '> 50 000', igrc: [7, 8, null, null, null] },
];

export const bandOf = (perKm2) => BANDS.find((b) => perKm2 < b.below) || BANDS.at(-1);

// { igrc } ili { igrc: null, reason } kad SORA ne pokriva tu kombinaciju
export function intrinsicGrc({ dimensionM, speedMs, lightweight = false, perKm2 }) {
  // do 250 g i do 25 m/s: iGRC 1 bez obzira na gustocu
  if (lightweight && speedMs <= 25) return { igrc: 1 };
  const column = COLUMNS.findIndex((c) => dimensionM <= c.dimensionM && speedMs <= c.speedMs);
  if (column < 0) return { igrc: null, reason: 'letjelica je veća ili brža od tablice' };
  const igrc = bandOf(perKm2).igrc[column];
  return igrc === null ? { igrc, reason: 'izvan područja primjene SORA-e' } : { igrc };
}

// predlozena velicina mreze za usrednjavanje gustoce prema najvecoj visini iznad tla (Tablica 4)
const GRIDS = [
  [152, 200],
  [305, 400],
  [762, 1000],
];
export const MAX_HEIGHT_M = GRIDS.at(-1)[0];
export const gridSizeFor = (heightM) => GRIDS.find(([max]) => heightM <= max)?.[1] ?? null;
