// Vrste objekata na karti. Novu vrstu (npr. dron, vozilo) dodaje se ovdje: jedan unos u
// KINDS i jedno pravilo u RULES, a simbol na karti u map-icons.js. Ostatak aplikacije (popis,
// filteri, kartica detalja,
// alarmi) cita iste podatke, pa ne treba dirati ostali kod.

export const KINDS = {
  marker: { label: 'Marker', plural: 'Markeri', editable: true, history: false },
  device: { label: 'Uređaj', plural: 'Uređaji', editable: false, history: true },
  uav: {
    label: 'Dron',
    plural: 'Dronovi',

    editable: false,
    history: true,
    air: true,
  },
  aircraft: {
    label: 'Zrakoplov',
    plural: 'Zrakoplovi',

    editable: false,
    history: false,
    air: true,
  },
  vessel: {
    label: 'Plovilo',
    plural: 'Plovila',

    editable: false,
    history: false,
  },
  casevac: {
    label: 'CASEVAC',
    plural: 'CASEVAC',

    editable: false,
    history: false,
  },
};

// CoT tipovi bespilotnih letjelica: a-<afilijacija>-A-M-<F|H>-Q (nepokretna krila / rotor)
const UAV_TYPE = /^a-.-A-M-[A-Z]-Q/;

// redoslijed je bitan: prvo pravilo koje se podudara odlucuje
const RULES = [
  {
    kind: 'casevac',
    test: (it, ctx) => !!ctx.casevacPath && (it.from || []).includes(ctx.casevacPath),
  },
  { kind: 'marker', test: (it, ctx) => (it.from || []).includes(ctx.markersPath) },
  { kind: 'uav', test: (it) => UAV_TYPE.test(String(it.type || '')) },
  {
    kind: 'aircraft',
    test: (it) => (it.from || []).includes('cot') && /^a-.-A/.test(String(it.type || '')),
  },
  {
    kind: 'vessel',
    test: (it) => (it.from || []).includes('cot') && /^a-.-S/.test(String(it.type || '')),
  },
];

export function kindOf(item, ctx = { markersPath: '/api/markers' }) {
  for (const rule of RULES) if (rule.test(item, ctx)) return rule.kind;
  return 'device';
}

export const isAirType = (t) => /^a-.-A/.test(String(t || ''));
