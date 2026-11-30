// Navigacija: navbar / donji izbornik, bocna traka, izbornik s postavkama i tema.
import { $, prefs } from './util.js';

const TITLES = {
  objects: 'Objekti',
  routes: 'Rute',
  zones: 'Zone',
  alerts: 'Alarmi',
  video: 'Video',
  ots: 'OTS',
};
const DOCKED = new Set(['alerts', 'video']); // na racunalu su u donjoj traci, uvijek zajedno
const MOBILE = window.matchMedia('(max-width: 800px)');

export function createNav(app) {
  let left = null; // otvorena kartica lijevog panela
  let sheet = null; // mobitel: otvoreni donji list (bilo koji odjeljak)
  let dockOpen = prefs.get('dock') !== '0';
  const savedLeft = prefs.get('section');
  const firstLeft = TITLES[savedLeft] && !DOCKED.has(savedLeft) ? savedLeft : 'objects';
  let videoShown = false;

  const isOpen = (name) => {
    if (MOBILE.matches) return sheet === name;
    return DOCKED.has(name) ? dockOpen : left === name;
  };

  function render() {
    const mobile = MOBILE.matches;
    const side = mobile ? (sheet && !DOCKED.has(sheet) ? sheet : null) : left;
    $('sidebar').hidden = !side;
    $('app').classList.toggle('no-left', !side);
    if (side) $('sideTitle').textContent = TITLES[side];
    for (const s of document.querySelectorAll('.section[data-section]')) {
      s.hidden = s.dataset.section !== side;
    }
    for (const b of document.querySelectorAll('.nav-btn, .tab')) {
      b.classList.toggle('on', b.dataset.section === (mobile ? sheet : side));
    }
    const docked = mobile && DOCKED.has(sheet);
    $('dock').hidden = mobile && !docked;
    for (const p of document.querySelectorAll('.pane')) {
      p.hidden = docked && p.dataset.pane !== sheet;
    }
    $('app').classList.toggle('dock-closed', !dockOpen);
    $('dockToggle').setAttribute('aria-expanded', String(dockOpen));
  }

  // gledanje videa se prekida samo kad video vise nije vidljiv, a nastavlja kad se opet otvori
  function apply() {
    render();
    app.alerts?.render();
    const shown = isOpen('video');
    if (shown && !videoShown) app.video?.sync();
    if (!shown && videoShown) app.video?.pause();
    videoShown = shown;
  }

  function setDock(on) {
    dockOpen = on;
    prefs.set('dock', on ? '1' : '0');
    apply();
  }

  function open(name) {
    if (!TITLES[name]) return;
    if (MOBILE.matches) sheet = name;
    else if (DOCKED.has(name)) return setDock(true);
    else left = name;
    if (!DOCKED.has(name)) prefs.set('section', name);
    apply();
    if (name === 'ots') app.ots?.sync();
  }

  function close() {
    if (MOBILE.matches) sheet = null;
    else left = null;
    apply();
  }

  for (const b of document.querySelectorAll('.nav-btn, .tab')) {
    b.addEventListener('click', () => {
      const name = b.dataset.section;
      if (!MOBILE.matches) return open(name);
      if (sheet === name) return close();
      app.items?.deselect(); // kartica detalja i list dijele isti prostor
      open(name);
    });
  }
  $('sideClose').addEventListener('click', close);
  $('leftToggle').addEventListener('click', () => (left ? close() : open(firstLeft)));
  $('pill').addEventListener('click', () => open('ots'));
  for (const head of document.querySelectorAll('.pane-head')) {
    head.addEventListener('click', (ev) => {
      if (ev.target.closest('.pane-close')) return close();
      if (MOBILE.matches) return;
      if (ev.target.closest('#dockToggle')) setDock(!dockOpen);
      else if (!dockOpen) setDock(true);
    });
  }

  // desni panel s detaljima
  const setRight = (on) => {
    $('app').classList.toggle('no-right', !on);
    prefs.set('right', on ? '1' : '0');
  };
  $('rightToggle').addEventListener('click', () =>
    setRight($('app').classList.contains('no-right')),
  );
  $('app').classList.toggle('no-right', prefs.get('right') === '0');

  // kad se pojave detalji ili mjerenje: na mobitelu zatvori list, na racunalu otvori desni panel
  const detailObserver = new MutationObserver((records) => {
    if (!records.some((r) => r.oldValue !== null && !r.target.hidden)) return;
    if (!MOBILE.matches) $('app').classList.remove('no-right');
    else if (sheet) close();
  });
  for (const id of ['detail', 'measurePanel', 'densityPanel']) {
    detailObserver.observe($(id), { attributeFilter: ['hidden'], attributeOldValue: true });
  }

  MOBILE.addEventListener('change', () => {
    sheet = null;
    left = MOBILE.matches ? null : firstLeft;
    apply();
  });

  // ---------- izbornik ----------
  const menu = $('menu');
  const setMenu = (on) => {
    menu.hidden = !on;
    $('menuBtn').setAttribute('aria-expanded', String(on));
  };
  $('menuBtn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    setMenu(menu.hidden);
  });
  document.addEventListener('click', (ev) => {
    if (!menu.hidden && !menu.contains(ev.target)) setMenu(false);
  });

  // ---------- tema ----------
  function setTheme(theme) {
    document.documentElement.dataset.theme = theme;
    for (const b of document.querySelectorAll('#themeSeg button')) {
      b.classList.toggle('on', b.dataset.themeValue === theme);
    }
    prefs.set('theme', theme);
  }
  for (const b of document.querySelectorAll('#themeSeg button')) {
    b.addEventListener('click', () => setTheme(b.dataset.themeValue));
  }
  setTheme(prefs.get('theme', 'dark') === 'light' ? 'light' : 'dark');

  // ---------- podloga ----------
  const select = $('baseSelect');
  select.textContent = '';
  for (const b of app.map.bases) {
    const opt = document.createElement('option');
    opt.value = b.key;
    opt.textContent = b.label;
    select.appendChild(opt);
  }
  const savedBase = prefs.get('base');
  if (savedBase && app.map.bases.some((b) => b.key === savedBase) && app.map.setBase(savedBase)) {
    select.value = savedBase;
  }
  select.addEventListener('change', () => {
    if (app.map.setBase(select.value)) prefs.set('base', select.value);
  });
  $('baseRow').hidden = app.map.bases.length < 2;

  // ---------- 3D zgrade ----------
  $('buildingsRow').hidden = !app.map.hasBuildings;
  $('buildingsToggle').checked = prefs.get('buildings') !== '0';
  app.map.setBuildings($('buildingsToggle').checked);
  $('buildingsToggle').addEventListener('change', (e) => {
    app.map.setBuildings(e.target.checked);
    prefs.set('buildings', e.target.checked ? '1' : '0');
  });

  // ---------- zvuk ----------
  $('soundToggle').checked = prefs.get('sound') === '1';
  $('soundToggle').addEventListener('change', (e) =>
    prefs.set('sound', e.target.checked ? '1' : '0'),
  );

  // pocetno stanje: na racunalu otvoren popis objekata, na mobitelu samo karta
  if (!MOBILE.matches) left = firstLeft;
  apply();

  return { open, close, isOpen };
}
