/**
 * Linkivo — js/core/input-mode.js  (v2.6.4)
 * Purpose: owner request (v2.6.4): the keyboard focus ring (the border around the thing Tab reached) showed up too often, for example around the first button of a popup that
 *          the app focused by itself after a mouse click or a tap. The ring now shows only while the person is really using the keyboard: Tab, arrow keys, Home, End.
 *          The page root gets data-input="key" after such a key and loses it at the next pointer or touch. css/core/base.css draws the ring only under that attribute.
 * API: installInputMode() -> remove()      isKeyboardKey(key) -> boolean (pure)
 */
export const isKeyboardKey = (key) => key === 'Tab' || key === 'Home' || key === 'End' || (typeof key === 'string' && key.startsWith('Arrow'));
export function installInputMode() {
  const root = document.documentElement;
  const onKey = (e) => { if (isKeyboardKey(e.key)) root.dataset.input = 'key'; };
  const onPtr = () => { delete root.dataset.input; };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPtr, true);
  document.addEventListener('touchstart', onPtr, { capture: true, passive: true });
  return () => { document.removeEventListener('keydown', onKey, true); document.removeEventListener('pointerdown', onPtr, true); document.removeEventListener('touchstart', onPtr, true); };
}
