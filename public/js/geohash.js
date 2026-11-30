// Geohash (cista logika, bez DOM-a): oblik u kojem CAMARA Population Density Data vraca celije.
// Koriste je i backend (simulacija operatora) i sucelje (crtanje celija); testira se s `npm test`.

const BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';

// velicina celije u stupnjevima: neparni bitovi idu duzini, parni sirini
export function cellSize(precision) {
  const bits = precision * 5;
  return { lat: 180 / 2 ** Math.floor(bits / 2), lon: 360 / 2 ** Math.ceil(bits / 2) };
}

export function encode(lat, lon, precision) {
  const range = { lat: [-90, 90], lon: [-180, 180] };
  let hash = '';
  let bits = 0;
  let value = 0;
  let isLon = true;
  while (hash.length < precision) {
    const r = isLon ? range.lon : range.lat;
    const mid = (r[0] + r[1]) / 2;
    const upper = (isLon ? lon : lat) >= mid;
    r[upper ? 0 : 1] = mid;
    value = value * 2 + (upper ? 1 : 0);
    isLon = !isLon;
    if (++bits === 5) {
      hash += BASE32[value];
      bits = 0;
      value = 0;
    }
  }
  return hash;
}

// rubovi celije; null za neispravan geohash
export function bounds(hash) {
  const range = { lat: [-90, 90], lon: [-180, 180] };
  let isLon = true;
  for (const ch of String(hash)) {
    const value = BASE32.indexOf(ch);
    if (value < 0) return null;
    for (let bit = 4; bit >= 0; bit--) {
      const r = isLon ? range.lon : range.lat;
      r[(value >> bit) & 1 ? 0 : 1] = (r[0] + r[1]) / 2;
      isLon = !isLon;
    }
  }
  return { south: range.lat[0], north: range.lat[1], west: range.lon[0], east: range.lon[1] };
}

// raspon rednih brojeva celija koje pokrivaju pravokutnik
function indexRange({ west, south, east, north }, precision) {
  const size = cellSize(precision);
  return {
    size,
    x0: Math.floor((west + 180) / size.lon),
    x1: Math.floor((east + 180) / size.lon),
    y0: Math.floor((south + 90) / size.lat),
    y1: Math.floor((north + 90) / size.lat),
  };
}

export function countCells(box, precision) {
  const { x0, x1, y0, y1 } = indexRange(box, precision);
  return (x1 - x0 + 1) * (y1 - y0 + 1);
}

export function cellsForBox(box, precision) {
  const { size, x0, x1, y0, y1 } = indexRange(box, precision);
  const out = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      out.push(encode((y + 0.5) * size.lat - 90, (x + 0.5) * size.lon - 180, precision));
    }
  }
  return out;
}

export function areaKm2({ west, south, east, north }) {
  const kmPerDeg = 111.32;
  const midLat = (((south + north) / 2) * Math.PI) / 180;
  return (north - south) * kmPerDeg * ((east - west) * kmPerDeg * Math.cos(midLat));
}
