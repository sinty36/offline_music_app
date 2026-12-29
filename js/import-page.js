// The Import screen. Its state lives here, so an import keeps running
// while you browse or listen.
import { lib } from './library.js';
import { importBlob, download, makeArt } from './importer.js';
import { readTags } from './tags.js';
import { trackList } from './tracks.js';
import { h, icon, cover, toast, plural, formatSize } from './ui.js';

const job = { running: false, done: 0, total: 0, name: '', added: [], skipped: 0, errors: [], step: 0 };
const linkJob = { url: '', allowed: false, busy: false, progress: null, error: '', preview: null, abort: null };
let convert = false;
let redraw = () => {};

async function keepAwake() {
  try { return await navigator.wakeLock?.request('screen'); } catch { return null; }
}

export async function importFiles(files) {
  const list = [...files].filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(f.name));
  if (!list.length) return toast('No audio files found');
  if (job.running) return toast('Wait for the current import to finish');
  Object.assign(job, { running: true, done: 0, total: list.length, added: [], skipped: 0, errors: [] });
  redraw();
  await lib.protect();
  const lock = await keepAwake();
  for (const file of list) {
    job.name = file.name;
    job.step = 0;
    redraw();
    try {
      const { track, duplicate } = await importBlob(file, file.name, { convert, onProgress: (p) => { job.step = p; redraw(); } });
      if (duplicate) job.skipped++;
      else job.added.push(track.id);
    } catch (err) {
      const full = err?.name === 'QuotaExceededError';
      job.errors.push(`${file.name}: ${full ? 'no space left on this device' : err.message}`);
      if (full) break;
    }
    job.done++;
  }
  lock?.release().catch(() => {});
  job.running = false;
  redraw();
  if (job.added.length) toast(`${plural(job.added.length, 'song')} added`);
  else if (!job.errors.length) toast('Already in your library');
}

async function fetchLink() {
  if (linkJob.busy) return;
  Object.assign(linkJob, { busy: true, progress: null, error: '', preview: null, abort: new AbortController() });
  redraw();
  try {
    const { blob, name } = await download(linkJob.url, (received, total) => {
      linkJob.progress = { received, total };
      redraw();
    }, linkJob.abort.signal);
    const info = readTags(new Uint8Array(await blob.arrayBuffer()), name);
    const art = info.picture && await makeArt(info.picture.data, info.picture.mime);
    linkJob.preview = { blob, name, title: info.title, artist: info.artist, art: art ? URL.createObjectURL(art.thumb) : null };
  } catch (err) {
    if (err.name !== 'AbortError') linkJob.error = err.message;
  }
  linkJob.busy = false;
  redraw();
}

async function addPreview() {
  const p = linkJob.preview;
  linkJob.busy = true;
  redraw();
  try {
    await lib.protect();
    const { track, duplicate } = await importBlob(p.blob, p.name, {
      convert, source: 'link', overrides: { title: p.title.trim() || 'Untitled', artist: p.artist.trim() || 'Unknown artist' },
    });
    if (!duplicate) job.added.unshift(track.id);
    toast(duplicate ? 'Already in your library' : 'Added to your library');
    Object.assign(linkJob, { preview: null, url: '', allowed: false });
  } catch (err) {
    linkJob.error = err.message;
  }
  linkJob.busy = false;
  redraw();
}

export function importPage() {
  const page = h('div', { class: 'import' });

  const picker = h('input', {
    type: 'file', multiple: true, hidden: true, accept: 'audio/*,.mp3,.wav,.flac,.m4a',
    onchange: () => { importFiles(picker.files).finally(() => { picker.value = ''; }); },
  });
  const format = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Audio format' });
  const drawFormat = () => format.replaceChildren(...[[false, 'Keep original'], [true, 'Convert to MP3']].map(([value, label]) =>
    h('button', { type: 'button', class: convert === value ? 'on' : null, 'aria-pressed': String(convert === value), onclick: () => { convert = value; drawFormat(); } }, label)));
  drawFormat();

  const url = h('input', {
    type: 'url', placeholder: 'https://example.com/song.mp3', value: linkJob.url, 'aria-label': 'Audio file link',
    autocapitalize: 'off', autocomplete: 'off', oninput: () => { linkJob.url = url.value; drawButton(); },
  });
  const allowed = h('input', { type: 'checkbox', checked: linkJob.allowed, onchange: () => { linkJob.allowed = allowed.checked; drawButton(); } });
  const submit = h('button', { class: 'btn primary' }, icon('circle-arrow-down'), 'Import');
  const drawButton = () => { submit.disabled = linkJob.busy || !linkJob.allowed || !linkJob.url.trim(); };
  const paste = async () => {
    try {
      linkJob.url = url.value = (await navigator.clipboard.readText()).trim();
      drawButton();
    } catch {
      url.focus();
      toast('Press and hold in the box, then choose Paste');
    }
  };

  const fileStatus = h('div', { 'aria-live': 'polite' });
  const linkStatus = h('div', { 'aria-live': 'polite' });
  const results = h('div', {});
  let shown = '';

  function draw() {
    fileStatus.replaceChildren(...[
      job.running && h('div', { class: 'progress-box' },
        h('strong', {}, `Adding ${Math.min(job.done + 1, job.total)} of ${job.total}`),
        h('span', { class: 'ellipsis' }, job.step ? `Converting ${job.name}` : job.name),
        h('progress', { max: String(job.total), value: String(job.done + job.step) })),
      !job.running && job.skipped > 0 && h('p', { class: 'note' }, `${plural(job.skipped, 'file')} already in your library.`),
      job.errors.length > 0 && h('ul', { class: 'errors' }, job.errors.slice(-8).map((e) => h('li', {}, e))),
    ].filter(Boolean));

    const p = linkJob.preview;
    const { progress } = linkJob;
    // Typing in the preview must not be interrupted by a redraw.
    if (!linkStatus.contains(document.activeElement) || !p) {
      linkStatus.replaceChildren(...[
        linkJob.busy && !p && h('div', { class: 'progress-box' },
          h('strong', {}, 'Downloading'),
          h('span', {}, progress ? formatSize(progress.received) : 'Connecting'),
          h('progress', progress?.total ? { max: String(progress.total), value: String(progress.received) } : {}),
          h('button', { type: 'button', class: 'btn', onclick: () => linkJob.abort.abort() }, 'Cancel')),
        linkJob.error && h('p', { class: 'errors' }, linkJob.error),
        p && h('div', { class: 'preview' },
          cover({ thumb: p.art, title: p.title }),
          h('label', {}, 'Title', h('input', { type: 'text', value: p.title, oninput: (e) => { p.title = e.target.value; } })),
          h('label', {}, 'Artist', h('input', { type: 'text', value: p.artist, oninput: (e) => { p.artist = e.target.value; } })),
          h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'btn', onclick: () => { linkJob.preview = null; draw(); } }, 'Discard'),
            h('button', { type: 'button', class: 'btn primary', disabled: linkJob.busy, onclick: addPreview }, 'Add to library'))),
      ].filter(Boolean));
    }

    // Rebuild the result rows only when they change.
    const added = job.added.map((id) => lib.tracks.get(id)).filter(Boolean);
    const stamp = JSON.stringify(added.map((t) => [t.id, t.title, t.artist, t.artId, t.favorite]));
    if (stamp !== shown) {
      shown = stamp;
      results.replaceChildren(...(added.length ? [h('section', { class: 'block' },
        h('div', { class: 'block-head' }, h('h2', {}, 'Just added')),
        h('p', { class: 'note' }, 'Wrong title or cover? Tap ⋯ then Edit info.'),
        trackList(added))] : []));
    }
    drawButton();
  }

  page.append(
    h('header', { class: 'page-head' }, h('h1', {}, 'Import')),
    h('section', { class: 'panel drop' },
      icon('upload', 'big'),
      h('h2', {}, 'Add files from this device'),
      h('p', {}, 'MP3, WAV, FLAC or M4A. Pick as many as you like.'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => picker.click() }, icon('plus'), 'Choose files'),
      picker, format,
      fileStatus),
    h('section', { class: 'panel' },
      h('h2', {}, 'Import from a link'),
      h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); fetchLink(); } },
        h('div', { class: 'link-row' }, url,
          h('button', { type: 'button', class: 'btn', onclick: paste }, icon('clipboard-paste'), 'Paste link')),
        h('label', { class: 'check' }, allowed, h('span', {}, 'I have the right to download this audio, and the source allows it.')),
        submit),
      h('p', { class: 'note' }, 'The link must point straight at an audio file. YouTube and streaming services aren’t supported.'),
      linkStatus),
    results);

  redraw = draw;
  page.update = draw;
  draw();
  return page;
}
