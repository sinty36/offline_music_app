// In-memory view of the library, kept in step with the database.
import * as db from './db.js';

export const tracks = new Map();
export const playlists = new Map();
const artURLs = new Map(); // artId -> { full, thumb }
const listeners = new Set();

export const onChange = (fn) => listeners.add(fn);
let queued = false;
export function changed() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => { queued = false; listeners.forEach((fn) => fn()); });
}

// Cover URL for a track. Not enumerable, so it is never written to the database.
const attach = (t) => Object.defineProperty(t, 'thumb', { configurable: true, get: () => artURL(t) });

function addArt(art) {
  if (!artURLs.has(art.id)) artURLs.set(art.id, { full: URL.createObjectURL(art.full), thumb: URL.createObjectURL(art.thumb) });
}

export async function load() {
  const [t, p, a] = await Promise.all([db.all('tracks'), db.all('playlists'), db.all('art')]);
  t.forEach((x) => tracks.set(x.id, attach(x)));
  p.forEach((x) => playlists.set(x.id, x));
  a.forEach(addArt);
}

export const artURL = (track, size = 'thumb') => artURLs.get(track?.artId)?.[size] || null;

export async function addTrack(track, blob, art) {
  await db.putTrack(track, blob, art);
  if (art) addArt(art);
  tracks.set(track.id, attach(track));
  changed();
}

export async function addArtwork(art) {
  await db.put('art', art);
  addArt(art);
}

// Artwork is shared between tracks, so delete it only when nothing uses it.
async function pruneArt(artId) {
  if (!artId || [...tracks.values()].some((t) => t.artId === artId)) return;
  const urls = artURLs.get(artId);
  if (urls) { URL.revokeObjectURL(urls.full); URL.revokeObjectURL(urls.thumb); }
  artURLs.delete(artId);
  await db.del('art', artId);
}

export async function updateTrack(id, patch, { silent = false } = {}) {
  const track = tracks.get(id);
  if (!track) return;
  const oldArt = track.artId;
  Object.assign(track, patch);
  await db.put('tracks', track);
  if (oldArt !== track.artId) await pruneArt(oldArt);
  if (!silent) changed();
}

export async function removeTrack(id) {
  const track = tracks.get(id);
  if (!track) return;
  await db.delTrack(id);
  tracks.delete(id);
  for (const p of playlists.values()) {
    if (p.trackIds.includes(id)) await savePlaylist({ ...p, trackIds: p.trackIds.filter((x) => x !== id) });
  }
  await pruneArt(track.artId);
  changed();
}

export const toggleFavorite = (id) => {
  const t = tracks.get(id);
  return updateTrack(id, { favorite: !t.favorite, favoriteAt: Date.now() });
};

export async function savePlaylist(playlist) {
  playlist.updatedAt = Date.now();
  playlists.set(playlist.id, playlist);
  await db.put('playlists', playlist);
  changed();
  return playlist;
}

export const createPlaylist = (name, trackIds = []) =>
  savePlaylist({ id: crypto.randomUUID(), name, trackIds, createdAt: Date.now() });

export async function deletePlaylist(id) {
  playlists.delete(id);
  await db.del('playlists', id);
  changed();
}

// --- queries ---
const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
export const compare = (a, b) => collator.compare(a, b);

export function sorted(list, by) {
  const out = [...list];
  if (by === 'title') out.sort((a, b) => compare(a.title, b.title));
  else if (by === 'artist') out.sort((a, b) => compare(a.artist, b.artist) || compare(a.album, b.album) || a.trackNo - b.trackNo || compare(a.title, b.title));
  else out.sort((a, b) => b.addedAt - a.addedAt);
  return out;
}

export function search(list, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter((t) => {
    const hay = `${t.title} ${t.artist} ${t.album}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function groupBy(key) {
  const groups = new Map();
  for (const t of tracks.values()) {
    // Albums with the same name by different artists stay separate.
    const id = key === 'album' ? JSON.stringify([t.album, t.artist]) : t[key];
    if (!groups.has(id)) groups.set(id, { id, name: t[key], artist: t.artist, tracks: [] });
    groups.get(id).tracks.push(t);
  }
  const out = [...groups.values()].sort((a, b) => compare(a.name, b.name));
  out.forEach((g) => g.tracks.sort((a, b) => a.trackNo - b.trackNo || compare(a.title, b.title)));
  return out;
}

// Suggestions from your own library: favourite artists, songs not heard lately.
export function recommended(limit = 12) {
  const artistScore = new Map();
  for (const t of tracks.values()) {
    artistScore.set(t.artist, (artistScore.get(t.artist) || 0) + (t.playCount || 0) + (t.favorite ? 3 : 0));
  }
  const day = new Date().toDateString();
  const jitter = (id) => {
    let h = 0;
    for (const c of id.slice(0, 12) + day) h = (h * 31 + c.charCodeAt(0)) | 0;
    return (h >>> 0) / 2 ** 32;
  };
  const now = Date.now();
  return [...tracks.values()]
    .map((t) => {
      const daysAgo = t.lastPlayed ? (now - t.lastPlayed) / 864e5 : 30;
      return { t, score: Math.log1p(artistScore.get(t.artist)) + Math.min(daysAgo, 30) / 10 + jitter(t.id) * 2 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.t);
}

// --- what the screens use ---
const list = (by = 'added') => sorted(tracks.values(), by);

export const lib = {
  tracks,
  playlists,
  list,
  search: (q) => search(list('title'), q),
  favorites: () => list().filter((t) => t.favorite).sort((a, b) => b.favoriteAt - a.favoriteAt),
  recentlyPlayed: () => list().filter((t) => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed),
  recommended: (n) => (tracks.size > 3 ? recommended(n) : []),
  artists: () => groupBy('artist').map((g) => ({ key: g.name.toLowerCase(), name: g.name, tracks: g.tracks }))
    .filter((a, i, all) => all.findIndex((x) => x.key === a.key) === i)
    .map((a) => ({ ...a, tracks: [...tracks.values()].filter((t) => t.artist.toLowerCase() === a.key) })),
  albums: () => groupBy('album').filter((g) => g.name !== 'Unknown album')
    .map((g) => ({ key: albumKey(g.tracks[0]), title: g.name, artist: g.artist, tracks: g.tracks })),
  playlistList: () => [...playlists.values()].sort((a, b) => compare(a.name, b.name)),
  playlistTracks: (p) => p.trackIds.map((id) => tracks.get(id)).filter(Boolean),
  offlineBytes: () => [...tracks.values()].reduce((n, t) => n + t.size, 0),
  persistent: false,
  async protect() {
    try { this.persistent = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch { /* not supported */ }
  },
  changed,
  savePlaylist,
  createPlaylist,
  deletePlaylist,
  toggleFavorite,
  update: updateTrack,
  addArtwork,
  remove: removeTrack,
};

export function albumKey(t) { return `${t.album}\u0001${t.artist}`.toLowerCase(); }
