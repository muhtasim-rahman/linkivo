/**
 * Linkivo — js/features/vault/share-notice.js  (v2.6.1, owner request)
 * Purpose: right after the folder-lock code is set, one small, calm notice: page details (title, picture) of links are shared ANONYMOUSLY to make loading faster, locked links
 *          included, and never the folder, its name or the person. It confirms "Folder lock is on" too. Closing it any way (OK, Back, outside tap) keeps the default; only the
 *          button changes the setting. Shown once per turn-on, and not at all when the person already switched sharing off.
 * API: showShareNotice() -> Promise<boolean>   (false = nothing was shown, because sharing is already off; the caller then shows its usual short message)
 */
import { h } from '../../core/dom.js';
import { prefs } from '../../core/local-prefs.js';
import { openSheet } from '../../ui/sheet.js';

export function showShareNotice() {
  // v2.6.2 (owner): asked ONCE. Turning folder lock off and on again must not show it again (the choice lives in Settings, Security).
  if (prefs.get('meta.shareVaultAsked', false) === true) return Promise.resolve(false);
  if (prefs.get('meta.share', true) === false || prefs.get('meta.shareVault', true) === false) return Promise.resolve(false);
  prefs.set('meta.shareVaultAsked', true);
  return new Promise((resolve) => {
    openSheet({
      title: 'Folder lock is on',
      body: h('div', { class: 'share-notice' },
        h('p', { text: 'To load links faster, Linkivo shares page titles and pictures anonymously, locked links too. Never the folder, its name or you.' }),
        h('p', { class: 'help', text: 'You can change this in Settings, Security.' })),
      actions: [
        { label: 'Turn off for locked links', onClick: () => { prefs.set('meta.shareVault', false); } },
        { label: 'OK', variant: 'primary' }
      ],
      onClose: () => resolve(true)
    });
  });
}
