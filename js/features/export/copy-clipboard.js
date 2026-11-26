/**
 * Linkivo — js/features/export/copy-clipboard.js  (v2.6.1)
 * Purpose: put text on the clipboard from a button tap, even when building the text takes a moment (a long list). Safari and iOS only allow a clipboard write
 *          that starts inside the tap, so the text is handed over as a PROMISE (ClipboardItem) and not awaited first. Falls back to writeText, then to "manual".
 * API: copyToClipboard(textOrPromise) -> Promise<'item' | 'text' | 'manual'>   ('manual' = the browser refused; the caller shows the text to copy by hand)
 */
export async function copyToClipboard(textOrPromise) {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const clip = nav && nav.clipboard;
  if (!clip) return 'manual';
  try {
    if (typeof ClipboardItem === 'function' && typeof clip.write === 'function') {
      const blob = Promise.resolve(textOrPromise).then((s) => new Blob([String(s)], { type: 'text/plain' }));
      await clip.write([new ClipboardItem({ 'text/plain': blob })]);
      return 'item';
    }
  } catch { /* fall through to writeText */ }
  try { await clip.writeText(String(await textOrPromise)); return 'text'; }
  catch { return 'manual'; }
}
