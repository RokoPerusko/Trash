// Oznake na karti: ikona po vrsti objekta i plocica s nazivom, nacrtane na jednom platnu.
// Cesiumovi natpisi se namjerno ne koriste: grade se citanjem piksela s platna, a preglednici sa
// zastitom od otiska (npr. Brave) tada dodaju sum, pa natpis postane zrnata crna kutija.

const SCALE = 2; // ostro i na gustim zaslonima
const FONT = '600 12px system-ui, -apple-system, sans-serif';
const CHIP_H = 20;
const ICON = 34; // kvadrat u kojem je ikona
const GAP = 2;
const MAX_CHARS = 24;
const INK = 'rgba(15, 20, 32, 0.92)';

// simboli u koordinatama 24 x 24, crtaju se potezom
const GLYPHS = {
  point: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  phone: 'M9 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 17.5h2',
  drone:
    'M9.5 9.5l5 5M14.5 9.5l-5 5M10 10H9a3.5 3.5 0 1 1 1-3.5zM14 10h1a3.5 3.5 0 1 0-1-3.5zM10 14H9a3.5 3.5 0 1 0 1 3.5zM14 14h1a3.5 3.5 0 1 1-1 3.5z',
  plane:
    'M12 3c.9 0 1.5.9 1.5 2v4l7 4.5v2l-7-2v4.5l2 1.5v1.5l-3.5-1l-3.5 1v-1.5l2-1.5v-4.500l-7 2v-2l7-4.500V5c0-1.100.6-2 1.500-2z',
  boat: 'M4 14h16l-2.500 5h-11zM12 3v11M12 4l6 7h-6',
  cross: 'M12 5v14M5 12h14',
  route:
    'M6 21a2.500 2.500 0 1 0 0-5a2.500 2.500 0 0 0 0 5zM18 8a2.500 2.500 0 1 0 0-5a2.500 2.500 0 0 0 0 5zM8.500 18.500H15a3.500 3.500 0 0 0 0-7H9a3.500 3.500 0 0 1 0-7h6.500',
  zone: 'M12 3l7.800 4.500v9L12 21l-7.800-4.500v-9z',
  ruler: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  warning: 'M12 4l9 16H3zM12 10v4M12 17v.5',
};

// oblik podloge govori sto je objekt: igla = postavljen marker, zaobljeni kvadrat = uredjaj,
// krug = ono sto leti ili plovi
const FORMS = { marker: 'pin', device: 'square' };

const cache = new Map();

function canvas(width, height) {
  const el = document.createElement('canvas');
  el.width = Math.ceil(width * SCALE);
  el.height = Math.ceil(height * SCALE);
  const g = el.getContext('2d');
  g.scale(SCALE, SCALE);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  return [el, g];
}

function glyph(g, name, cx, cy, size, color = '#fff', width = 2) {
  g.save();
  g.translate(cx - size / 2, cy - size / 2);
  g.scale(size / 24, size / 24);
  g.strokeStyle = color;
  g.lineWidth = width;
  g.stroke(new Path2D(GLYPHS[name]));
  g.restore();
}

const shorten = (text) => {
  const s = String(text ?? '');
  return s.length > MAX_CHARS ? `${s.slice(0, MAX_CHARS - 1)}…` : s;
};

let ruler = null; // stvara se tek u pregledniku, da se modul moze uvesti i u testovima
function measure(text) {
  if (!ruler) {
    ruler = document.createElement('canvas').getContext('2d');
    ruler.font = FONT;
  }
  return Math.ceil(ruler.measureText(text).width);
}

const chipWidth = (text, withGlyph) => measure(text) + (withGlyph ? 28 : 16);

function chip(g, x, y, text, color, glyphName) {
  const width = chipWidth(text, !!glyphName);
  g.beginPath();
  g.roundRect(x + 0.75, y + 0.75, width - 1.5, CHIP_H - 1.5, CHIP_H / 2);
  g.fillStyle = INK;
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = 1.5;
  g.stroke();
  if (glyphName) glyph(g, glyphName, x + 13, y + CHIP_H / 2, 13, color, 2.4);
  g.font = FONT;
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.fillText(text, x + (glyphName ? 21 : 8), y + CHIP_H / 2 + 0.5);
}

function remember(key, build) {
  let value = cache.get(key);
  if (!value) {
    if (cache.size > 1500) cache.clear();
    value = build();
    cache.set(key, value);
  }
  return value;
}

// koji simbol: vrsta objekta, a za marker i sto on oznacava (CoT tip)
export function glyphFor(kind, cotType = '') {
  if (kind === 'device') return 'phone';
  if (kind === 'uav') return 'drone';
  if (kind === 'aircraft') return 'plane';
  if (kind === 'vessel') return 'boat';
  if (kind === 'casevac') return 'cross';
  if (/^a-.-A-M-[A-Z]-Q/.test(cotType || '')) return 'drone';
  if (/^a-.-A/.test(cotType || '')) return 'plane';
  if (/^a-.-S/.test(cotType || '')) return 'boat';
  return 'point';
}

// ikona objekta s nazivom iznad. Vraca sliku, mjere i pomak da sidro padne na polozaj.
export function objectImage({ kind, type, color, name, selected, course, compact }) {
  const form = FORMS[kind] || 'circle';
  const symbol = glyphFor(kind, type);
  // smjer kretanja zaokruzen na 15 stupnjeva, da se ne stvara nova slika za svaki pomak
  const heading =
    form !== 'pin' && Number.isFinite(course) ? (Math.round(course / 15) * 15) % 360 : null;
  const text = compact ? '' : shorten(name); // izdaleka samo ikona
  const key = ['o', form, symbol, color, text, !!selected, heading].join('|');
  return remember(key, () => {
    const width = Math.max(ICON + 8, text ? chipWidth(text) : 0);
    const top = text ? CHIP_H + GAP : 2;
    const height = top + ICON + (form === 'pin' ? 0 : 4);
    const [el, g] = canvas(width, height);
    const cx = width / 2;
    if (text) chip(g, (width - chipWidth(text)) / 2, 0, text, color);
    const cy = form === 'pin' ? top + 13 : top + ICON / 2 + 2;

    const body = (grow) => {
      g.beginPath();
      if (form === 'pin') {
        const r = 11.5 + grow;
        g.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 0.25);
        g.lineTo(cx, top + ICON - 1 + grow / 2);
        g.closePath();
      } else if (form === 'square') {
        const s = 12 + grow;
        g.roundRect(cx - s, cy - s, s * 2, s * 2, 7 + grow);
      } else {
        g.arc(cx, cy, 13 + grow, 0, Math.PI * 2);
      }
    };
    g.shadowColor = 'rgba(0, 0, 0, 0.45)';
    g.shadowBlur = 4;
    body(0);
    g.fillStyle = color;
    g.fill();
    g.shadowColor = 'transparent';
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.stroke();
    if (selected) {
      body(3);
      g.strokeStyle = '#2f86ff';
      g.lineWidth = 2.5;
      g.stroke();
    }
    if (heading !== null) {
      g.save();
      g.translate(cx, cy);
      g.rotate((heading * Math.PI) / 180);
      g.beginPath();
      g.moveTo(0, -19);
      g.lineTo(5, -13);
      g.lineTo(-5, -13);
      g.closePath();
      g.fillStyle = '#fff';
      g.strokeStyle = INK;
      g.lineWidth = 1;
      g.fill();
      g.stroke();
      g.restore();
    }
    // tamna podloga ispod simbola: bijeli simbol je citljiv i na svijetlim bojama
    g.beginPath();
    g.arc(cx, cy, 9, 0, Math.PI * 2);
    g.fillStyle = INK;
    g.fill();
    glyph(g, symbol, cx, cy, 15, '#fff', symbol === 'cross' ? 3.5 : 2);

    // igla: vrh je na polozaju; ostalo: sredina ikone
    const offsetY = form === 'pin' ? 0 : height - cy;
    return { image: el, width, height, offsetY };
  });
}

// samostalna plocica s nazivom (ruta, zona, linija, upozorenje)
export function chipImage(text, { color, glyph: glyphName }) {
  const short = shorten(text);
  return remember(['c', glyphName, color, short].join('|'), () => {
    const width = chipWidth(short, true);
    const [el, g] = canvas(width, CHIP_H);
    chip(g, 0, 0, short, color, glyphName);
    return { image: el, width, height: CHIP_H, offsetY: 0 };
  });
}

// redni broj tocke rute
export function numberImage(number, color) {
  return remember(`n|${number}|${color}`, () => {
    const size = 20;
    const [el, g] = canvas(size, size);
    g.beginPath();
    g.arc(size / 2, size / 2, size / 2 - 1.5, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.stroke();
    g.font = '700 10px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 2.5;
    g.strokeStyle = INK;
    g.strokeText(String(number), size / 2, size / 2 + 0.5);
    g.fillStyle = '#fff';
    g.fillText(String(number), size / 2, size / 2 + 0.5);
    return { image: el, width: size, height: size, offsetY: 0 };
  });
}

// tocka ili prsten. Koristi se umjesto Cesiumovih tocaka (point): one priljubljene uz teren
// preuzimaju reciklirani billboard i zadrze velicinu uklonjene plocice, pa se razvuku.
export function dotImage(color, { size = 12, outline = '#fff', hollow = false } = {}) {
  return remember(['d', color, outline, size, hollow].join('|'), () => {
    const total = size + 6;
    const [el, g] = canvas(total, total);
    g.beginPath();
    g.arc(total / 2, total / 2, size / 2, 0, Math.PI * 2);
    if (hollow) {
      g.strokeStyle = color;
      g.lineWidth = 4;
    } else {
      g.fillStyle = color;
      g.fill();
      g.strokeStyle = outline;
      g.lineWidth = 2;
    }
    g.stroke();
    return { image: el, width: total, height: total, offsetY: 0 };
  });
}

// postavke za tocku: sidro je u sredini
export const dot = (Cesium, color, options, extra = {}) =>
  billboard(Cesium, dotImage(color, options), {
    verticalOrigin: Cesium.VerticalOrigin.CENTER,
    ...extra,
  });

// postavke Cesium billboarda za gornje slike
export function billboard(Cesium, art, extra = {}) {
  return {
    image: art.image,
    width: art.width,
    height: art.height,
    pixelOffset: new Cesium.Cartesian2(0, art.offsetY),
    verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
    heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
    ...extra,
  };
}
