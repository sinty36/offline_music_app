// Turns files and direct audio links into library tracks.
import * as lib from './library.js';
import * as db from './db.js';
import * as player from './player.js';
import { readTags, detectFormat, MIME } from './tags.js';

const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
export const sha256 = async (data) => hex(await crypto.subtle.digest('SHA-256', data));

function scale(bitmap, max) {
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * k));
  canvas.height = Math.max(1, Math.round(bitmap.height * k));
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
}

// Shrinks cover art so a large library stays light.
export async function makeArt(data, mime) {
  try {
    const bytes = data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
    const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
    const art = { id: await sha256(bytes), full: await scale(bitmap, 600), thumb: await scale(bitmap, 128) };
    bitmap.close();
    return art;
  } catch {
    return null;
  }
}

// Returns { track, duplicate }. The id is the file's hash, so the same song gets
// the same id on every device, which playlist sync will rely on.
export async function importBlob(blob, fileName, { convert = false, source = 'file', overrides, onProgress } = {}) {
  let bytes = new Uint8Array(await blob.arrayBuffer());
  const info = readTags(bytes, fileName);
  Object.assign(info, overrides);
  if (!info.format) throw new Error('Not a supported audio file');
  if (!new Audio().canPlayType(MIME[info.format])) throw new Error(`This device cannot play ${info.format.toUpperCase()} files`);

  if (convert && info.format !== 'mp3') {
    const { toMP3 } = await import('./convert.js');
    const mp3 = await toMP3(new Blob([bytes], { type: MIME[info.format] }), info, onProgress);
    bytes = new Uint8Array(await mp3.arrayBuffer());
    info.format = 'mp3';
    fileName = fileName.replace(/\.[^.]+$/, '') + '.mp3';
  }

  const id = await sha256(bytes);
  if (lib.tracks.has(id)) return { track: lib.tracks.get(id), duplicate: true };

  const art = info.picture ? await makeArt(info.picture.data, info.picture.mime) : null;
  const file = new Blob([bytes], { type: MIME[info.format] });
  const track = {
    id,
    title: info.title,
    artist: info.artist,
    album: info.album,
    trackNo: info.trackNo,
    duration: info.duration,
    format: info.format,
    size: file.size,
    artId: art?.id || null,
    fileName,
    source,
    addedAt: Date.now(),
    favorite: false,
    playCount: 0,
    lastPlayed: 0,
  };
  await lib.addTrack(track, file, art);
  return { track, duplicate: false };
}

// Replaces a library song with an MP3 copy, keeping its place in playlists.
export async function convertTrack(id) {
  const t = lib.tracks.get(id);
  const { blob } = await db.get('files', id);
  const art = t.artId ? await db.get('art', t.artId) : null;
  const picture = art ? { mime: 'image/jpeg', data: new Uint8Array(await art.full.arrayBuffer()) } : null;
  const { toMP3 } = await import('./convert.js');
  const mp3 = await toMP3(blob, { ...t, picture });
  const newId = await sha256(await mp3.arrayBuffer());
  const track = { ...t, id: newId, format: 'mp3', size: mp3.size, fileName: t.fileName.replace(/\.[^.]+$/, '') + '.mp3' };
  await lib.addTrack(track, mp3);
  for (const p of lib.playlists.values()) {
    if (p.trackIds.includes(id)) await lib.savePlaylist({ ...p, trackIds: p.trackIds.map((x) => (x === id ? newId : x)) });
  }
  player.replace(id, newId);
  await lib.removeTrack(id);
  return newId;
}

const BLOCKED = [/(^|\.)youtube\.com$/, /(^|\.)youtu\.be$/, /(^|\.)spotify\.com$/, /(^|\.)music\.apple\.com$/, /(^|\.)soundcloud\.com$/, /(^|\.)tiktok\.com$/];

export async function download(link, onProgress, signal) {
  let url;
  try { url = new URL(link.trim()); } catch { throw new Error('That is not a valid link.'); }
  if (url.protocol !== 'https:') throw new Error('The link must start with https://');
  if (BLOCKED.some((re) => re.test(url.hostname))) {
    throw new Error('This service does not allow downloads. Use a direct link to an audio file.');
  }
  let response;
  try {
    response = await fetch(url, { signal, referrerPolicy: 'no-referrer' });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('The site blocked the download, or you are offline. Download the file yourself, then add it with "Choose files".');
  }
  if (!response.ok) throw new Error(`The site answered with error ${response.status}.`);
  const total = Number(response.headers.get('content-length')) || 0;
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (received > 500e6) { reader.cancel(); throw new Error('That file is larger than 500 MB.'); }
    onProgress?.(received, total);
  }
  const blob = new Blob(chunks);
  const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  if (!detectFormat(head) && String.fromCharCode(...head.subarray(0, 3)) !== 'ID3') {
    throw new Error('That link is a web page, not an audio file. Use the direct file link.');
  }
  let name = url.pathname.split('/').pop() || 'download';
  try { name = decodeURIComponent(name); } catch { /* keep as is */ }
  return { blob, name };
}
