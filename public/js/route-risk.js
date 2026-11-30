// Rizik na tlu duz rute drona, samo prema gustoci ljudi: izbor rute, razina rizika i pojas na
// karti. Racuna server (POST /api/density/route).
import { $, el, clear, api } from './util.js';
import { corridorOutline, formatDistance, routeLegs } from './geo.js';
import { billboard, chipImage, dot } from './map-icons.js';
import { RISK_LEVELS } from './risk.js';

const WORST_COLOR = '#f5b942';
const whole = (n) => n.toLocaleString('hr-HR');
const levelName = (key) => RISK_LEVELS.find((l) => l.key === key)?.label || '—';
const hourText = (iso) =>
  new Date(iso).toLocaleString('hr-HR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

export function createRouteRisk(app, layer) {
  const { Cesium, viewer } = app.map;
  let drawn = [];
  let request = 0;
  let computed = null; // ruta za koju je prikazan rezultat: "id@vrijeme izmjene"
  let offset = 1; // sat polaska: 1 = sljedeci puni sat
  const version = (r) => `${r.id}@${r.updatedAt}`;

  function reset() {
    request++;
    computed = null;
    for (const e of drawn) viewer.entities.remove(e);
    drawn = [];
    clear($('riskResult'));
  }

  const note = (text) => el('p', { class: 'risk-note', text });

  function drawMap(route, data) {
    layer.draw(data.cells);
    const worst = Cesium.Cartesian3.fromDegrees(data.worst.lon, data.worst.lat);
    drawn.push(
      viewer.entities.add({
        // linija je uvijek iznad obojenih celija, pa se rub pojasa vidi
        polyline: {
          positions: corridorOutline(route.points, data.halfWidthM).map((p) =>
            Cesium.Cartesian3.fromDegrees(p.lon, p.lat),
          ),
          width: 3,
          material: Cesium.Color.WHITE,
          clampToGround: true,
        },
      }),
      // prsten oko najgusce tocke
      viewer.entities.add({
        position: worst,
        billboard: dot(Cesium, WORST_COLOR, { size: 26, hollow: true }),
      }),
      // ispod tocke, da ne prekrije naziv rute koji je iznad njezine prve tocke
      viewer.entities.add({
        position: worst,
        billboard: billboard(
          Cesium,
          chipImage('najgušće', { color: WORST_COLOR, glyph: 'warning' }),
          { pixelOffset: new Cesium.Cartesian2(0, 38) },
        ),
      }),
    );
  }

  function flyTo(route) {
    const points = route.points.map((p) => Cesium.Cartesian3.fromDegrees(p.lon, p.lat));
    const sphere = Cesium.BoundingSphere.fromPoints(points);
    viewer.camera.flyToBoundingSphere(sphere, {
      duration: 1,
      offset: new Cesium.HeadingPitchRange(
        0,
        Cesium.Math.toRadians(-70),
        Math.max(sphere.radius * 3.2, 900),
      ),
    });
  }

  function legTable(route, data) {
    const legs = routeLegs(route.points);
    return [
      el('div', { class: 'sub-h', text: 'Po dionicama' }),
      el(
        'table',
        { class: 'legs' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            ['Dionica', 'Duljina', 'Ljudi/km²', 'Rizik'].map((t) => el('th', { text: t })),
          ),
        ),
        el(
          'tbody',
          {},
          data.legs.map((l, i) =>
            el(
              'tr',
              {},
              el('td', { text: `${i + 1} → ${i + 2}` }),
              el('td', { text: legs[i] ? formatDistance(legs[i].dist) : '—' }),
              el('td', { text: whole(l.perKm2) }),
              el('td', { text: levelName(l.risk) }),
            ),
          ),
        ),
      ),
    ];
  }

  function hoursStrip(data) {
    const top = Math.max(...data.hours.map((h) => h.perKm2), 1);
    const best = data.hours.reduce((a, b) => (b.perKm2 < a.perKm2 ? b : a));
    return [
      el('div', { class: 'sub-h', text: 'Sljedeća 24 sata' }),
      el(
        'div',
        { class: 'risk-hours' },
        data.hours.map((h) => {
          const label = `${hourText(h.startTime)}: ${whole(h.perKm2)} ljudi/km², ${levelName(h.risk)}`;
          return el('button', {
            type: 'button',
            class: h.startTime === data.startTime ? 'on' : '',
            style: `height:${Math.max(6, Math.round((h.perKm2 / top) * 100))}%`,
            title: label,
            'aria-label': label,
            onclick: () => {
              offset = h.offset;
              calculate();
            },
          });
        }),
      ),
      el('div', {
        class: 'cap',
        text: `Najmanje ljudi: ${hourText(best.startTime)}. Dodirni stupac za taj sat.`,
      }),
    ];
  }

  function show(route, data) {
    const box = clear($('riskResult'));
    if (data.incomplete) {
      box.append(note('Dio rute je izvan pokrivenosti, pa se rizik ne može ocijeniti.'));
      return;
    }
    const w = data.worst;
    box.append(
      el(
        'div',
        { class: `risk-card risk-${w.risk}` },
        el('b', { text: `${levelName(w.risk)} rizik` }),
        el('span', {
          text: `Najviše ${whole(w.perKm2)} ljudi/km² · ${hourText(data.startTime)}`,
        }),
      ),
      ...(data.legs.length > 1 ? legTable(route, data) : []),
      ...hoursStrip(data),
    );
    drawMap(route, data);
  }

  const chosen = () => app.routes.list().find((r) => r.id === $('riskRoute').value);

  async function calculate({ fly = false } = {}) {
    const route = chosen();
    reset();
    layer.removeLayer();
    if (!route) return;
    computed = version(route);
    if (fly) flyTo(route);
    const mine = request;
    $('riskResult').append(note('Računam…'));
    try {
      const data = await api('POST', '/api/density/route', { routeId: route.id, offset });
      if (mine === request) show(route, data);
    } catch (e) {
      if (mine === request) clear($('riskResult')).append(note(e.message));
    }
  }

  // popis ruta; ako je prikazana ruta izmijenjena, racuna se ponovno, a obrisana se mice
  function refresh() {
    const routes = app.routes.list();
    const select = $('riskRoute');
    const current = select.value;
    clear(select).append(
      el('option', { value: '', text: routes.length ? 'Odaberi rutu…' : 'Nema ruta' }),
      ...routes.map((r) => el('option', { value: r.id, text: r.name })),
    );
    if (routes.some((r) => r.id === current)) select.value = current;
    if (!computed || !routes.some((r) => version(r) === computed)) {
      if (select.value) calculate();
      else if (computed) {
        reset();
        layer.removeLayer();
      }
    }
    if (!routes.length) {
      clear($('riskResult')).append(note('Nacrtaj rutu alatom "Ruta" na karti.'));
    } else if (!select.value) clear($('riskResult'));
  }

  function select(id) {
    refresh();
    $('riskRoute').value = id;
    calculate({ fly: true });
  }

  $('riskRoute').addEventListener('change', () => calculate({ fly: true }));

  return { refresh, select, clear: reset };
}
