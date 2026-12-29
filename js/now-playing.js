// The bottom player bar, the expanded player and the queue.
import { lib, artURL } from './library.js';
import * as player from './player.js';
import { trackMenu, markPlaying } from './tracks.js';
import { h, icon, iconButton, cover, mark, sortable, formatTime, toast } from './ui.js';

const setIcon = (button, name, label) => {
  if (button.dataset.icon === name) return;
  button.dataset.icon = name;
  button.replaceChildren(icon(name));
  button.setAttribute('aria-label', label);
  button.title = label;
};

const fill = (range, ratio) => range.style.setProperty('--fill', `${Math.min(100, Math.max(0, ratio * 100))}%`);

// Controls appear in two places, so every one registers its own refresh.
const refreshers = { track: [], time: [], status: [] };

function transport(big) {
  const shuffle = iconButton('Shuffle', 'shuffle', { class: 'toggle', onclick: player.toggleShuffle });
  const prev = iconButton('Previous', 'skip-back', { onclick: player.prev });
  const play = iconButton('Play', 'play', { class: 'play-btn', onclick: player.toggle });
  const next = iconButton('Next', 'skip-forward', { onclick: () => player.next() });
  const repeat = iconButton('Repeat', 'repeat', { class: 'toggle', onclick: player.cycleRepeat });
  refreshers.status.push(() => {
    const playing = player.isPlaying();
    setIcon(play, playing ? 'pause' : 'play', playing ? 'Pause' : 'Play');
    shuffle.classList.toggle('on', player.state.shuffle);
    shuffle.setAttribute('aria-pressed', String(player.state.shuffle));
    const mode = player.state.repeat;
    repeat.classList.toggle('on', mode !== 'off');
    setIcon(repeat, mode === 'one' ? 'repeat-1' : 'repeat', { off: 'Repeat is off', all: 'Repeating all', one: 'Repeating one song' }[mode]);
  });
  return h('div', { class: `transport${big ? ' big' : ''}` }, shuffle, prev, play, next, repeat);
}

function seekBar() {
  const range = h('input', { type: 'range', min: '0', max: '1000', value: '0', 'aria-label': 'Seek' });
  const now = h('span', {}, '0:00');
  const total = h('span', {}, '0:00');
  let dragging = false;
  range.addEventListener('input', () => {
    dragging = true;
    fill(range, range.value / 1000);
    now.textContent = formatTime((range.value / 1000) * player.duration());
  });
  range.addEventListener('change', () => {
    dragging = false;
    player.seek((range.value / 1000) * player.duration());
  });
  refreshers.time.push(() => {
    total.textContent = formatTime(player.duration());
    if (dragging) return;
    const ratio = player.duration() ? player.position() / player.duration() : 0;
    range.value = String(ratio * 1000);
    fill(range, ratio);
    now.textContent = formatTime(player.position());
  });
  return h('div', { class: 'seek' }, now, range, total);
}

function volume() {
  if (!player.canSetVolume) return h('p', { class: 'volume-note' }, 'Use your phone’s side buttons for volume.');
  const range = h('input', { type: 'range', min: '0', max: '100', 'aria-label': 'Volume' });
  range.addEventListener('input', () => { player.setVolume(range.value / 100); fill(range, range.value / 100); });
  refreshers.status.push(() => { range.value = String(player.state.volume * 100); fill(range, player.state.volume); });
  return h('div', { class: 'volume' }, icon('volume-1'), range, icon('volume-2'));
}

export function mount(bar, screen) {
  // --- bottom bar ---
  const art = h('span', { class: 'bar-art' });
  const title = h('strong', {});
  const artist = h('span', {});
  const miniPlay = iconButton('Play', 'play', { class: 'mini', onclick: player.toggle });
  const progress = h('div', { class: 'bar-progress' }, h('i'));
  bar.append(
    progress,
    h('button', { type: 'button', class: 'bar-info', 'aria-label': 'Open player', onclick: () => open() }, art, h('span', { class: 'bar-text' }, title, artist)),
    miniPlay,
    iconButton('Next', 'skip-forward', { class: 'mini', onclick: () => player.next() }),
    h('div', { class: 'bar-center' }, transport(false), seekBar()),
    h('div', { class: 'bar-right' }, volume(), iconButton('Queue', 'list-music', { onclick: () => open(true) })));

  // --- expanded player ---
  const bigArt = h('div', { class: 'np-art' });
  const backdrop = h('div', { class: 'np-backdrop', 'aria-hidden': 'true' });
  const npTitle = h('h2', {});
  const npArtist = h('p', {});
  const fav = iconButton('Favorite', 'heart', { class: 'fav', onclick: () => player.current() && lib.toggleFavorite(player.currentId()) });
  const queueList = h('div', { class: 'np-queue' });
  const queueButton = h('button', { type: 'button', class: 'btn queue-toggle', onclick: () => screen.classList.toggle('show-queue') }, icon('list-music'), 'Queue');
  const bars = h('div', { class: 'visual', 'aria-hidden': 'true' }, Array.from({ length: 28 }, (_, i) =>
    h('i', { style: `animation-delay:${-((i * 37) % 29) / 17}s;animation-duration:${0.7 + ((i * 13) % 11) / 14}s` })));

  screen.append(
    backdrop,
    h('div', { class: 'np-top' },
      iconButton('Close player', 'chevron-down', { onclick: () => close() }),
      h('span', {}, 'Now playing'),
      iconButton('More options', 'ellipsis', { onclick: (e) => player.current() && trackMenu(player.current(), e.currentTarget) })),
    h('div', { class: 'np-body' },
      h('div', { class: 'np-main' },
        bigArt, bars,
        h('div', { class: 'np-info' }, h('div', {}, npTitle, npArtist), fav),
        seekBar(), transport(true), volume(), queueButton),
      queueList));

  function drawQueue() {
    if (!screen.classList.contains('open')) return;
    const { queue, index } = player.state;
    const row = (id, i) => {
      const t = lib.tracks.get(id);
      return t && h('li', { class: i === index ? 'now' : null },
        iconButton('Drag to reorder', 'grip-vertical', { class: 'drag' }),
        h('button', { type: 'button', class: 'row-play', onclick: () => player.jumpTo(i) },
          h('span', { class: 'row-art' }, cover(t)),
          h('span', { class: 'row-main' }, h('span', { class: 'row-title' }, t.title), h('span', { class: 'row-sub' }, t.artist))),
        iconButton('Remove from queue', 'x', { onclick: () => player.removeFromQueue(id) }));
    };
    // Very long queues show a window around the current song.
    const from = Math.max(0, index - 5);
    const list = h('ul', {}, queue.slice(from, from + 100).map((id, i) => row(id, from + i)));
    sortable(list, (a, b) => player.moveInQueue(from + a, from + b));
    queueList.replaceChildren(h('h3', {}, `Queue · ${index + 1} of ${queue.length}`), list);
  }

  function open(withQueue = false) {
    if (!player.current()) return;
    screen.classList.toggle('show-queue', withQueue);
    screen.classList.add('open');
    screen.inert = false;
    drawQueue();
    if (!history.state?.player) history.pushState({ player: true }, '');
  }
  function close() {
    if (history.state?.player) history.back();
    else hide();
  }
  function hide() {
    screen.classList.remove('open', 'show-queue');
    screen.inert = true;
  }
  screen.inert = true;
  addEventListener('popstate', hide);
  addEventListener('hashchange', hide);

  const run = (kind) => refreshers[kind].forEach((fn) => fn());
  let shownTrack = '';

  function drawTrack() {
    const t = player.current();
    document.body.classList.toggle('has-player', !!t);
    if (!t) { shownTrack = ''; hide(); return; }
    title.textContent = npTitle.textContent = t.title;
    artist.textContent = npArtist.textContent = t.artist;
    fav.classList.toggle('on', !!t.favorite);
    fav.setAttribute('aria-pressed', String(!!t.favorite));
    const stamp = `${t.id}:${t.artId}`;
    if (stamp !== shownTrack) {
      shownTrack = stamp;
      const full = artURL(t, 'full');
      art.replaceChildren(cover(t));
      bigArt.replaceChildren(full
        ? cover({ title: t.title, album: t.album, thumb: full })
        : h('span', { class: 'cover aero-player-cover' }, mark()));
      backdrop.style.backgroundImage = full ? `url("${full}")` : '';
    }
    document.title = `${t.title} · OFFLINE`;
  }

  function drawStatus() {
    const playing = player.isPlaying();
    document.body.classList.toggle('playing', playing);
    setIcon(miniPlay, playing ? 'pause' : 'play', playing ? 'Pause' : 'Play');
    run('status');
  }
  function drawTime() {
    run('time');
    fill(progress.firstChild, player.duration() ? player.position() / player.duration() : 0);
  }

  player.on('track', () => { drawTrack(); drawStatus(); drawTime(); markPlaying(); });
  player.on('time', drawTime);
  player.on('status', drawStatus);
  player.on('queue', () => { drawStatus(); drawQueue(); });
  player.on('error', (message) => toast(message));

  drawStatus();
  return { close, isOpen: () => screen.classList.contains('open'), refresh: () => { drawTrack(); drawQueue(); } };
}
