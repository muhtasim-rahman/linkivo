/**
 * Linkivo — js/admin/testing.js  (v2.7.3)
 * Purpose: the Testing group of the panel. It is the WHOLE former Settings > Testing section, reused as it was (owner: "do not build a new tester, move the one that exists"):
 *            tester   = js/features/settings/metadata-tester.js (with tester-core.js and tester-samples.js)
 *            services = js/features/settings/worker-status.js   (Metadata service: version check and the setup check)
 *            log      = js/features/settings/debug-log.js       (the Debug log)
 *            points   = the "Show points on links" switch (lib.showPoints), which used to sit in Settings > Library for the same testing purpose
 *          Only what the panel needed was adjusted: the Worker client gets the admin's token (admin.js: setTokenProvider), css/admin/testing.css holds the moved styles, admin.html has the toast host.
 * API: tester() services() log() points() -> Element
 */
import { h } from '../core/dom.js';
import { prefs } from '../core/local-prefs.js';
import { renderTester } from '../features/settings/metadata-tester.js';
import { renderWorkerCheck } from '../features/settings/worker-status.js';
import { renderDebugLog } from '../features/settings/debug-log.js';
import { switchEl } from './kit.js';
import { ic } from './icons.js';

export const tester = () => h('div', { class: 'adm-tool' }, renderTester());
export const services = () => h('div', { class: 'adm-tool' }, renderWorkerCheck({ auto: true }));
export const log = () => h('div', { class: 'adm-tool' }, renderDebugLog());
export function points() {
  const sw = switchEl(prefs.get('lib.showPoints', false) === true, 'Show points on links');
  sw.input.addEventListener('change', () => prefs.set('lib.showPoints', sw.input.checked));
  return h('div', { class: 'adm-tool' }, h('section', { class: 'adm-card' }, h('h3', { class: 'adm-h' }, ic('gem', 16), 'Points', h('span', { class: 'adm-sp' }), sw.el),
    h('p', { class: 'adm-fine', text: 'Shows the weight Random Discover uses on every link in the app, on this device. Useful while you tune it.' })));
}
