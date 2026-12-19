/**
 * Linkivo — js/features/vault/share-notice.js  (v2.6.1, owner request; rewritten v2.6.3)
 * Purpose: the popups about sharing page details anonymously (title, picture) to make links load faster.
 *   offerShareVault({ noticeWhenOn })   after EVERY folder-lock setup and code change (v2.6.3, owner):
 *       - "Include locked folders" is OFF  -> a permission popup that can not be dismissed (no close icon, no tap outside, no Escape or Back): Allow turns it on, Don't allow keeps it off.
 *         If the page is reloaded while it shows, it shows once more after the reload; reloaded again, it is not shown and the setting simply stays off (resumeShareVaultPrompt()).
 *       - it is ON and `noticeWhenOn` -> the calm one-time notice of v2.6.1 (it also confirms "Folder lock is on"; asked once, the choice lives in Settings, Security).
 *       - the main switch "Share page details anonymously" is OFF -> nothing (the locked-folders switch depends on it).
 *   askKeepSharing()    when the person turns "Share page details anonymously" OFF: a strong recommendation to keep it on, with "Learn more" to the Privacy page. Off stays off unless they choose "Keep it on".
 * API: offerShareVault(opts) -> Promise<boolean> (true = a popup was shown)    resumeShareVaultPrompt() -> Promise<boolean>    askKeepSharing() -> Promise<boolean> (true = kept on)
 *      pendingAction(pending) -> 'show' | 'drop' (pure, tested)
 */
import { h } from '../../core/dom.js';
import { prefs } from '../../core/local-prefs.js';
import { openSheet } from '../../ui/sheet.js';

const K_PEND = 'meta.shareVaultPending';   // how many times the permission popup was started without an answer (0, 1, 2)
/** Pure: what to do at the start of the app with the stored counter. 1 = shown once and never answered -> show it a second time; 2 or more -> stop asking, the setting stays off. */
export const pendingAction = (n) => (n === 1 ? 'show' : 'drop');

function permissionPopup() {
  prefs.set(K_PEND, (Number(prefs.get(K_PEND, 0)) || 0) + 1);
  return new Promise((resolve) => {
    const answer = (allow) => { if (allow) prefs.set('meta.shareVault', true); prefs.set(K_PEND, 0); };
    openSheet({
      title: 'Share locked links too?',
      dismissible: false,   // a real choice: no close icon, no tap outside, no Escape, no Back
      body: h('div', { class: 'share-notice' },
        h('p', { text: 'Folder lock is on. "Include locked folders" is off, so the page titles and pictures of your locked links are not shared.' }),
        h('p', { text: 'If you allow it, Linkivo shares them anonymously to load links faster: never the folder, its name or you.' }),
        h('p', { class: 'help', text: 'You can change this later in Settings, Security.' })),
      actions: [{ label: 'Don\u2019t allow', variant: 'quiet', onClick: () => answer(false) }, { label: 'Allow', variant: 'primary', onClick: () => answer(true) }],
      onClose: () => resolve(true)
    });
  });
}

function noticeOnce() {
  if (prefs.get('meta.shareVaultAsked', false) === true) return Promise.resolve(false);
  prefs.set('meta.shareVaultAsked', true);
  return new Promise((resolve) => {
    openSheet({
      title: 'Folder lock is on',
      body: h('div', { class: 'share-notice' },
        h('p', { text: 'To load links faster, Linkivo shares page titles and pictures anonymously, locked links too. Never the folder, its name or you.' }),
        h('p', { class: 'help', text: 'You can change this in Settings, Security.' })),
      actions: [{ label: 'Turn off for locked links', onClick: () => { prefs.set('meta.shareVault', false); } }, { label: 'OK', variant: 'primary' }],
      onClose: () => resolve(true)
    });
  });
}

export function offerShareVault({ noticeWhenOn = true } = {}) {
  if (prefs.get('meta.share', true) === false) return Promise.resolve(false);
  if (prefs.get('meta.shareVault', true) === false) return permissionPopup();
  return noticeWhenOn ? noticeOnce() : Promise.resolve(false);
}

/** Called once the app is up: a permission popup that was reloaded away is shown a second time, never a third. */
export async function resumeShareVaultPrompt() {
  const n = Number(prefs.get(K_PEND, 0)) || 0; if (!n) return false;
  if (pendingAction(n) === 'drop' || prefs.get('meta.share', true) === false || prefs.get('meta.shareVault', true) !== false) { prefs.set(K_PEND, 0); return false; }
  return permissionPopup();
}

export function askKeepSharing() {
  return new Promise((resolve) => {
    let off = false;   // v2.7.2 (owner): only the "Turn off anyway" button turns it off; closing the popup any other way keeps it on
    openSheet({
      title: 'Keep sharing page details on?',
      body: h('div', { class: 'share-notice' },
        h('p', { text: 'We strongly recommend keeping this on. It helps everyone load links faster, and it works because people share anonymously.' }),
        h('p', { text: 'Your links stay completely secure. No personal data is shared, and nobody can see the details of a link unless they already have that exact link.' }),
        h('p', { class: 'help' }, h('a', { href: '/privacy', class: 'link-btn', text: 'Learn more' }))),
      actions: [{ label: 'Turn off anyway', variant: 'quiet', onClick: () => { off = true; } }, { label: 'Keep it on', variant: 'primary' }],
      onClose: () => { if (!off) prefs.set('meta.share', true); resolve(!off); }
    });
  });
}
