// Rizik na tlu samo prema gustoci ljudi uz rutu. Koriste ga backend i sucelje.
// Granice su jednostavan vlastiti odabir (5000 je i granica razreda u SORA-i), ne sluzbena ocjena.

export const RISK_LEVELS = [
  { key: 'low', label: 'Nizak', below: 1000 },
  { key: 'medium', label: 'Srednji', below: 5000 },
  { key: 'high', label: 'Visok', below: Infinity },
];

export const riskFor = (perKm2) => RISK_LEVELS.find((l) => perKm2 < l.below) || RISK_LEVELS.at(-1);
