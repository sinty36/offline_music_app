// Starts the app: loads the library, draws the page for the current address.
import * as library from './library.js';
import * as player from './player.js';
import * as views from './views.js';
import { importPage, importFiles } from './import-page.js';
import { mount } from './now-playing.js';
import { h, icon, mark, go, closeTopSheet, toast } from './ui.js';

const { lib } = library;
try { document.documentElement.dataset.motion = localStorage.getItem('offline.motion') || (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'on'); } catch {}
const $ = (id) => document.getElementById(id);

const routes = {
  home: views.home, search: views.search, library: views.library, songs: views.songs,
  favorites: views.favorites, artists: views.artists, artist: views.artist, albums: views.albums,
  album: views.album, playlists: views.playlists, playlist: views.playlist,
  downloaded: views.downloaded, import: importPage,
};
const MAIN = [['home', 'Home', 'house'], ['search', 'Search', 'search'], ['library', 'Library', 'library-big'], ['import', 'Import', 'circle-arrow-down']];

function address() {
  const [name, ...rest] = location.hash.slice(1).split(':');
  let arg;
  try { arg = rest.length ? decodeURIComponent(rest.join(':')) : undefined; } catch { arg = undefined; }
  return { name: routes[name] ? name : 'home', arg };
}

const navLink = ([name, label, iconName]) => h('a', { href: `#${name}`, dataset: { nav: name } }, icon(iconName), h('span', {}, label));

function buildNav() {
  $('sidebar').append(
    h('div', { class: 'brand' }, mark(), h('span', {}, 'OFFLINE')),
    h('nav', {}, MAIN.filter(([n]) => n !== 'library').map(navLink)),
    h('h3', {}, 'Library'),
    h('nav', {}, views.LIBRARY.map(navLink)),
    h('a', { href: 'update.html', class: 'sidebar-version' }, 'Aero V5 · Check for updates'),
    h('p', { class: 'net' }, icon('wifi-off'), h('span', {}, 'You’re offline. Your music still plays.')));
  $('tabs').append(...MAIN.map(navLink));
}

let page;
let shownHash;

function render() {
  const { name, arg } = address();
  const view = $('view');
  const same = shownHash === location.hash;
  if (same && page.update) return page.update();
  const top = same ? view.scrollTop : 0;
  page = routes[name](arg);
  shownHash = location.hash;
  view.replaceChildren(page);
  view.scrollTop = top;
  const inLibrary = !['home', 'search', 'import'].includes(name);
  for (const a of document.querySelectorAll('[data-nav]')) {
    const on = a.dataset.nav === name || (a.closest('#tabs') && a.dataset.nav === 'library' && inLibrary);
    a.toggleAttribute('aria-current', !!on);
  }
}

function typing(el) {
  return el.matches('input:not([type=checkbox]):not([type=range]), textarea, select');
}

async function start() {
  try {
    await library.load();
  } catch (err) {
    console.error(err);
    $('view').replaceChildren(h('div', { class: 'empty' }, h('h2', {}, 'Can’t open your library'),
      h('p', {}, 'This browser is blocking storage. Leave private browsing, or try another browser.')));
    return;
  }
  try { lib.persistent = await navigator.storage.persisted(); } catch { /* not supported */ }

  buildNav();
  const playerUI = mount($('bar'), $('now-playing'));
  player.restore();
  library.onChange(() => { render(); playerUI.refresh(); });
  addEventListener('hashchange', () => { while (closeTopSheet()); render(); });
  render();

  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!closeTopSheet() && playerUI.isOpen()) playerUI.close();
    } else if (e.code === 'Space' && !typing(e.target) && !e.target.matches('button, a')) {
      e.preventDefault();
      player.toggle();
    }
  });

  // Drag files onto the window from a computer.
  const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
  addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    go('import');
    importFiles(e.dataTransfer.files);
  });

  const network = () => document.body.classList.toggle('no-network', !navigator.onLine);
  addEventListener('online', network);
  addEventListener('offline', network);
  network();

  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.installPrompt = e;
    if (address().name === 'home') { shownHash = null; render(); }
  });

  if ('serviceWorker' in navigator) {
    const updating = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!updating || document.getElementById('aero-refresh')) return;
      const notice = h('div', { id: 'aero-refresh', role: 'status' },
        h('span', {}, 'An app update is ready.'),
        h('button', { type: 'button', class: 'btn primary', onclick: () => location.reload() }, 'Reload'));
      document.body.append(notice);
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
      check();
      addEventListener('online', check);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    }).catch((err) => console.warn('Offline setup failed', err));
  }
}

start();
