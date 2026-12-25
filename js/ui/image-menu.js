/**
 * Linkivo — js/ui/image-menu.js  (v2.1.3)
 * Purpose: right-click (PC) or long-press (Android) on an image opens a small menu of the few useful, safe actions, because the browser's own
 *          menu is blocked app-wide (owner request, v2.1.3). Three items only: Open image in new tab, Copy image link, Download image.
 * Safety:  the address must be https, http, a blob: or a data:image/ (not SVG) URL. javascript:, file: and everything else is refused.
 *          New tabs open with noopener and noreferrer. Downloads fetch with no cookies and no referrer; if the image host does not allow
 *          that (CORS), the image opens in a new tab instead so it can be saved there. Nothing is stored or logged.

 * v2.6.7 (owner): the menu is OPT-IN now. Only a real picture the person looks at (the Preview Photo and Screenshot tabs: class `pv-img`, or any image marked `data-img-menu`) gets it.
 *          Thumbnails and favicons inside lists, cards, History, Recycle Bin and Profile show nothing on right-click or long-press (they are only previews of a link).
 * API: initImageMenu() -> void     safeImageUrl(src, base) -> string|''     menuItemsFor(url) -> ['open'|'copy'|'download'...]    fileNameFor(url, mime)
 */
import { openMenu } from './popover.js';
import { toast } from './toast.js';
import { log } from '../core/logger.js';

/** Returns the absolute URL if it is safe to act on, else an empty string. Pure. */
export function safeImageUrl(src, base = 'https://linkivo.web.app/') {
  if (!src || typeof src !== 'string') return '';
  let u;
  try { u = new URL(src, base); } catch { return ''; }
  if (u.protocol === 'https:' || u.protocol === 'http:' || u.protocol === 'blob:') return u.href;
  if (u.protocol === 'data:' && /^data:image\/(png|jpe?g|gif|webp|avif|bmp|x-icon)[;,]/i.test(src)) return src;
  return '';
}

/** Which actions apply to a safe URL: data: and blob: URLs can only be downloaded (opening or copying them is useless or blocked). */
export function menuItemsFor(url) {
  if (!url) return [];
  return /^(data|blob):/i.test(url) ? ['copyimg', 'download'] : ['open', 'copyimg', 'copy', 'download'];   // v2.6.2 (owner): Copy image (the picture itself) added
}

/** A harmless file name: last path segment, letters digits dot dash underscore only, with an extension that matches the type when known. */
export function fileNameFor(url, mime = '') {
  let base = 'image';
  try { if (/^https?:/i.test(url)) base = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'image'); } catch { /* keep default */ }
  base = base.replace(/[^\w.-]+/g, '_').replace(/^\.+/, '').slice(0, 80) || 'image';
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/x-icon': 'ico', 'image/svg+xml': 'svg' }[String(mime).split(';')[0].toLowerCase()];
  return ext && !new RegExp('\\.' + ext + '$', 'i').test(base) ? `${base.replace(/\.[A-Za-z0-9]{2,5}$/, '')}.${ext}` : base;
}

function saveBlob(blob, name) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href; a.download = name; a.rel = 'noopener'; a.style.display = 'none';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

async function download(url) {
  try {
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    if (!/^image\//i.test(blob.type)) throw new Error('not an image');
    saveBlob(blob, fileNameFor(url, blob.type));
    /* v2.6.1: no toast, the screen already shows the result */
  } catch (e) {
    log.debug('image-menu', 'download fell back to a new tab', e && e.message);
    if (/^https?:/i.test(url)) { window.open(url, '_blank', 'noopener,noreferrer'); toast('Opened in a new tab. Save it from there.'); }
    else toast('Could not save this image.', { type: 'error' });
  }
}

/** v2.6.2 (owner): copies the PICTURE (not its address) to the clipboard as PNG. A site that does not allow reading its image from another page (CORS) can not be copied:
 *  the person is told and can use Copy image link or Download image instead. */
const toPng = (blob) => new Promise((resolve, reject) => {
  const u = URL.createObjectURL(blob), im = new Image();
  im.addEventListener('load', () => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d').drawImage(im, 0, 0); c.toBlob((b) => { URL.revokeObjectURL(u); b ? resolve(b) : reject(new Error('png')); }, 'image/png'); });
  im.addEventListener('error', () => { URL.revokeObjectURL(u); reject(new Error('image')); });
  im.src = u;
});
async function copyImage(url) {
  try {
    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') throw new Error('unsupported');
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    if (!/^image\//i.test(blob.type)) throw new Error('not an image');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob.type === 'image/png' ? blob : await toPng(blob) })]);
    toast('Image copied.');
  } catch (e) { log.debug('image-menu', 'copy image failed', e && e.message); toast('This image can not be copied (the site does not allow it). Try Copy image link or Download image.', { type: 'error' }); }
}

const ACTIONS = {
  copyimg: { label: 'Copy image', icon: 'copy', run: copyImage },
  open: { label: 'Open image in new tab', icon: 'external', run: (url) => { window.open(url, '_blank', 'noopener,noreferrer'); } },
  copy: { label: 'Copy image link', icon: 'link', tick: 'Copied', run: async (url) => { try { await navigator.clipboard.writeText(url); toast('Image link copied.'); } catch { toast('Could not copy the link.', { type: 'error' }); } } },
  download: { label: 'Download image', icon: 'install', run: download }
};

/** v2.6.7: true for the pictures that may open the image menu (pure, tested). */
export const isMenuImage = (img) => !!img && (img.classList.contains('pv-img') || img.hasAttribute('data-img-menu') || !!(img.closest && img.closest('[data-img-menu]')));

export function initImageMenu() {
  document.addEventListener('contextmenu', (e) => {
    const img = e.target && e.target.closest ? e.target.closest('img') : null;
    if (!img || img.closest('input, textarea, .selectable')) return;
    if (!isMenuImage(img)) return;   // v2.6.7: a thumbnail in a list is not a picture to save; the guard in core/input-guards.js still blocks the browser's own menu
    const url = safeImageUrl(img.currentSrc || img.src);
    const ids = menuItemsFor(url);
    if (!ids.length) return;
    e.preventDefault();
    // the menu needs an anchor element: a 1px invisible box at the pointer
    const anchor = document.createElement('span');
    anchor.style.cssText = `position:fixed;left:${Math.round(e.clientX)}px;top:${Math.round(e.clientY)}px;width:1px;height:1px;pointer-events:none;`;
    document.body.appendChild(anchor);
    openMenu(anchor, ids.map((id) => ({ label: ACTIONS[id].label, icon: ACTIONS[id].icon, tick: ACTIONS[id].tick, onSelect: () => ACTIONS[id].run(url) })), { align: 'start', onClose: () => anchor.remove() });
  });
}
