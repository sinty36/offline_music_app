// Small building blocks: elements, icons, covers, toasts, menus and dialogs.
// Text from audio files is untrusted, so it only ever goes in as text, never as HTML.

import { ICONS } from './icons.js';

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style') el.style.cssText = value;
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

export function icon(name, cls = '') {
  const span = h('span', { class: `icon icon-${name} ${cls}`.trim(), 'aria-hidden': 'true' });
  span.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return span;
}

export function iconButton(label, name, props = {}) {
  const { class: cls = '', ...rest } = props;
  return h('button', { type: 'button', class: `icon-btn ${cls}`.trim(), 'aria-label': label, title: label, ...rest }, icon(name));
}

// The OFFLINE mark: a ring left open at the top, with three level bars inside.
export function mark() {
  const span = h('span', { class: 'mark', 'aria-hidden': 'true' });
  span.innerHTML = '<svg viewBox="0 0 48 48"><defs><linearGradient id="mark-fill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a259ff"/><stop offset="1" stop-color="#2e7dff"/></linearGradient></defs><rect width="48" height="48" rx="12" fill="url(#mark-fill)"/><g fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"><path d="M30.5 11.700A14 14 0 1 1 17.500 11.700"/><path d="M18 22v6M24 17.500v15M30 21v8"/></g></svg>';
  return span;
}

export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isWide = () => matchMedia('(min-width: 861px)').matches;

export const go = (name, arg) => {
  location.hash = arg === undefined ? name : `${name}:${encodeURIComponent(arg)}`;
};

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds % 60);
  const m = Math.floor(seconds / 60) % 60;
  const hours = Math.floor(seconds / 3600);
  const tail = `${String(s).padStart(2, '0')}`;
  return hours ? `${hours}:${String(m).padStart(2, '0')}:${tail}` : `${m}:${tail}`;
}

export function formatSize(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function cover(item, cls = '') {
  if (item?.thumb) return h('img', { class: `cover ${cls}`.trim(), src: item.thumb, alt: '', draggable: 'false' });
  const seed = [...(item?.album || item?.title || '')].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
  return h('span', { class: `cover placeholder ${cls}`.trim(), style: `--hue:${222 + (seed % 72)}` }, icon('music'));
}

export function toast(message, { action, onAction } = {}) {
  const box = document.getElementById('toasts');
  const el = h('div', { class: 'toast', role: 'status' }, h('span', {}, message));
  if (action) el.append(h('button', { type: 'button', onclick: () => { el.remove(); onAction(); } }, action));
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => el.remove(), action ? 6000 : 3500);
}

const openSheets = [];

export function sheet(content, { title, label, onClose } = {}) {
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || label || 'Menu' },
    title && h('h2', {}, title), content);
  const layer = h('div', { class: 'layer', onclick: (e) => { if (e.target === layer) close(); } }, panel);
  const previous = document.activeElement;
  let open = true;
  function close(result) {
    if (!open) return;
    open = false;
    layer.remove();
    openSheets.splice(openSheets.indexOf(close), 1);
    previous?.focus?.({ preventScroll: true });
    onClose?.(result);
  }
  close.layer = layer;
  close.panel = panel;
  document.getElementById('overlays').append(layer);
  openSheets.push(close);
  (panel.querySelector('input:not([type=file])') || panel.querySelector('button'))?.focus({ preventScroll: true });
  return close;
}

export function closeTopSheet() {
  const close = openSheets.at(-1);
  close?.();
  return Boolean(close);
}

// A popover next to the button on a computer, a bottom sheet on a phone.
export function menu(header, items, anchor) {
  const list = h('div', { class: 'menu' }, items.filter(Boolean).map((item) =>
    h('button', { type: 'button', class: item.danger && 'danger', onclick: () => { close(); item.run(); } },
      icon(item.icon), item.label)));
  const close = sheet([header, list], { label: 'Song options' });
  if (anchor && isWide()) {
    const at = anchor.getBoundingClientRect();
    const { panel, layer } = close;
    layer.classList.add('popover');
    const height = panel.offsetHeight;
    const below = at.bottom + 6;
    panel.style.left = `${Math.max(8, Math.min(at.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 8))}px`;
    panel.style.top = `${below + height < innerHeight - 8 ? below : Math.max(8, at.top - height - 6)}px`;
  }
  return close;
}

export function confirmDialog({ title, text, ok, danger }) {
  return new Promise((resolve) => {
    const actions = h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => close(false) }, 'Cancel'),
      h('button', { type: 'button', class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => close(true) }, ok));
    const close = sheet([h('p', { class: 'sheet-text' }, text), actions], { title, onClose: (r) => resolve(Boolean(r)) });
  });
}

export function promptDialog({ title, label, value = '', ok }) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'text', value, maxlength: '80', autocomplete: 'off' });
    const form = h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) close(input.value.trim()); } },
      h('label', {}, label, input),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onclick: () => close() }, 'Cancel'),
        h('button', { class: 'btn primary' }, ok)));
    const close = sheet(form, { title, onClose: (r) => resolve(r || null) });
    input.select();
  });
}

// Drag a handle to reorder a list. Works with mouse and touch.
export function sortable(list, onMove) {
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.drag');
    if (!handle) return;
    e.preventDefault();
    const item = handle.closest('li');
    const items = [...list.children];
    const from = items.indexOf(item);
    const height = item.getBoundingClientRect().height;
    const startY = e.clientY;
    let to = from;
    handle.setPointerCapture(e.pointerId);
    item.classList.add('dragging');
    const move = (ev) => {
      item.style.transform = `translateY(${ev.clientY - startY}px)`;
      to = Math.max(0, Math.min(items.length - 1, from + Math.round((ev.clientY - startY) / height)));
      items.forEach((el, i) => {
        if (el === item) return;
        const shift = i > from && i <= to ? -height : i < from && i >= to ? height : 0;
        el.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const end = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
      items.forEach((el) => { el.style.transform = ''; });
      item.classList.remove('dragging');
      if (to !== from) onMove(from, to);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  });
}
