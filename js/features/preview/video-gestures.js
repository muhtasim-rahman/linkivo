/**
 * Linkivo — js/features/preview/video-gestures.js  (v2.7.4)
 * Purpose: touch and mouse gestures on the preview's video (owner): double tap the left or right third for -10 / +10 seconds (more taps add up), double tap the middle for fullscreen,
 *          one tap plays or pauses, press and hold plays at 2x until you let go, and in fullscreen a finger moving up or down changes the volume.
 *          A small note in the middle says what happened.
 * API: zoneOf(x, width) -> -1 | 0 | 1 (pure)      attachGestures(box, video, { toggle, seekBy, setVolume, fullscreen }) -> { note(text, side?, keep?), dispose() }
 */
import { h } from '../../core/dom.js';

export const zoneOf = (x, width) => (x < width / 3 ? -1 : x > (width * 2) / 3 ? 1 : 0);
const TAP_MS = 300, HOLD_MS = 450, SLOP = 12;

export function attachGestures(box, video, { toggle, seekBy, setVolume, fullscreen }) {
  const hud = h('div', { class: 'vp-hud', role: 'status', 'aria-live': 'polite' });
  box.appendChild(hud);
  let down = null, holdTimer = 0, tapTimer = 0, hudTimer = 0, holding = false, rate = 1, lastTap = 0, lastZone = 0, added = 0;
  const note = (text, side = 0, keep = false) => { clearTimeout(hudTimer); hud.textContent = text; hud.dataset.side = String(side); hud.classList.remove('is-on'); void hud.offsetWidth; hud.classList.add('is-on'); if (!keep) hudTimer = setTimeout(() => hud.classList.remove('is-on'), 700); };
  const stopHold = () => { clearTimeout(holdTimer); if (!holding) return false; holding = false; video.playbackRate = rate; hud.classList.remove('is-on'); return true; };

  video.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    down = { x: e.clientX, y: e.clientY, volume: video.volume, moved: false };
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { if (!down || down.moved || video.paused) return; holding = true; rate = video.playbackRate; video.playbackRate = 2; note('2× speed', 0, true); }, HOLD_MS);
  });
  video.addEventListener('pointermove', (e) => {
    if (!down || holding) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.hypot(dx, dy) > SLOP) { down.moved = true; clearTimeout(holdTimer); }
    if (down.moved && e.pointerType === 'touch' && box.classList.contains('is-fs') && Math.abs(dy) > Math.abs(dx)) setVolume(down.volume - dy / Math.max(1, box.clientHeight));
  });
  const end = (e) => {
    const d = down; down = null;
    if (stopHold() || !d || d.moved || e.type === 'pointercancel') return;
    const r = box.getBoundingClientRect(), zone = zoneOf(e.clientX - r.left, r.width || 1), now = performance.now(), again = now - lastTap < TAP_MS && zone === lastZone;
    lastTap = now; lastZone = zone; clearTimeout(tapTimer);
    if (!again) { added = 0; tapTimer = setTimeout(toggle, TAP_MS); return; }
    if (!zone) { lastTap = 0; fullscreen(); return; }
    added += 10; seekBy(zone * 10); note(`${zone > 0 ? '+' : '−'}${added} s`, zone);
  };
  video.addEventListener('pointerup', end); video.addEventListener('pointercancel', end);
  video.addEventListener('contextmenu', (e) => e.preventDefault());   // a long press is "2x", not a menu
  return { note, dispose: () => { clearTimeout(holdTimer); clearTimeout(tapTimer); clearTimeout(hudTimer); } };
}
