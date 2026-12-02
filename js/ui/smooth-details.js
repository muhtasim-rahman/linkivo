/**
 * Linkivo — js/ui/smooth-details.js  (v2.6.5)
 * Purpose: owner request. A native <details> opens and closes with a hard cut (the Advanced options of the Import popup). This makes the SAME element slide: the body grows or shrinks
 *          (height and a little fade) in about 200ms. Keyboard works as before (Enter / Space on the summary). Nothing moves when motion is reduced or page transitions are off,
 *          or when the browser has no Element.animate (the plain hard cut is the fallback, so the block always opens and closes).
 * API: smoothDetails(details, body) -> void      `body` = the element inside <details> that holds everything except the <summary>
 *      motionAllowed() -> boolean (pure enough to test)
 */
export function motionAllowed(doc = typeof document !== 'undefined' ? document : null, mm = typeof matchMedia === 'function' ? matchMedia : null) {
  if (!doc) return false;
  const root = doc.documentElement, d = root ? root.dataset : {};
  if (d.transitions === 'off' || d.motion === 'reduce') return false;
  if ((d.motion === undefined || d.motion === 'system') && mm && mm('(prefers-reduced-motion: reduce)').matches) return false;
  return true;
}

export function smoothDetails(details, body) {
  const summary = details && details.querySelector('summary');
  if (!summary || !body) return;
  let anim = null;
  summary.addEventListener('click', (e) => {
    e.preventDefault();
    const canAnimate = typeof body.animate === 'function' && motionAllowed();
    if (anim) { anim.cancel(); anim = null; body.style.overflow = ''; }
    if (!details.open) {
      details.open = true;
      if (!canAnimate) return;
      const full = body.scrollHeight;
      body.style.overflow = 'hidden';
      anim = body.animate([{ height: '0px', opacity: 0 }, { height: `${full}px`, opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' });
      anim.onfinish = anim.oncancel = () => { body.style.overflow = ''; anim = null; };
    } else {
      if (!canAnimate) { details.open = false; return; }
      const from = body.offsetHeight;
      body.style.overflow = 'hidden';
      anim = body.animate([{ height: `${from}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 180, easing: 'ease-in' });
      anim.onfinish = () => { details.open = false; body.style.overflow = ''; anim = null; };
      anim.oncancel = () => { body.style.overflow = ''; anim = null; };
    }
  });
}
