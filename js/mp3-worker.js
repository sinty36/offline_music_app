import { Mp3Encoder } from '../vendor/lame.js';

const toInt16 = (floats) => {
  const out = new Int16Array(floats.length);
  for (let i = 0; i < floats.length; i++) {
    const v = Math.max(-1, Math.min(1, floats[i]));
    out[i] = v < 0 ? v * 32768 : v * 32767;
  }
  return out;
};

onmessage = ({ data: { channels, rate } }) => {
  const [left, right] = channels.map(toInt16);
  const encoder = new Mp3Encoder(right ? 2 : 1, rate, 192);
  const parts = [];
  const step = 1152 * 20;
  for (let i = 0; i < left.length; i += step) {
    const chunk = encoder.encodeBuffer(left.subarray(i, i + step), right?.subarray(i, i + step));
    if (chunk.length) parts.push(new Uint8Array(chunk));
    postMessage({ progress: Math.min(1, (i + step) / left.length) });
  }
  const end = encoder.flush();
  if (end.length) parts.push(new Uint8Array(end));
  postMessage({ done: parts });
};
