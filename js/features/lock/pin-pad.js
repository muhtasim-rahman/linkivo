/**
 * Linkivo — js/features/lock/pin-pad.js  (v2.5.0, v2.5.1)
 * v2.5.1 (owner: "on a PC, clicking keys and typing mix up, and the last key stays lit"): the keys never take focus from a mouse click (mousedown is cancelled), focus stays on the pad, a typed digit
 *          flashes its key for a moment (class is-hit), Space/Enter on a focused key no longer adds a digit twice, and the digits of the physical keyboard work anywhere on the page while a pad
 *          is on screen (only the newest pad listens, so the lock screen below a PIN popup stays quiet).
 * Purpose: the PIN keypad used by the lock screen and by every place that asks for a PIN (4 to 8 digits). Big round keys (56px, comfortable for a thumb), dots that grow as digits
 *          are typed, a check key (or Enter, or the 8th digit) to send, backspace, and the physical keyboard works too. After a wrong PIN the dots shake once; while the app is
 *          locked out the keys are disabled and a countdown is shown. The PIN is only ever held in memory here, in a variable that is cleared after use.
 * API: buildPinPad({ onSubmit(pin) -> Promise, min = 4, max = 8, submitLabel, autoAt (length or () => length, v2.5.2), autoMax (default true), kind: 'app' | 'vault' (v2.7.8) }) -> { el, reset(), message(text, kind?), shake(), lockFor(seconds, text?), setBusy(bool), focus() }
 *      isWeakPin(pin) -> boolean   (pure, tested: all the same digit, or a straight run up or down)
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';
import { formatWait } from '../../core/lockout.js';

export function isWeakPin(pin) {
  const p = String(pin); if (p.length < 4) return true;
  if (/^(\d)\1+$/.test(p)) return true;
  const d = [...p].map(Number); const step = d[1] - d[0];
  return (step === 1 || step === -1) && d.every((v, i) => i === 0 || v - d[i - 1] === step);
}

const pads = [];   // every live pad, newest last (see docKey)
/* v2.7.8 (owner: the two looked the same and were easy to mix up): the app PIN is a phone with a padlock in the accent colour with round keys;
 * the folder code is a safe in brass with square keys, six slots and a dial that turns with every digit. */
const ART = {
  app: '<rect x="22" y="4" width="36" height="64" rx="9" class="a-body"/><path d="M34 10h12" class="a-line"/><path d="M33 36v-5a7 7 0 0 1 14 0v5" class="a-line"/><rect x="29" y="36" width="22" height="18" rx="5" class="a-fill"/><circle cx="40" cy="44" r="2.6" class="a-hole"/><path d="M40 45v4" class="a-hole-l"/>',
  vault: '<rect x="6" y="6" width="68" height="58" rx="10" class="a-body"/><rect x="13" y="13" width="54" height="44" rx="6" class="a-line"/><path d="M13 23h-5M13 47h-5M18 64v4M62 64v4" class="a-line"/><g class="a-dial"><circle cx="40" cy="35" r="13" class="a-fill"/><circle cx="40" cy="35" r="4" class="a-hole"/><path d="M40 22v6M40 42v6M27 35h6M47 35h6" class="a-hole-l"/></g><path d="M58 31v8" class="a-line"/>'
};
const artFor = (kind) => {
  const box = h('div', { class: 'pin-art', 'aria-hidden': 'true' });
  box.innerHTML = `<svg viewBox="0 0 80 72" width="80" height="72" fill="none">${ART[kind]}</svg>`;   // safe: the two fixed drawings of this file, no outside text
  return box;
};
export function buildPinPad({ onSubmit, min: minIn = 4, max: maxIn = 8, submitLabel = 'Unlock', autoAt = 0, autoMax = true, kind = 'app' } = {}) {
  // v2.5.4: min and max may be functions, so a pad that was built for a known PIN length opens up again (4 to 8) once that length turned out to be stale (the PIN was changed on another device)
  const lo = () => (typeof minIn === 'function' ? minIn() : minIn), hi = () => (typeof maxIn === 'function' ? maxIn() : maxIn);
  let value = '', busy = false, until = 0, timer = 0, api = null;
  const dots = h('div', { class: 'pin-dots', role: 'img' });
  const msg = h('p', { class: 'pin-msg', role: 'status', 'aria-live': 'polite' });
  const keys = [];
  const key = (label, cls, fn, aria) => { const b = h('button', { type: 'button', class: ['pin-key', cls], 'aria-label': aria || String(label), tabindex: '-1', on: { click: (e) => { fn(e); if (e.detail > 0) el.focus({ preventScroll: true }); }, mousedown: (e) => e.preventDefault(), keydown: (e) => { if (e.key === ' ' || e.key === 'Enter') e.preventDefault(); } } }, typeof label === 'string' || typeof label === 'number' ? h('span', { text: String(label) }) : label); keys.push(b); return b; };
  const digit = (n) => key(n, 'is-digit', () => add(String(n)));
  const back = key(icon('arrow-left', { size: 22 }), 'is-aux', () => { value = value.slice(0, -1); paint(); }, 'Delete the last digit');
  const go = key(icon('check', { size: 24 }), 'is-go', () => submit(), submitLabel);
  const grid = h('div', { class: 'pin-grid' }, ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit), back, digit(0), go);
  const badge = h('div', { class: 'pin-kind' }, h('b', { text: kind === 'vault' ? 'Folder code' : 'App PIN' }), h('span', { text: kind === 'vault' ? 'Opens locked folders' : 'Opens Linkivo' }));
  const el = h('div', { class: ['pin', `is-${kind === 'vault' ? 'vault' : 'app'}`], tabindex: '-1' }, h('div', { class: 'pin-head' }, artFor(kind === 'vault' ? 'vault' : 'app'), badge), dots, msg, grid);

  function paint() {
    const n = Math.max(lo(), value.length), known = typeof autoAt === 'function' ? autoAt() : autoAt;
    const more = !known && value.length >= lo() && value.length < hi();   // v2.7.4 (owner): 4 filled and room for more = one dashed slot (then 6th ... 8th)
    dots.replaceChildren(...Array.from({ length: n }, (_, i) => h('span', { class: ['pin-dot', i < value.length && 'is-on'] })), ...(more ? [h('span', { class: 'pin-dot is-more' })] : []));
    dots.setAttribute('aria-label', `${value.length} digit${value.length === 1 ? '' : 's'} entered, at least ${lo()}`);
    const off = busy || until > Date.now();
    el.style.setProperty('--turn', `${value.length * 60}deg`);
    for (const k of keys) k.disabled = off;
    go.disabled = off || value.length < lo(); back.disabled = off || !value.length;
  }
  function add(d) { if (busy || until > Date.now() || value.length >= hi()) return; value += d; message(''); paint();
    const at = typeof autoAt === 'function' ? autoAt() : autoAt;   // v2.5.2: the PIN gate can check as soon as the known PIN length is reached
    if ((at && value.length === at) || (autoMax && value.length === hi())) submit(); }
  async function submit() {
    if (busy || value.length < lo() || until > Date.now()) return;
    const pin = value; busy = true; paint();
    try { await onSubmit(pin); } finally { busy = false; value = ''; paint(); }   // the digits are dropped whatever happened
  }
  function message(text, kind = '') { msg.textContent = text || ''; msg.className = ['pin-msg', kind && `is-${kind}`].filter(Boolean).join(' '); }
  function shake() { dots.classList.remove('is-shake'); void dots.offsetWidth; dots.classList.add('is-shake'); }
  function lockFor(seconds, text = 'Too many wrong PINs.') {
    clearInterval(timer); until = Date.now() + seconds * 1000;
    const tick = () => { const left = Math.ceil((until - Date.now()) / 1000); if (left <= 0) { clearInterval(timer); until = 0; message(''); paint(); return; } message(`${text} Try again in ${formatWait(left)}.`, 'error'); };
    tick(); paint(); timer = setInterval(tick, 1000);
  }
  const hit = (d) => { const k = keys.find((b) => b.classList.contains('is-digit') && b.textContent === d); if (!k) return; k.classList.add('is-hit'); setTimeout(() => k.classList.remove('is-hit'), 140); };
  function onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if (/^\d$/.test(e.key)) { e.preventDefault(); hit(e.key); add(e.key); } else if (e.key === 'Backspace') { e.preventDefault(); value = value.slice(0, -1); paint(); } else if (e.key === 'Enter') { e.preventDefault(); submit(); }
  }
  // Only the newest connected pad answers the keyboard, and never while the person is typing in a text field (the password step of Forgot PIN).
  const docKey = (e) => {
    if (pads[pads.length - 1] !== api || !el.isConnected) return;
    const t = e.target; if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    onKey(e);
  };
  pads.push(api = {}); document.addEventListener('keydown', docKey);
  paint();
  Object.assign(api, { el, reset() { value = ''; paint(); }, message, shake, lockFor, setBusy(b) { busy = !!b; paint(); }, focus() { el.focus({ preventScroll: true }); }, destroy() { clearInterval(timer); document.removeEventListener('keydown', docKey); const i = pads.indexOf(api); if (i >= 0) pads.splice(i, 1); } });
  return api;
}
