/**
 * Linkivo — js/ui/smooth-details.js  (v2.6.5)
 * Purpose: owner request. A native <details> opens and closes with a hard cut (the Advanced options of the Import popup). This makes the SAME element slide: the body grows or shrinks
 *          (height and a little fade) in about 200ms. Keyboard works as before (Enter / Space on the summary). Nothing moves when motion is reduced or page transitions are off,
 *          or when the browser has no Element.animate (the plain hard cut is the fallback, so the block always opens and closes).
 * v2.6.7 (owner: "collapsing eases, expanding is instant"): the native <details> opened with a hard cut in some browsers because the engine hides a closed <details> body itself, so the open animation had
 *          nothing to measure. New `disclosure()` is a plain button + grid-rows block (0fr -> 1fr, pure CSS), which eases BOTH ways the same. smoothDetails() is kept for other <details> (unused now).
 * API: disclosure({ label, icon, body, open, onToggle }) -> Element   (v2.6.7: the Advanced options of the Import form)
 *      smoothDetails(details, body) -> void      `body` = the element inside <details> that holds everything except the <summary>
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

/** v2.6.7: one button that shows/hides `body` with a height + fade ease in BOTH directions (CSS in kit.css: .disc, .disc-wrap, .disc-in). `body` stays in the DOM, hidden from keyboard and readers while closed. */
export function disclosure({ label, icon: iconEl = null, chevron = null, body, open = false, onToggle = null, cls = '' } = {}) {
  const root = document.createElement('section'); root.className = `disc ${cls}`.trim(); if (open) root.classList.add('is-open');
  const id = `disc-${Math.random().toString(36).slice(2, 8)}`;
  const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'disc-btn'; btn.setAttribute('aria-expanded', String(!!open)); btn.setAttribute('aria-controls', id);
  const text = document.createElement('span'); text.textContent = label;
  if (iconEl) btn.appendChild(iconEl); btn.appendChild(text); if (chevron) btn.appendChild(chevron);
  const wrap = document.createElement('div'); wrap.className = 'disc-wrap'; wrap.id = id; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', label);
  const inner = document.createElement('div'); inner.className = 'disc-in'; inner.appendChild(body); wrap.appendChild(inner);
  btn.addEventListener('click', () => { const on = !root.classList.contains('is-open'); root.classList.toggle('is-open', on); btn.setAttribute('aria-expanded', String(on)); if (onToggle) onToggle(on); });
  root.append(btn, wrap);
  return root;
}
