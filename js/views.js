// Home, search and library pages.

import { lib, albumKey } from './library.js';
import { player } from './player.js';
import { h, icon, cover, mark, go, plural, formatSize, toast, sheet, confirmDialog, promptDialog, isWide, isIOS } from './ui.js';
import { trackList, newPlaylist } from './tracks.js';

export const LIBRARY = [
  ['playlists', 'Playlists', 'list-music'],
  ['artists', 'Artists', 'mic-vocal'],
  ['albums', 'Albums', 'disc-3'],
  ['songs', 'Songs', 'music'],
  ['favorites', 'Favorites', 'heart'],
  ['downloaded', 'Downloaded', 'circle-arrow-down'],
];

const SORTS = [['added', 'Recently added'], ['title', 'Title'], ['artist', 'Artist']];
let sort = 'added';
try { sort = localStorage.getItem('offline.sort') || 'added'; } catch { /* storage blocked */ }

const link = (name, arg) => `#${name}${arg === undefined ? '' : `:${encodeURIComponent(arg)}`}`;

const pageHead = (title, ...actions) =>
  h('header', { class: 'page-head' }, h('h1', {}, title), h('div', { class: 'head-actions' }, actions));

const section = (title, content, seeAll) => h('section', { class: 'block' },
  h('div', { class: 'block-head' }, h('h2', {}, title), seeAll && h('a', { href: link(seeAll) }, 'See all')),
  content);

const empty = (iconName, title, text, action) =>
  h('div', { class: 'empty' }, icon(iconName, 'big'), h('h2', {}, title), h('p', {}, text), action);

const back = (name, label) => h('a', { class: 'back', href: link(name) }, icon('chevron-down'), label);

const importButton = () =>
  h('button', { type: 'button', class: 'btn primary', onclick: () => go('import') }, icon('plus'), 'Import music');

function playButtons(tracks) {
  const ids = tracks.map((t) => t.id);
  return h('div', { class: 'play-row' },
    h('button', { type: 'button', class: 'btn soft', onclick: () => player.playList(ids, 0, { shuffle: false }) }, icon('play'), 'Play'),
    h('button', { type: 'button', class: 'btn soft', onclick: () => player.playList(ids, 0, { shuffle: true }) }, icon('shuffle'), 'Shuffle'));
}

function sortSelect(redraw) {
  const select = h('select', {
    'aria-label': 'Sort songs by',
    onchange: () => {
      sort = select.value;
      try { localStorage.setItem('offline.sort', sort); } catch { /* storage blocked */ }
      redraw();
    },
  }, SORTS.map(([value, label]) => h('option', { value }, label)));
  select.value = sort;
  return h('label', { class: 'sort' }, select, icon('chevron-down'));
}

/* Cards and grids */
function songShelf(tracks) {
  const ids = tracks.map((t) => t.id);
  return h('div', { class: 'shelf' }, tracks.map((t, i) =>
    h('button', { type: 'button', class: 'card', onclick: () => player.playList(ids, i) },
      h('span', { class: 'card-art' }, cover(t), h('span', { class: 'card-play' }, icon('play'))),
      h('span', { class: 'card-title' }, t.title),
      h('span', { class: 'card-sub' }, t.artist))));
}

const tile = (href, art, title, sub) => h('a', { class: 'card', href },
  h('span', { class: 'card-art' }, art),
  h('span', { class: 'card-title' }, title),
  h('span', { class: 'card-sub' }, sub));

function playlistArt(p) {
  const covers = lib.playlistTracks(p).filter((t) => t.thumb);
  if (covers.length >= 4) return h('span', { class: 'cover mosaic' }, covers.slice(0, 4).map((t) => cover(t)));
  return cover(covers[0] || { title: p.name });
}

const playlistTiles = () => [
  ...lib.playlistList().map((p) => tile(link('playlist', p.id), playlistArt(p), p.name, plural(p.trackIds.length, 'song'))),
  h('button', { type: 'button', class: 'card new', onclick: async () => { const p = await newPlaylist(); if (p) go('playlist', p.id); } },
    h('span', { class: 'card-art' }, h('span', { class: 'cover' }, icon('plus'))),
    h('span', { class: 'card-title' }, 'New playlist')),
];

const albumTiles = (albums) => albums.map((a) =>
  tile(link('album', a.key), cover(a.tracks.find((t) => t.thumb) || a), a.title, a.artist));

/* Pages */
function installHint() {
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  let dismissed = false;
  try { dismissed = Boolean(localStorage.getItem('offline.hint')); } catch { /* storage blocked */ }
  if (installed || dismissed || (!isIOS && !window.installPrompt)) return null;
  const box = h('aside', { class: 'hint' },
    icon(isIOS ? 'share' : 'square-plus'),
    isIOS
      ? h('p', {}, h('strong', {}, 'Install first. '), 'In Safari, tap Share, then Add to Home Screen. Add your songs inside that app: songs added here in the browser won’t appear there.')
      : h('p', {}, h('strong', {}, 'Install OFFLINE '), 'for its own window and icon. ',
        h('button', { type: 'button', class: 'btn', onclick: () => window.installPrompt.prompt() }, 'Install')),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => {
      try { localStorage.setItem('offline.hint', '1'); } catch { /* storage blocked */ }
      box.remove();
    } }, icon('x')));
  return box;
}

function homeHero(all) {
  return h('section', { class: 'aero-hero' },
    h('div', { class: 'hero-copy' },
      h('h1', {}, 'Your music'),
      h('p', {}, all.length ? plural(all.length, 'song') + ' in your library, ready to listen.' : 'Import your music once. Listen anywhere, even offline.'),
      importButton()),
    mark());
}
function appTools() {
  const motion = h('button', { class: 'btn aero-motion-toggle', type: 'button' });
  const sync = () => {
    const off = document.documentElement.dataset.motion === 'off';
    motion.textContent = off ? 'Enable logo motion' : 'Pause logo motion';
    motion.setAttribute('aria-pressed', String(!off));
  };
  motion.addEventListener('click', () => {
    const next = document.documentElement.dataset.motion === 'off' ? 'on' : 'off';
    document.documentElement.dataset.motion = next;
    try { localStorage.setItem('offline.motion', next); } catch {}
    sync();
  });
  sync();
  return h('div', { class: 'aero-tools' }, h('span', {}, 'OFFLINE · Aero V5'), motion,
    h('a', { href: 'update.html', class: 'aero-update-link' }, 'Check for updates'));
}
export function home() {
  const all = lib.list();
  const recent = lib.recentlyPlayed().slice(0, 12);
  const picks = lib.recommended(12);
  const favorites = lib.favorites().slice(0, 5);
  return h('div', { class: 'aero-home' },
    installHint(), homeHero(all),
    all.length > 0 && recent.length > 0 && section('Recently played', songShelf(recent)),
    all.length > 0 && section('Recently imported', songShelf(all.slice(0, 12)), 'songs'),
    all.length > 0 && picks.length > 0 && section('Picked from your library', songShelf(picks)),
    all.length > 0 && favorites.length > 0 && section('Favorites', trackList(favorites), 'favorites'),
    section('Playlists', h('div', { class: 'shelf' }, playlistTiles()), 'playlists'),
    appTools());
}

let query = '';

export function search() {
  const results = h('div', {});
  const input = h('input', {
    type: 'search', placeholder: 'Songs, artists or albums', value: query, autocomplete: 'off',
    'aria-label': 'Search your library', oninput: () => { query = input.value; draw(); },
  });
  function draw() {
    const q = query.trim().toLowerCase();
    if (!q) {
      results.replaceChildren(empty('search', 'Find a song', 'Search everything in your library.'));
      return;
    }
    const songs = lib.search(q);
    const artists = lib.artists().filter((a) => a.key.includes(q));
    const albums = lib.albums().filter((a) => a.title.toLowerCase().includes(q));
    const found = [
      artists.length > 0 && section('Artists', artistLines(artists.slice(0, 6))),
      albums.length > 0 && section('Albums', h('div', { class: 'shelf' }, albumTiles(albums))),
      songs.length > 0 && section('Songs', trackList(songs)),
    ].filter(Boolean);
    results.replaceChildren(...(found.length ? found
      : [empty('search', 'No matches', `Nothing in your library matches “${query.trim()}”.`)]));
  }
  draw();
  const page = h('div', {}, pageHead('Search'), h('div', { class: 'search-box' }, icon('search'), input), results);
  page.update = draw;
  if (isWide()) setTimeout(() => input.focus({ preventScroll: true }), 0);
  return page;
}

export function library() {
  const recent = lib.list().slice(0, 8);
  return h('div', {},
    pageHead('Library'),
    h('ul', { class: 'lines' }, LIBRARY.map(([name, label, iconName]) =>
      h('li', {}, h('a', { href: link(name) }, icon(iconName, 'accent'), h('span', { class: 'line-main' }, label), icon('chevron-right'))))),
    recent.length > 0 && section('Recently added', songShelf(recent)));
}

function songPage(title, pick, emptyState) {
  const page = h('div', {});
  const draw = () => {
    const tracks = pick(lib.list(sort));
    page.replaceChildren(...[
      pageHead(title, tracks.length > 1 && sortSelect(draw)),
      tracks.length ? playButtons(tracks) : null,
      tracks.length ? trackList(tracks) : emptyState(),
    ].filter(Boolean));
  };
  draw();
  return page;
}

export const songs = () => songPage('Songs', (all) => all,
  () => empty('music', 'No songs yet', 'Import files from this device to start your library.', importButton()));

export const favorites = () => songPage('Favorites', (all) => all.filter((t) => t.favorite),
  () => empty('heart', 'No favorites yet', 'Tap the heart next to a song to keep it here.'));

const artistLines = (list) => h('ul', { class: 'lines' }, list.map((a) =>
  h('li', {}, h('a', { href: link('artist', a.key) },
    cover(a.tracks.find((t) => t.thumb) || { title: a.name }, 'round'),
    h('span', { class: 'line-main' }, a.name, h('small', {}, plural(a.tracks.length, 'song'))),
    icon('chevron-right')))));

export function artists() {
  const list = lib.artists();
  return h('div', {}, pageHead('Artists'),
    list.length ? artistLines(list) : empty('mic-vocal', 'No artists yet', 'Artists appear as you import songs.', importButton()));
}

const detailHead = (art, title, sub, ...extra) => h('header', { class: 'detail' },
  art,
  h('div', { class: 'detail-text' }, h('h1', {}, title), h('p', {}, sub), extra));

const gone = (name, label) => h('div', {}, back(name, label),
  empty('music', 'Not in your library', 'It may have been renamed or deleted.'));

export function artist(key) {
  const a = lib.artists().find((x) => x.key === key);
  if (!a) return gone('artists', 'Artists');
  const albums = lib.albums().filter((al) => al.tracks.some((t) => t.artist.toLowerCase() === key));
  return h('div', {},
    back('artists', 'Artists'),
    detailHead(cover(a.tracks.find((t) => t.thumb) || { title: a.name }, 'round'), a.name, plural(a.tracks.length, 'song'), playButtons(a.tracks)),
    albums.length > 0 && section('Albums', h('div', { class: 'shelf' }, albumTiles(albums))),
    section('Songs', trackList(a.tracks)));
}

export function albums() {
  const list = lib.albums();
  return h('div', {}, pageHead('Albums'),
    list.length ? h('div', { class: 'grid' }, albumTiles(list))
      : empty('disc-3', 'No albums yet', 'Songs with an album name are grouped here. Use Edit info to add one.'));
}

export function album(key) {
  const a = lib.albums().find((x) => x.key === key);
  if (!a) return gone('albums', 'Albums');
  return h('div', {},
    back('albums', 'Albums'),
    detailHead(cover(a.tracks.find((t) => t.thumb) || a), a.title,
      h('a', { href: link('artist', a.artist.toLowerCase()) }, a.artist), playButtons(a.tracks)),
    trackList(a.tracks));
}

export function playlists() {
  return h('div', {}, pageHead('Playlists'), h('div', { class: 'grid' }, playlistTiles()));
}

function addSongs(p) {
  const box = h('div', { class: 'picker' });
  let q = '';
  const input = h('input', { type: 'search', placeholder: 'Search songs', 'aria-label': 'Search songs', oninput: () => { q = input.value; draw(); } });
  function draw() {
    const found = q.trim() ? lib.search(q) : lib.list('title');
    const top = box.scrollTop;
    box.replaceChildren(...found.map((t) => {
      const has = p.trackIds.includes(t.id);
      return h('button', {
        type: 'button', class: `pick${has ? ' on' : ''}`, 'aria-pressed': String(has),
        onclick: () => {
          p.trackIds = has ? p.trackIds.filter((x) => x !== t.id) : [...p.trackIds, t.id];
          lib.savePlaylist(p);
          draw();
        },
      }, cover(t), h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, t.title), h('span', { class: 'row-sub' }, t.artist)), icon(has ? 'check' : 'plus'));
    }));
    box.scrollTop = top;
  }
  draw();
  const close = sheet([input, box, h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => close() }, 'Done'))], { title: 'Add songs' });
}

export function playlist(id) {
  const p = lib.playlists.get(id);
  if (!p) return gone('playlists', 'Playlists');
  const tracks = lib.playlistTracks(p);
  const rename = async () => {
    const name = await promptDialog({ title: 'Rename playlist', label: 'Name', value: p.name, ok: 'Save' });
    if (name) { p.name = name; lib.savePlaylist(p); }
  };
  const remove = async () => {
    const sure = await confirmDialog({ title: 'Delete this playlist?', text: `“${p.name}” will be deleted. Its songs stay in your library.`, ok: 'Delete', danger: true });
    if (!sure) return;
    await lib.deletePlaylist(p.id);
    go('playlists');
    toast('Playlist deleted');
  };
  return h('div', {},
    back('playlists', 'Playlists'),
    detailHead(playlistArt(p), p.name, plural(tracks.length, 'song'),
      tracks.length > 0 && playButtons(tracks),
      h('div', { class: 'tool-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => addSongs(p) }, icon('plus'), 'Add songs'),
        h('button', { type: 'button', class: 'btn', onclick: rename }, icon('pencil'), 'Rename'),
        h('button', { type: 'button', class: 'btn', onclick: remove }, icon('trash-2'), 'Delete'))),
    tracks.length ? trackList(tracks, { playlist: p })
      : empty('list-music', 'This playlist is empty', 'Add songs from your library.'));
}

function storagePanel() {
  const saved = lib.list();
  const bar = h('progress', { max: '1', value: '0', 'aria-label': 'Storage used' });
  const space = h('small', {});
  navigator.storage?.estimate?.().then(({ usage, quota }) => {
    if (!quota) return;
    bar.value = usage / quota;
    space.textContent = `${formatSize(Math.max(0, quota - usage))} more available to this app`;
  }).catch(() => {});
  const safety = lib.persistent
    ? h('small', {}, 'Protected from automatic cleanup.')
    : h('button', { type: 'button', class: 'btn', onclick: async () => {
      await lib.protect();
      toast(lib.persistent ? 'Downloads are protected' : 'Your browser didn’t allow it. Installing the app usually helps.');
      lib.changed();
    } }, 'Protect from cleanup');
  return h('div', { class: 'storage' },
    h('strong', {}, `${plural(saved.length, 'song')} on this device, ${saved.length ? formatSize(lib.offlineBytes()) : '0 MB'}`),
    bar, space, safety);
}

export function downloaded() {
  const page = h('div', {});
  const draw = () => {
    const saved = lib.list(sort);
    page.replaceChildren(...[
      pageHead('Downloaded', saved.length > 1 && sortSelect(draw)),
      storagePanel(),
      saved.length ? playButtons(saved) : null,
      saved.length ? trackList(saved)
        : empty('circle-arrow-down', 'Nothing saved yet', 'Files you import are saved on this device.', importButton()),
    ].filter(Boolean));
  };
  draw();
  return page;
}
