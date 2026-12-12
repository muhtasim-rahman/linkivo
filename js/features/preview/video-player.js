/**
 * Linkivo — js/features/preview/video-player.js  (v2.6.12)
 * Purpose: owner request (v2.6.12): "the video preview does not look right, fix it, use a small library inside if needed so it follows our design, keep it minimal, fix the height while loading".
 *          A tiny player on top of the browser's own <video> (no library: nothing to load, no CSP change, fully in the app's colours). It replaces the native control bar, which looked different on every browser.
 *          The box keeps a 16:9 shape while the video loads (no collapse to 130 px, no jump), then takes the real shape of the video. States: loading, buffering, playing, error (with an Open in new tab link).
 *          Controls: play/pause (also a tap on the picture), time, seek bar, mute + volume, speed (1x, 1.25x, 1.5x, 2x, 0.75x), fullscreen. Keys (box focused): Space or K play, Left/Right 5 s, M mute, F fullscreen.
 *          The bar fades away while a video plays and nobody moves; it comes back on move, tap, focus or pause.
 * API: createVideoPlayer({ src, title, openHref }) -> { el, dispose }       fmtTime(sec) -> 'm:ss' | 'h:mm:ss'      clampAspect(w, h) -> number      nextSpeed(cur) -> number      SPEEDS
 */
import { h } from '../../core/dom.js';
import { icon } from '../../ui/icons.js';

export const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
export const nextSpeed = (cur) => SPEEDS[(Math.max(0, SPEEDS.indexOf(cur)) + 1) % SPEEDS.length];
export const clampAspect = (w, hh) => (w > 0 && hh > 0 ? Math.min(2.4, Math.max(0.5625, w / hh)) : 16 / 9);   // between a phone video (9:16) and a cinema video (2.4:1)
export function fmtTime(sec) {
  const t = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0, m = Math.floor(t / 60) % 60, s = t % 60, hr = Math.floor(t / 3600);
  return hr ? `${hr}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

export function createVideoPlayer({ src, title = 'Video', openHref = '' }) {
  const video = h('video', { class: 'vp-v', playsinline: true, preload: 'metadata', 'aria-label': title });
  video.src = src;
  const spinner = h('div', { class: 'vp-state', role: 'status' }, h('span', { class: 'dots', 'aria-hidden': 'true' }), h('span', { text: 'Loading' }));
  const big = h('button', { type: 'button', class: 'vp-big', 'aria-label': 'Play' }, icon('play', { size: 30 }));
  const play = h('button', { type: 'button', class: 'vp-b', 'aria-label': 'Play', 'data-tip': 'Play / pause' }, icon('play', { size: 20 }));
  const time = h('span', { class: 'vp-time', text: '0:00 / 0:00' });
  const seek = h('input', { type: 'range', class: 'vp-seek', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Seek' });
  const mute = h('button', { type: 'button', class: 'vp-b', 'aria-label': 'Mute', 'data-tip': 'Mute' }, icon('volume', { size: 20 }));
  const speed = h('button', { type: 'button', class: 'vp-b vp-speed', 'aria-label': 'Playback speed', 'data-tip': 'Speed', text: '1x' });
  const full = h('button', { type: 'button', class: 'vp-b', 'aria-label': 'Fullscreen', 'data-tip': 'Fullscreen' }, icon('expand', { size: 20 }));
  const bar = h('div', { class: 'vp-bar' }, play, time, seek, mute, speed, full);
  const box = h('div', { class: 'vp is-loading', tabindex: '0', role: 'group', 'aria-label': `Video player: ${title}` }, video, spinner, big, bar);
  box.style.setProperty('--vp-ar', String(16 / 9));
  let idleTimer = 0, seeking = false;

  const paused = () => video.paused || video.ended;
  const sync = () => {
    const p = paused();
    box.classList.toggle('is-paused', p);
    const ic = icon(p ? 'play' : 'pause', { size: 20 }); play.replaceChildren(ic); play.setAttribute('aria-label', p ? 'Play' : 'Pause');
    big.setAttribute('aria-label', p ? 'Play' : 'Pause');
  };
  const wake = () => { box.classList.add('is-awake'); clearTimeout(idleTimer); if (!paused()) idleTimer = setTimeout(() => box.classList.remove('is-awake'), 2600); };
  const toggle = () => { if (paused()) { const r = video.play(); if (r && r.catch) r.catch(() => {}); } else video.pause(); wake(); };
  const clock = () => { const d = video.duration; time.textContent = `${fmtTime(video.currentTime)} / ${fmtTime(d)}`; if (!seeking && d > 0) seek.value = String(Math.round((video.currentTime / d) * 1000)); seek.style.setProperty('--vp-p', `${(Number(seek.value) / 10).toFixed(1)}%`); };
  const goFull = () => { const d = document; if (d.fullscreenElement) d.exitFullscreen && d.exitFullscreen(); else if (box.requestFullscreen) box.requestFullscreen().catch(() => {}); else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen(); };
  const fsChange = () => { const on = document.fullscreenElement === box; box.classList.toggle('is-fs', on); full.replaceChildren(icon(on ? 'shrink' : 'expand', { size: 20 })); full.setAttribute('aria-label', on ? 'Exit fullscreen' : 'Fullscreen'); };

  video.addEventListener('loadedmetadata', () => { box.style.setProperty('--vp-ar', String(clampAspect(video.videoWidth, video.videoHeight))); box.classList.remove('is-loading'); clock(); });
  video.addEventListener('loadeddata', () => box.classList.remove('is-loading'));
  video.addEventListener('waiting', () => box.classList.add('is-buffering'));
  for (const ev of ['playing', 'canplay', 'seeked']) video.addEventListener(ev, () => box.classList.remove('is-buffering', 'is-loading'));
  video.addEventListener('play', () => { sync(); wake(); }); video.addEventListener('pause', () => { sync(); wake(); }); video.addEventListener('ended', () => { sync(); wake(); });
  video.addEventListener('timeupdate', clock); video.addEventListener('durationchange', clock);
  video.addEventListener('volumechange', () => { const m = video.muted || video.volume === 0; mute.replaceChildren(icon(m ? 'volume-off' : 'volume', { size: 20 })); mute.setAttribute('aria-label', m ? 'Unmute' : 'Mute'); });
  video.addEventListener('error', () => {
    box.classList.remove('is-loading', 'is-buffering'); box.classList.add('is-error');
    const msg = h('div', { class: 'vp-state vp-err', role: 'alert' }, h('strong', { text: 'This video could not be played here.' }), h('span', { text: 'The site may only allow it on its own page, or the address expired.' }),
      openHref ? h('a', { class: 'btn btn-sm btn-primary', href: openHref, target: '_blank', rel: 'noopener noreferrer' }, icon('external', { size: 16 }), 'Open in new tab') : null);
    box.querySelector('.vp-err')?.remove(); box.appendChild(msg);
  });

  big.addEventListener('click', toggle); play.addEventListener('click', toggle);
  video.addEventListener('click', toggle);
  mute.addEventListener('click', () => { video.muted = !video.muted; wake(); });
  speed.addEventListener('click', () => { const n = nextSpeed(video.playbackRate); video.playbackRate = n; speed.textContent = `${n}x`; wake(); });
  full.addEventListener('click', () => { goFull(); wake(); });
  seek.addEventListener('input', () => { seeking = true; if (video.duration > 0) { video.currentTime = (Number(seek.value) / 1000) * video.duration; } clock(); wake(); });
  seek.addEventListener('change', () => { seeking = false; });
  box.addEventListener('pointermove', wake); box.addEventListener('pointerdown', wake); box.addEventListener('focusin', wake);
  box.addEventListener('keydown', (e) => {
    if (e.target && e.target.closest && e.target.closest('.vp-seek')) return;   // the range input has its own arrow keys
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
    else if (k === 'arrowleft') { e.preventDefault(); video.currentTime = Math.max(0, video.currentTime - 5); wake(); }
    else if (k === 'arrowright') { e.preventDefault(); video.currentTime = Math.min(video.duration || 1e9, video.currentTime + 5); wake(); }
    else if (k === 'm') { video.muted = !video.muted; wake(); }
    else if (k === 'f') { goFull(); }
  });
  document.addEventListener('fullscreenchange', fsChange);
  sync(); wake();
  return { el: box, dispose: () => { clearTimeout(idleTimer); document.removeEventListener('fullscreenchange', fsChange); try { video.pause(); } catch { /* ignore */ } video.removeAttribute('src'); video.load(); } };
}
