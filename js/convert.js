// Converts a track to MP3 on this device, only when asked.

const RATE = 44100;

export async function toMP3(blob, info, onProgress) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const decoded = await new Offline(2, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  const channels = [];
  for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) channels.push(decoded.getChannelData(c).slice());

  const worker = new Worker(new URL('./mp3-worker.js', import.meta.url), { type: 'module' });
  try {
    const data = await new Promise((resolve, reject) => {
      worker.onerror = () => reject(new Error('Conversion failed'));
      worker.onmessage = ({ data: msg }) => (msg.done ? resolve(msg.done) : onProgress?.(msg.progress));
      worker.postMessage({ channels, rate: decoded.sampleRate }, channels.map((c) => c.buffer));
    });
    return new Blob([await id3(info), ...data], { type: 'audio/mpeg' });
  } finally {
    worker.terminate();
  }
}

// Writes title, artist, album and cover into the new file.
async function id3(info) {
  const enc = new TextEncoder();
  const frame = (id, body) => {
    const out = new Uint8Array(10 + body.length);
    out.set(enc.encode(id));
    const n = body.length;
    // ID3v2.4 sizes are "syncsafe": 7 bits per byte.
    out.set([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127], 4);
    out.set(body, 10);
    return out;
  };
  const text = (id, value) => frame(id, new Uint8Array([3, ...enc.encode(value)]));
  const frames = [text('TIT2', info.title), text('TPE1', info.artist), text('TALB', info.album)];
  if (info.trackNo) frames.push(text('TRCK', String(info.trackNo)));
  if (info.picture) {
    const head = [3, ...enc.encode(info.picture.mime), 0, 3, 0];
    const body = new Uint8Array(head.length + info.picture.data.length);
    body.set(head);
    body.set(info.picture.data, head.length);
    frames.push(frame('APIC', body));
  }
  const size = frames.reduce((n, f) => n + f.length, 0);
  const header = new Uint8Array([73, 68, 51, 4, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]);
  return new Blob([header, ...frames]);
}
