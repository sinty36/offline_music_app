// Song rows and everything you can do with a song.

import { lib, albumKey } from './library.js';
import { player } from './player.js';
import { makeArt, convertTrack as convert } from './importer.js';
import * as db from './db.js';
import { h, icon, iconButton, cover, menu, sheet, toast, go, sortable, formatTime, confirmDialog, promptDialog, isIOS } from './ui.js';

const equalizer = () => h('span', { class: 'eq', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));

export function markPlaying() {
  const id = player.currentId();
  for (const row of document.querySelectorAll('.row[data-id]')) row.classList.toggle('current', row.dataset.id === id);
}

const availability = () => h('span', { class: 'avail', title: 'On this device, plays offline' }, icon('circle-arrow-down'));

export function trackList(tracks, { playlist } = {}) {
  const ids = tracks.map((t) => t.id);
  const list = h('ul', { class: `tracks${playlist ? ' reorder' : ''}` }, tracks.map((t, i) =>
    h('li', { class: `row${player.currentId() === t.id ? ' current' : ''}`, dataset: { id: t.id } },
      playlist && iconButton('Drag to reorder', 'grip-vertical', { class: 'drag' }),
      h('button', { type: 'button', class: 'row-play', onclick: () => player.playList(ids, i) },
        h('span', { class: 'row-art' }, cover(t), equalizer()),
        h('span', { class: 'row-main' },
          h('span', { class: 'row-title' }, t.title),
          h('span', { class: 'row-sub' }, availability(), h('span', {}, t.artist))),
        h('span', { class: 'row-album' }, t.album)),
      iconButton(t.favorite ? 'Remove from favorites' : 'Add to favorites', 'heart',
        { class: `fav${t.favorite ? ' on' : ''}`, onclick: () => lib.toggleFavorite(t.id) }),
      h('span', { class: 'row-time' }, formatTime(t.duration)),
      iconButton('More options', 'ellipsis', { onclick: (e) => trackMenu(t, e.currentTarget, { playlist, index: i }) }))));
  if (playlist) {
    sortable(list, (from, to) => {
      const [moved] = playlist.trackIds.splice(from, 1);
      playlist.trackIds.splice(to, 0, moved);
      lib.savePlaylist(playlist);
    });
  }
  return list;
}

export function trackMenu(t, anchor, { playlist, index } = {}) {
  const header = h('div', { class: 'menu-head' }, cover(t),
    h('div', {}, h('strong', {}, t.title), h('span', {}, t.artist || 'Unknown artist')));
  menu(header, [
    { icon: 'list-start', label: 'Play next', run: () => { player.addToQueue(t.id, { next: true }); toast('Playing next'); } },
    { icon: 'list-end', label: 'Add to queue', run: () => { player.addToQueue(t.id); toast('Added to queue'); } },
    { icon: 'list-plus', label: 'Add to playlist', run: () => pickPlaylist([t.id]) },
    { icon: 'heart', label: t.favorite ? 'Remove from favorites' : 'Add to favorites', run: () => lib.toggleFavorite(t.id) },
    { icon: 'pencil', label: 'Edit info', run: () => editTrack(t) },
    t.format !== 'mp3' && { icon: 'audio-lines', label: 'Convert to MP3', run: () => convertTrack(t) },
    { icon: 'share', label: 'Save a copy of the file', run: () => saveCopy(t) },
    t.artist && { icon: 'mic-vocal', label: 'Go to artist', run: () => go('artist', t.artist.toLowerCase()) },
    t.album !== 'Unknown album' && { icon: 'disc-3', label: 'Go to album', run: () => go('album', albumKey(t)) },
    playlist && { icon: 'x', label: 'Remove from playlist', run: () => { playlist.trackIds.splice(index, 1); lib.savePlaylist(playlist); } },
    { icon: 'trash-2', label: 'Delete from library', danger: true, run: () => deleteTrack(t) },
  ], anchor);
}

export async function newPlaylist(trackIds = []) {
  const name = await promptDialog({ title: 'New playlist', label: 'Name', ok: 'Create' });
  if (!name) return null;
  const p = await lib.createPlaylist(name, trackIds);
  if (trackIds.length) toast(`Added to ${name}`);
  return p;
}

export function pickPlaylist(ids) {
  const add = (p) => {
    const fresh = ids.filter((id) => !p.trackIds.includes(id));
    p.trackIds.push(...fresh);
    lib.savePlaylist(p);
    toast(fresh.length ? `Added to ${p.name}` : `Already in ${p.name}`);
  };
  const close = sheet(h('div', { class: 'menu' },
    h('button', { type: 'button', onclick: () => { close(); newPlaylist(ids.slice()); } }, icon('plus'), 'New playlist'),
    lib.playlistList().map((p) =>
      h('button', { type: 'button', onclick: () => { close(); add(p); } }, icon('list-music'), p.name))),
  { title: 'Add to playlist' });
}

export function editTrack(t) {
  let newArt = null;
  const field = (value) => h('input', { type: 'text', value: value || '', autocomplete: 'off' });
  const title = field(t.title);
  const artist = field(t.artist);
  const album = field(t.album);
  const preview = h('div', { class: 'edit-cover' }, cover(t));
  const file = h('input', {
    type: 'file', accept: 'image/*', hidden: true,
    onchange: async () => {
      const image = file.files[0];
      const art = image && await makeArt(image, image.type);
      if (!art) return toast('That image can\u2019t be used. Try a JPG or PNG.');
      newArt = art;
      preview.replaceChildren(cover({ thumb: URL.createObjectURL(art.thumb) }));
    },
  });
  const save = async (e) => {
    e.preventDefault();
    if (newArt) await lib.addArtwork(newArt);
    await lib.update(t.id, {
      title: title.value.trim() || t.title,
      artist: artist.value.trim() || 'Unknown artist',
      album: album.value.trim() || 'Unknown album',
      ...(newArt && { artId: newArt.id }),
    });
    player.refreshMetadata();
    close();
    toast('Saved');
  };
  const close = sheet(h('form', { class: 'form', onsubmit: save },
    h('div', { class: 'edit-top' }, preview,
      h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, 'Change cover'), file),
    h('label', {}, 'Title', title),
    h('label', {}, 'Artist', artist),
    h('label', {}, 'Album', album),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => close() }, 'Cancel'),
      h('button', { class: 'btn primary' }, 'Save changes'))),
  { title: 'Edit info' });
}

async function convertTrack(t) {
  const sure = await confirmDialog({
    title: 'Convert to MP3?',
    text: `\u201c${t.title}\u201d will be saved as a 192 kbps MP3. It replaces the original on this device and loses a little quality.`,
    ok: 'Convert',
  });
  if (!sure) return;
  toast('Converting\u2026');
  try {
    await convert(t.id);
    toast('Converted to MP3');
  } catch (err) {
    console.warn(err);
    toast('This file couldn\u2019t be converted');
  }
}

async function saveCopy(t) {
  const { blob } = await db.get('files', t.id);
  const name = `${t.artist} - ${t.title}.${t.format}`.replace(/[\\/:*?"<>|]/g, '_');
  const file = new File([blob], name, { type: blob.type });
  if (isIOS && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(blob);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function deleteTrack(t) {
  const sure = await confirmDialog({
    title: 'Delete this song?',
    text: `\u201c${t.title}\u201d will be removed from your library and from this device.`,
    ok: 'Delete',
    danger: true,
  });
  if (!sure) return;
  player.removeFromQueue(t.id);
  await lib.remove(t.id);
  toast('Deleted');
}
