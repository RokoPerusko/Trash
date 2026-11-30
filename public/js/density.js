// Sloj gustoce SIM-ova: geohash celije po terenu, klizac po satima i broj uredjaja po zonama.
// Podaci dolaze iz /api/density u obliku CAMARA API-ja; dok nema operatora to je simulacija.
import { $, el, clear, api, prefs } from './util.js';
import { areaKm2, bounds } from './geohash.js';
import { createRouteRisk } from './route-risk.js';

// jedna boja (ljubicasta, da se ne mijesa s bojama objekata i alarma): gusce = tamnije i punije
export const LEVELS = [
  { from: 0, label: '< 500', color: '#d9d2f5', alpha: 0.35 },
  { from: 500, label: '500 – 2 tis.', color: '#b3a4ea', alpha: 0.45 },
  { from: 2000, label: '2 – 5 tis.', color: '#8c74dc', alpha: 0.55 },
  { from: 5000, label: '5 – 10 tis.', color: '#6a47c8', alpha: 0.65 },
  { from: 10000, label: '> 10 tis.', color: '#46209c', alpha: 0.75 },
];
export const levelOf = (perKm2) => LEVELS.findLast((l) => perKm2 >= l.from) || LEVELS[0];
const MOVE_DEBOUNCE_MS = 600;
const hourLabel = (iso) =>
  new Date(iso).toLocaleString('hr-HR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

export function createDensity(app) {
  const { Cesium, viewer } = app.map;
  let on = false;
  let primitive = null;
  let cells = new Map(); // geohash -> zapis iz odgovora
  let offset = -1;
  let timer = null;
  let request = 0;
  let view = 'route'; // 'route' = rizik duz rute, 'map' = gustoca vidljivog dijela

  // klizac preskace tekuci sat (CAMARA: samo cijela proslost ili cijela buducnost)
  const fromSlider = (v) => (v < 0 ? v : v + 1);

  function removeLayer() {
    if (primitive) viewer.scene.groundPrimitives.remove(primitive);
    primitive = null;
    cells = new Map();
  }

  function draw(list) {
    removeLayer();
    const instances = [];
    for (const c of list) {
      cells.set(c.geohash, c);
      if (c.dataType !== 'DENSITY_ESTIMATION') continue;
      const b = bounds(c.geohash);
      const level = levelOf(c.pplDensity / areaKm2(b));
      instances.push(
        new Cesium.GeometryInstance({
          id: `density:${c.geohash}`,
          geometry: new Cesium.RectangleGeometry({
            rectangle: Cesium.Rectangle.fromDegrees(b.west, b.south, b.east, b.north),
          }),
          attributes: {
            color: Cesium.ColorGeometryInstanceAttribute.fromColor(
              Cesium.Color.fromCssColorString(level.color).withAlpha(level.alpha),
            ),
          },
        }),
      );
    }
    if (!instances.length) return;
    primitive = viewer.scene.groundPrimitives.add(
      new Cesium.GroundPrimitive({
        geometryInstances: instances,
        appearance: new Cesium.PerInstanceColorAppearance({ flat: true }),
        classificationType: Cesium.ClassificationType.BOTH,
      }),
    );
  }

  // vidljivi dio karte, ogranicen oko sredista da nagnut pogled ne trazi pola drzave
  function viewBox() {
    const rect = viewer.camera.computeViewRectangle();
    if (!rect) return null;
    const canvas = viewer.scene.canvas;
    const middle = app.map.pickGround(
      new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2),
    );
    const deg = Cesium.Math.toDegrees;
    const box = {
      west: deg(rect.west),
      south: deg(rect.south),
      east: deg(rect.east),
      north: deg(rect.north),
    };
    if (!middle) return box;
    const c = Cesium.Cartographic.fromCartesian(middle);
    const range = Cesium.Cartesian3.distance(viewer.camera.positionWC, middle);
    const half = Math.min(Math.max(range, 1000), 150_000) / 111_320;
    const halfLon = half / Math.cos(c.latitude);
    return {
      west: Math.max(box.west, deg(c.longitude) - halfLon),
      south: Math.max(box.south, deg(c.latitude) - half),
      east: Math.min(box.east, deg(c.longitude) + halfLon),
      north: Math.min(box.north, deg(c.latitude) + half),
    };
  }

  const status = (text) => ($('densityStatus').textContent = text);

  const risk = createRouteRisk(app, { draw, removeLayer });

  function setView(next) {
    view = next;
    request++;
    clearTimeout(timer);
    risk.clear();
    removeLayer();
    $('riskView').hidden = view !== 'route';
    $('mapView').hidden = view !== 'map';
    $('mapExtra').hidden = view !== 'map';
    $('densityTabRoute').classList.toggle('on', view === 'route');
    $('densityTabMap').classList.toggle('on', view === 'map');
    $('densityStatus').textContent = '';
    if (!on) return;
    if (view === 'map') load();
    else risk.refresh();
  }

  async function load() {
    if (!on || view !== 'map') return;
    const box = viewBox();
    if (!box) return status('Spusti pogled prema tlu.');
    const mine = ++request;
    status('Učitavam…');
    try {
      const q = new URLSearchParams({ ...box, offset });
      const data = await api('GET', `/api/density?${q}`);
      if (mine !== request || !on) return;
      const slot = data.timedPopulationDensityData[0];
      draw(slot?.cellPopulationDensityData || []);
      $('densityTime').textContent =
        `${hourLabel(data.startTime)} – ${hourLabel(data.endTime)} · ${offset < 0 ? 'povijest' : 'prognoza'}`;
      $('densityCell').textContent = 'Dodirni ćeliju za brojke.';
      const empty =
        slot && slot.cellPopulationDensityData.every((c) => c.dataType === 'LOW_DENSITY');
      status(
        empty
          ? 'Ovdje je premalo ljudi za prikaz. Malo udalji kartu.'
          : data.status === 'AREA_NOT_SUPPORTED'
            ? 'Operator ne pokriva ovo područje.'
            : data.status === 'PART_OF_AREA_NOT_SUPPORTED'
              ? 'Dio područja je izvan pokrivenosti.'
              : '',
      );
    } catch (e) {
      if (mine !== request) return;
      removeLayer();
      $('densityTime').textContent = '—';
      $('densityCell').textContent = '';
      status(e.message);
    }
    loadZones(); // broj po zonama ne ovisi o tome koliko je karta priblizena
  }

  async function loadZones() {
    let rows;
    try {
      rows = (await api('GET', '/api/density/zones')).zones;
    } catch {
      return;
    }
    const list = clear($('densityZones'));
    if (!rows.length) {
      list.append(el('li', { class: 'empty', text: 'Nacrtaj zonu da vidiš broj uređaja u njoj.' }));
    }
    for (const z of rows) {
      const value = Number.isFinite(z.count)
        ? `${z.approximated ? '≈ ' : ''}${z.count.toLocaleString('hr-HR')}`
        : z.status === 'DENSITY_BELOW_PRIVACY_THRESHOLD'
          ? 'premalo za prikaz'
          : 'izvan pokrivenosti';
      list.append(
        el('li', {}, el('span', { class: 'grow', text: z.name }), el('b', { text: value })),
      );
    }
  }

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(load, MOVE_DEBOUNCE_MS);
  };

  function showCell(c) {
    if (!c) return;
    $('densityCell').textContent =
      c.dataType === 'DENSITY_ESTIMATION'
        ? `Ćelija ${c.geohash}: oko ${c.pplDensity} ljudi (${c.minPplDensity} – ${c.maxPplDensity})`
        : `Ćelija ${c.geohash}: premalo za prikaz`;
  }

  function set(next) {
    on = next;
    $('densityPanel').hidden = !on;
    $('toolDensity').classList.toggle('on', on);
    $('toolDensity').setAttribute('aria-pressed', String(on));
    prefs.set('density', on ? '1' : '0');
    setView(view);
  }

  const legend = $('densityLegend');
  for (const l of LEVELS) {
    legend.append(el('li', {}, el('i', { style: `background:${l.color}` }), l.label));
  }
  legend.append(el('li', {}, el('i', { class: 'none' }), 'bez boje: premalo ili nema podatka'));

  $('toolDensity').addEventListener('click', () => set(!on));
  $('densityClose').addEventListener('click', () => set(false));
  $('densitySlider').addEventListener('input', (e) => {
    offset = fromSlider(Number(e.target.value));
    schedule();
  });
  viewer.camera.moveEnd.addEventListener(() => on && view === 'map' && schedule());
  $('densityTabRoute').addEventListener('click', () => setView('route'));
  $('densityTabMap').addEventListener('click', () => setView('map'));
  viewer.canvas.addEventListener('click', (ev) => {
    if (!on || view !== 'map' || app.modes.current()) return;
    const rect = viewer.canvas.getBoundingClientRect();
    const picked = viewer.scene.pick(
      new Cesium.Cartesian2(ev.clientX - rect.left, ev.clientY - rect.top),
    );
    if (typeof picked?.id === 'string' && picked.id.startsWith('density:')) {
      showCell(cells.get(picked.id.slice('density:'.length)));
    }
  });

  if (!app.cfg.densitySource) $('toolDensity').hidden = true;
  else if (prefs.get('density') === '1') set(true);

  // iz detalja rute: otvori panel s tom rutom
  function openRoute(id) {
    if (!on) set(true);
    setView('route');
    risk.select(id);
  }

  const routesChanged = () => on && view === 'route' && risk.refresh();

  return { set, openRoute, routesChanged };
}
