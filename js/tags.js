// Reads title, artist, album, artwork and duration from audio file bytes.
// Supports MP3 (ID3v1/v2), FLAC, WAV and M4A. No dependencies.

const latin1 = new TextDecoder('windows-1252');
const utf8 = new TextDecoder('utf-8');
const utf8Strict = new TextDecoder('utf-8', { fatal: true });

const str = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n));
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const syncsafe = (b, o) => ((b[o] & 127) << 21) | ((b[o + 1] & 127) << 14) | ((b[o + 2] & 127) << 7) | (b[o + 3] & 127);
const clean = (s) => s.replace(/\0+$/g, '').split('\0')[0].trim();

// Many taggers write UTF-8 into "Latin-1" fields, so try UTF-8 first.
function looseText(b) {
  try { return utf8Strict.decode(b); } catch { return latin1.decode(b); }
}

function decodeText(b, enc) {
  if (enc === 1) return new TextDecoder(b[0] === 0xfe && b[1] === 0xff ? 'utf-16be' : 'utf-16le').decode(b);
  if (enc === 2) return new TextDecoder('utf-16be').decode(b);
  if (enc === 3) return utf8.decode(b);
  return looseText(b);
}

// Index just past the null terminator of a string starting at `o`.
function skipString(b, o, enc) {
  if (enc === 1 || enc === 2) {
    while (o + 1 < b.length && (b[o] || b[o + 1])) o += 2;
    return o + 2;
  }
  while (o < b.length && b[o]) o++;
  return o + 1;
}

const unsync = (b) => {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    out[n++] = b[i];
    if (b[i] === 0xff && b[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
};

function parseID3v2(b, start, tags) {
  if (str(b, start, 3) !== 'ID3') return start;
  const ver = b[start + 3];
  const flags = b[start + 5];
  const size = syncsafe(b, start + 6);
  const end = start + 10 + size + (flags & 0x10 ? 10 : 0);
  let body = b.subarray(start + 10, start + 10 + size);
  if (flags & 0x80 && ver < 4) body = unsync(body);
  let o = 0;
  if (flags & 0x40 && ver >= 3) o = ver === 4 ? syncsafe(body, 0) : be32(body, 0) + 4;
  const idLen = ver === 2 ? 3 : 4;
  const headLen = ver === 2 ? 6 : 10;
  const names = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TALB: 'album', TAL: 'album', TRCK: 'trackNo', TRK: 'trackNo' };
  while (o + headLen <= body.length) {
    const id = str(body, o, idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const len = ver === 2 ? (body[o + 3] << 16) | (body[o + 4] << 8) | body[o + 5]
      : ver === 4 ? syncsafe(body, o + 4) : be32(body, o + 4);
    if (len <= 0 || o + headLen + len > body.length) break;
    let data = body.subarray(o + headLen, o + headLen + len);
    if (ver === 4) {
      const f = body[o + 9];
      if (f & 0x01) data = data.subarray(4);
      if (f & 0x02) data = unsync(data);
    }
    if (names[id]) {
      const value = clean(decodeText(data.subarray(1), data[0]));
      if (value) tags[names[id]] = value;
    } else if (id === 'APIC' || id === 'PIC') {
      const enc = data[0];
      let p = 1;
      let mime;
      if (id === 'PIC') {
        mime = str(data, 1, 3) === 'PNG' ? 'image/png' : 'image/jpeg';
        p = 4;
      } else {
        const z = data.indexOf(0, 1);
        mime = latin1.decode(data.subarray(1, z)) || 'image/jpeg';
        p = z + 1;
      }
      const type = data[p];
      p = skipString(data, p + 1, enc);
      if (!tags.picture || type === 3) tags.picture = { mime, data: data.slice(p) };
    }
    o += headLen + len;
  }
  return end;
}

function parseID3v1(b, tags) {
  const o = b.length - 128;
  if (o < 0 || str(b, o, 3) !== 'TAG') return 0;
  const field = (s, n) => clean(looseText(b.subarray(o + s, o + s + n)));
  tags.title ||= field(3, 30);
  tags.artist ||= field(33, 30);
  tags.album ||= field(63, 30);
  return 128;
}

function mp3Duration(b, start, tail) {
  const rates = [44100, 48000, 32000];
  const v1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const v2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const limit = Math.min(b.length - 4, start + 200000);
  for (let o = start; o < limit; o++) {
    if (b[o] !== 0xff || (b[o + 1] & 0xe0) !== 0xe0) continue;
    const version = (b[o + 1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layer = (b[o + 1] >> 1) & 3; // 1 = Layer III
    const bi = b[o + 2] >> 4;
    const si = (b[o + 2] >> 2) & 3;
    if (version === 1 || layer !== 1 || bi === 0 || bi === 15 || si === 3) continue;
    const rate = rates[si] / (version === 3 ? 1 : version === 2 ? 2 : 4);
    const kbps = (version === 3 ? v1 : v2)[bi];
    const samples = version === 3 ? 1152 : 576;
    const mono = (b[o + 3] >> 6) === 3;
    const xing = o + 4 + (version === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17));
    const tag = str(b, xing, 4);
    if ((tag === 'Xing' || tag === 'Info') && b[xing + 7] & 1) return (be32(b, xing + 8) * samples) / rate;
    if (str(b, o + 36, 4) === 'VBRI') return (be32(b, o + 50) * samples) / rate;
    return ((b.length - o - tail) * 8) / (kbps * 1000);
  }
  return 0;
}

function parseFLAC(b, o, tags) {
  o += 4;
  const names = { TITLE: 'title', ARTIST: 'artist', ALBUM: 'album', TRACKNUMBER: 'trackNo' };
  let last = false;
  while (!last && o + 4 <= b.length) {
    last = !!(b[o] & 0x80);
    const type = b[o] & 0x7f;
    const len = (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
    const d = b.subarray(o + 4, o + 4 + len);
    if (type === 0) {
      const rate = (d[10] << 12) | (d[11] << 4) | (d[12] >> 4);
      const total = (d[13] & 0x0f) * 2 ** 32 + be32(d, 14);
      if (rate) tags.duration = total / rate;
    } else if (type === 4) {
      let p = 4 + le32(d, 0);
      const count = le32(d, p);
      p += 4;
      for (let i = 0; i < count && p + 4 <= d.length; i++) {
        const n = le32(d, p);
        const s = utf8.decode(d.subarray(p + 4, p + 4 + n));
        p += 4 + n;
        const eq = s.indexOf('=');
        const key = names[s.slice(0, eq).toUpperCase()];
        if (key && s.length > eq + 1) tags[key] = s.slice(eq + 1).trim();
      }
    } else if (type === 6) {
      const picType = be32(d, 0);
      const ml = be32(d, 4);
      const mime = latin1.decode(d.subarray(8, 8 + ml));
      let p = 8 + ml;
      p += 4 + be32(d, p) + 16;
      const n = be32(d, p);
      if (!tags.picture || picType === 3) tags.picture = { mime, data: d.slice(p + 4, p + 4 + n) };
    }
    o += 4 + len;
  }
}

function parseWAV(b, tags) {
  let o = 12;
  let byteRate = 0;
  const names = { INAM: 'title', IART: 'artist', IPRD: 'album', ITRK: 'trackNo' };
  while (o + 8 <= b.length) {
    const id = str(b, o, 4);
    const len = le32(b, o + 4);
    const body = o + 8;
    if (id === 'fmt ') byteRate = le32(b, body + 8);
    else if (id === 'data' && byteRate) tags.duration = Math.min(len, b.length - body) / byteRate;
    else if (id === 'LIST' && str(b, body, 4) === 'INFO') {
      let p = body + 4;
      while (p + 8 <= body + len) {
        const n = le32(b, p + 4);
        const key = names[str(b, p, 4)];
        const value = clean(looseText(b.subarray(p + 8, p + 8 + n)));
        if (key && value) tags[key] ||= value;
        p += 8 + n + (n & 1);
      }
    } else if (id === 'id3 ' || id === 'ID3 ') parseID3v2(b, body, tags);
    o = body + len + (len & 1);
  }
}

function parseMP4(b, tags) {
  const containers = new Set(['moov', 'udta', 'meta', 'ilst']);
  const names = { '\u00a9nam': 'title', '\u00a9ART': 'artist', '\u00a9alb': 'album' };
  const walk = (start, end, parent) => {
    let o = start;
    while (o + 8 <= end) {
      let len = be32(b, o);
      const id = str(b, o + 4, 4);
      let head = 8;
      if (len === 1) { len = be32(b, o + 8) * 2 ** 32 + be32(b, o + 12); head = 16; }
      if (len === 0) len = end - o;
      if (len < head || o + len > end) break;
      if (containers.has(id)) walk(o + head + (id === 'meta' ? 4 : 0), o + len, id);
      else if (id === 'mvhd') {
        const p = o + head;
        const v1 = b[p] === 1;
        const scale = be32(b, p + (v1 ? 20 : 12));
        const dur = v1 ? be32(b, p + 24) * 2 ** 32 + be32(b, p + 28) : be32(b, p + 16);
        if (scale) tags.duration = dur / scale;
      } else if (parent === 'ilst' && str(b, o + head + 4, 4) === 'data') {
        const data = b.subarray(o + head + 16, o + len);
        if (names[id]) tags[names[id]] = clean(utf8.decode(data));
        else if (id === 'trkn') tags.trackNo = String((data[2] << 8) | data[3]);
        else if (id === 'covr') tags.picture = { mime: data[0] === 0x89 ? 'image/png' : 'image/jpeg', data: data.slice() };
      }
      o += len;
    }
  };
  walk(0, b.length, '');
}

export function detectFormat(b) {
  if (str(b, 0, 4) === 'fLaC') return 'flac';
  if (str(b, 0, 4) === 'RIFF' && str(b, 8, 4) === 'WAVE') return 'wav';
  if (str(b, 4, 4) === 'ftyp') return 'm4a';
  if (str(b, 0, 4) === 'OggS') return 'ogg';
  if (str(b, 0, 3) === 'ID3') {
    const after = 10 + syncsafe(b, 6);
    return str(b, after, 4) === 'fLaC' ? 'flac' : 'mp3';
  }
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return 'aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3';
  return null;
}

export const MIME = { mp3: 'audio/mpeg', flac: 'audio/flac', wav: 'audio/wav', m4a: 'audio/mp4', ogg: 'audio/ogg', aac: 'audio/aac' };

export function fromFileName(name) {
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/^\s*\d{1,3}\s*[.\-)]\s+/, '').trim();
  const parts = base.split(/\s+[-\u2013\u2014]\s+/);
  return parts.length > 1 ? { artist: parts[0], title: parts.slice(1).join(' - ') } : { title: base };
}

export function readTags(b, fileName = '') {
  const format = detectFormat(b);
  const tags = {};
  // A damaged tag should never stop a playable file from being imported.
  try {
    if (format === 'mp3') {
      const start = parseID3v2(b, 0, tags);
      const tail = parseID3v1(b, tags);
      tags.duration = mp3Duration(b, start, tail);
    } else if (format === 'flac') {
      parseFLAC(b, parseID3v2(b, 0, tags), tags);
    } else if (format === 'wav') parseWAV(b, tags);
    else if (format === 'm4a') parseMP4(b, tags);
  } catch (err) {
    console.warn('Could not read all tags from', fileName, err);
  }
  const guess = fromFileName(fileName);
  return {
    format,
    title: tags.title || guess.title || 'Untitled',
    artist: tags.artist || guess.artist || 'Unknown artist',
    album: tags.album || 'Unknown album',
    trackNo: parseInt(tags.trackNo, 10) || 0,
    duration: Number.isFinite(tags.duration) ? tags.duration : 0,
    picture: tags.picture?.data.length ? tags.picture : null,
  };
}
