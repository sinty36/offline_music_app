// Playback engine.
//
// Two rules keep music going on a locked iPhone:
//  1. Play through one plain <audio> element (Web Audio is suspended when locked).
//  2. Never let a track "end" there. iOS closes the audio session at that point,
//     so the element loops and we swap tracks when it wraps back to the start.
// The next and previous files are opened ahead of time so a swap is instant.
import * as db from './db.js';
import * as lib from './library.js';

const STATE_KEY = 'offline.player';
export const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const audio = new Audio();
audio.preload = 'auto';
audio.setAttribute('playsinline', '');

export const state = { queue: [], order: [], index: -1, shuffle: false, repeat: 'off', volume: 1 };

export const canSetVolume = (() => {
  if (isIOS) return false; // iOS ignores it; the side buttons control volume.
  const probe = new Audio();
  probe.volume = 0.5;
  return probe.volume === 0.5;
})();

const listeners = { track: new Set(), time: new Set(), status: new Set(), queue: new Set(), error: new Set() };
export const on = (event, fn) => listeners[event].add(fn);
const emit = (event, value) => listeners[event].forEach((fn) => fn(value));

export const currentId = () => state.queue[state.index] ?? null;
export const current = () => lib.tracks.get(currentId()) || null;
export const isPlaying = () => !audio.paused;
export const position = () => (loadedId === currentId() ? pendingSeek ?? audio.currentTime : pendingSeek ?? 0);
export const duration = () => (Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : current()?.duration || 0);

// --- file handles ---
const urls = new Map();
const loading = new Map();
let loadedId = null;
let pendingSeek = null;

export function prepare(id) {
  if (!id || urls.has(id)) return Promise.resolve(urls.get(id));
  if (!loading.has(id)) {
    loading.set(id, db.get('files', id)
      .then((file) => {
        if (!file) return null;
        urls.set(id, URL.createObjectURL(file.blob));
        return urls.get(id);
      })
      .finally(() => loading.delete(id)));
  }
  return loading.get(id);
}

function neighbour(step) {
  const n = state.queue.length;
  if (!n) return null;
  let i = state.index + step;
  if (i >= n || i < 0) i = (i + n) % n;
  return state.queue[i];
}

async function prepareNeighbours() {
  const keep = new Set([currentId(), neighbour(1), neighbour(-1)]);
  await Promise.all([...keep].map(prepare));
  for (const [id, url] of urls) {
    if (!keep.has(id) && id !== loadedId && id !== currentId() && id !== neighbour(1)) {
      URL.revokeObjectURL(url);
      urls.delete(id);
    }
  }
}

// --- loading and playing ---
let lastTime = 0;
let counted = false;

function setSource(id, url) {
  loadedId = id;
  lastTime = 0;
  counted = false;
  audio.src = url;
  audio.loop = isIOS || state.repeat === 'one';
}

function startPlay() {
  return audio.play().catch((err) => {
    if (err.name === 'NotSupportedError') emit('error', 'This device cannot play that file format.');
    emit('status');
  });
}

// Synchronous when the file is already open, which matters while the screen is locked.
function load(autoplay, at = 0) {
  const id = currentId();
  if (!id) return stop();
  pendingSeek = at > 0 ? at : null;
  emit('track');
  emit('queue');
  updateSession();
  const go = (url) => {
    if (!url || currentId() !== id) return;
    setSource(id, url);
    if (autoplay) startPlay();
    prepareNeighbours();
    save();
  };
  if (urls.has(id)) return go(urls.get(id));
  audio.pause();
  loadedId = null;
  return prepare(id).then(go);
}

export function playList(ids, start = 0, { shuffle } = {}) {
  if (!ids.length) return;
  if (shuffle !== undefined) state.shuffle = shuffle;
  state.order = [...ids];
  if (state.shuffle) {
    const first = shuffle === true ? ids[Math.floor(Math.random() * ids.length)] : ids[start];
    state.queue = [first, ...shuffled(ids.filter((x) => x !== first))];
    state.index = 0;
  } else {
    state.queue = [...ids];
    state.index = start;
  }
  return load(true);
}

export function play() {
  if (!currentId()) return;
  if (loadedId !== currentId()) return load(true, pendingSeek ?? 0);
  return startPlay();
}
export const pause = () => audio.pause();
export const toggle = () => (audio.paused ? play() : pause());

export function stop() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  loadedId = null;
  pendingSeek = null;
  state.queue = [];
  state.order = [];
  state.index = -1;
  emit('track');
  emit('queue');
  emit('status');
  save();
}

export function next({ auto = false } = {}) {
  if (!state.queue.length) return;
  const atEnd = state.index >= state.queue.length - 1;
  if (auto && atEnd && state.repeat === 'off') {
    state.index = 0;
    return load(false);
  }
  state.index = atEnd ? 0 : state.index + 1;
  return load(true);
}

export function prev() {
  if (!state.queue.length) return;
  if (position() > 3 || (state.index === 0 && state.repeat === 'off')) return seek(0);
  state.index = state.index === 0 ? state.queue.length - 1 : state.index - 1;
  return load(true);
}

export function seek(seconds) {
  const t = Math.max(0, Math.min(seconds, duration() || seconds));
  if (loadedId === currentId() && audio.readyState > 0) {
    lastTime = t; // so a manual seek to the start is not read as a wrap
    audio.currentTime = t;
  } else pendingSeek = t;
  emit('time');
  updatePosition();
}

export function setVolume(v) {
  state.volume = v;
  audio.volume = v;
  save();
}

// --- queue ---
function shuffled(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function queueChanged() {
  emit('queue');
  prepareNeighbours();
  save();
}

export function toggleShuffle() {
  state.shuffle = !state.shuffle;
  const id = currentId();
  if (id) {
    if (state.shuffle) {
      const rest = [...state.queue];
      rest.splice(state.index, 1);
      state.queue = [id, ...shuffled(rest)];
      state.index = 0;
    } else {
      state.queue = [...state.order];
      state.index = state.queue.indexOf(id);
    }
  }
  queueChanged();
}

export function cycleRepeat() {
  state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat];
  audio.loop = isIOS || state.repeat === 'one';
  queueChanged();
}

export function addToQueue(id, { next: playNext = false } = {}) {
  if (!state.queue.length) return playList([id], 0);
  if (id === currentId()) return;
  for (const list of [state.queue, state.order]) {
    const i = list.indexOf(id);
    if (i >= 0) {
      list.splice(i, 1);
      if (list === state.queue && i < state.index) state.index--;
    }
  }
  if (playNext) {
    state.queue.splice(state.index + 1, 0, id);
    state.order.splice(state.order.indexOf(currentId()) + 1, 0, id);
  } else {
    state.queue.push(id);
    state.order.push(id);
  }
  queueChanged();
}

export function jumpTo(i) {
  state.index = i;
  return load(true);
}

export function moveInQueue(from, to) {
  if (to < 0 || to >= state.queue.length) return;
  const id = currentId();
  const [item] = state.queue.splice(from, 1);
  state.queue.splice(to, 0, item);
  state.index = state.queue.indexOf(id);
  if (!state.shuffle) state.order = [...state.queue];
  queueChanged();
}

// Also used when a song is deleted from the library.
export function removeFromQueue(id) {
  const i = state.queue.indexOf(id);
  if (i < 0) return;
  const wasCurrent = i === state.index;
  const wasPlaying = isPlaying();
  state.queue.splice(i, 1);
  state.order = state.order.filter((x) => x !== id);
  if (!state.queue.length) return stop();
  if (i < state.index) state.index--;
  if (wasCurrent) {
    state.index = Math.min(state.index, state.queue.length - 1);
    load(wasPlaying);
  } else queueChanged();
}

// --- element events ---
function countPlay() {
  if (counted) return;
  const t = current();
  if (!t) return;
  counted = true;
  lib.updateTrack(t.id, { playCount: (t.playCount || 0) + 1, lastPlayed: Date.now() });
}

function checkWrap() {
  if (!isIOS || !audio.loop || loadedId !== currentId()) return;
  const d = audio.duration;
  const wrapped = d > 0 && lastTime > d - 1.5 && audio.currentTime < 1 && lastTime > audio.currentTime;
  if (!wrapped) return;
  lastTime = audio.currentTime;
  if (state.repeat === 'one') return;
  audio.pause();
  next({ auto: true });
}

let lastSave = 0;
audio.addEventListener('seeking', checkWrap);
audio.addEventListener('timeupdate', () => {
  if (loadedId !== currentId()) return;
  checkWrap();
  if (loadedId !== currentId()) return;
  lastTime = audio.currentTime;
  if (audio.currentTime > Math.min(20, duration() / 2)) countPlay();
  emit('time');
  if (Date.now() - lastSave > 4000) save();
});
audio.addEventListener('loadedmetadata', () => {
  if (pendingSeek != null) {
    lastTime = pendingSeek;
    audio.currentTime = pendingSeek;
    pendingSeek = null;
  }
  const t = current();
  if (t && !t.duration && Number.isFinite(audio.duration)) lib.updateTrack(t.id, { duration: audio.duration });
  emit('time');
});
audio.addEventListener('ended', () => next({ auto: true }));
audio.addEventListener('playing', () => { bindSessionActions(); updatePosition(); emit('status'); });
audio.addEventListener('play', () => emit('status'));
audio.addEventListener('pause', () => { emit('status'); updatePosition(); save(); });
audio.addEventListener('error', () => { if (audio.src) emit('error', 'Could not play this file.'); });

// --- lock screen and hardware buttons ---
const session = navigator.mediaSession;

function bindSessionActions() {
  if (!session) return;
  const actions = {
    play: () => play(),
    pause: () => pause(),
    previoustrack: () => prev(),
    nexttrack: () => next(),
    seekto: (d) => seek(d.seekTime),
    // Left empty so iPhones show previous/next instead of 10-second skips.
    seekbackward: null,
    seekforward: null,
  };
  for (const [name, handler] of Object.entries(actions)) {
    try { session.setActionHandler(name, handler); } catch { /* unsupported action */ }
  }
}

function updateSession() {
  const t = current();
  if (!session || !t || !window.MediaMetadata) return;
  const art = lib.artURL(t, 'full');
  session.metadata = new MediaMetadata({
    title: t.title,
    artist: t.artist,
    album: t.album,
    artwork: art ? [{ src: art, sizes: '600x600', type: 'image/jpeg' }]
      : [{ src: new URL('icons/icon-512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }],
  });
}

function updatePosition() {
  if (!session?.setPositionState || !Number.isFinite(audio.duration) || !audio.duration) return;
  try {
    session.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: 1 });
  } catch { /* stale values during a track change */ }
}

export const refreshMetadata = () => { updateSession(); emit('track'); };

// --- resume after closing ---
export function save() {
  lastSave = Date.now();
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify({ ...state, position: position() }));
  } catch { /* private mode */ }
}

export function restore() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(STATE_KEY)); } catch { /* none */ }
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  bindSessionActions();
  if (!saved) return;
  const id = saved.queue?.[saved.index];
  Object.assign(state, { shuffle: !!saved.shuffle, repeat: saved.repeat || 'off', volume: saved.volume ?? 1 });
  if (canSetVolume) audio.volume = state.volume;
  state.queue = (saved.queue || []).filter((x) => lib.tracks.has(x));
  state.order = (saved.order || []).filter((x) => lib.tracks.has(x));
  if (!state.queue.length) return;
  const i = state.queue.indexOf(id);
  state.index = Math.max(i, 0);
  load(false, i >= 0 ? saved.position : 0);
}

addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') save();
  else emit('status');
});

// Swaps a song for its converted copy wherever it is queued.
export function replace(oldId, newId) {
  const playingIt = currentId() === oldId;
  const at = position();
  const wasPlaying = isPlaying();
  state.queue = state.queue.map((x) => (x === oldId ? newId : x));
  state.order = state.order.map((x) => (x === oldId ? newId : x));
  if (playingIt) load(wasPlaying, at);
  else queueChanged();
}

export const player = { playList, addToQueue, current, currentId, isPlaying, refreshMetadata, removeFromQueue, replace };
