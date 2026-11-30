// Gustoca SIM-ova (trenutno simulacija, vidi server/density/):
//   GET /api/density?west=&south=&east=&north=&offset=  -> celije za jedan sat
//   GET /api/density/zones                              -> trenutni broj uredjaja po zonama
//   POST /api/density/route                             -> rizik na tlu duz rute po gustoci
import { num } from '../../lib/validate.js';
import { BODY_LIMIT_SMALL, DENSITY_SOURCE } from '../config.js';
import { sendJson, hasAppHeader, readJson } from '../http.js';
import { routes, zones } from '../data.js';
import { densityAlong, grade, planFootprint } from '../density/route.js';
import { MAX_OFFSET_H, hourSlot, planCells, sourceFor, zoneToArea } from '../density/index.js';

// jedna ruta, jedan sat polaska i pregled prognoze za sljedeca 24 sata
async function routeRisk({ req, res }, source) {
  if (!hasAppHeader(req)) return sendJson(res, { error: 'zabranjeno' }, 403);
  const parsed = await readJson(req, BODY_LIMIT_SMALL);
  if (parsed.error) return sendJson(res, { error: parsed.error }, parsed.status);
  const route = routes.find((r) => r.id === parsed.body.routeId);
  if (!route) return sendJson(res, { error: 'ruta nije pronađena' }, 404);
  const now = Date.now();
  const slot = hourSlot(Number(parsed.body.offset ?? 1), now);
  if (!slot) return sendJson(res, { error: 'neispravan sat' }, 400);
  const plan = planFootprint(route.points);
  if (plan.error) return sendJson(res, { error: plan.error }, 400);

  const cellsFor = (when) => {
    const answer = source.populationDensity({ geohashes: plan.geohashes, ...when }, now);
    return answer.timedPopulationDensityData[0]?.cellPopulationDensityData || [];
  };
  const cells = cellsFor(slot);
  const result = densityAlong(plan, cells);
  const hours = Array.from({ length: MAX_OFFSET_H }, (_, i) => {
    const when = hourSlot(i + 1, now);
    const at = densityAlong(plan, cellsFor(when));
    return { offset: i + 1, startTime: when.startTime, ...grade(at.max.perKm2) };
  });
  return sendJson(res, {
    source: DENSITY_SOURCE,
    ...slot,
    halfWidthM: plan.halfM,
    incomplete: result.incomplete,
    worst: { lat: result.max.lat, lon: result.max.lon, ...grade(result.max.perKm2) },
    legs: result.legs.map(grade),
    hours,
    cells,
  });
}

export async function handleDensity(ctx) {
  const { req, res, url } = ctx;
  if (url.pathname === '/api/density/route' && req.method === 'POST') {
    const source = sourceFor(DENSITY_SOURCE);
    if (!source) return sendJson(res, { error: 'gustoća je isključena' }, 404);
    return routeRisk(ctx, source);
  }
  if (url.pathname !== '/api/density' && url.pathname !== '/api/density/zones') return false;
  if (req.method !== 'GET') return false;
  const source = sourceFor(DENSITY_SOURCE);
  if (!source) return sendJson(res, { error: 'gustoća je isključena' }, 404);

  if (url.pathname === '/api/density/zones') {
    const rows = zones.map((z) => {
      const { area, approximated } = zoneToArea(z);
      return { id: z.id, name: z.name, approximated, ...source.regionDeviceCount({ area }) };
    });
    return sendJson(res, { source: DENSITY_SOURCE, zones: rows });
  }

  const q = url.searchParams;
  const slot = hourSlot(Number(q.get('offset') ?? -1));
  if (!slot) return sendJson(res, { error: 'neispravan sat' }, 400);
  const box = Object.fromEntries(['west', 'south', 'east', 'north'].map((k) => [k, num(q.get(k))]));
  const plan = planCells(box);
  if (plan.error) return sendJson(res, { error: plan.error }, 400);
  return sendJson(res, {
    source: DENSITY_SOURCE,
    precision: plan.precision,
    ...slot,
    ...source.populationDensity({ geohashes: plan.geohashes, ...slot }),
  });
}
