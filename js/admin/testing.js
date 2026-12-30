/**
 * Linkivo — js/admin/testing.js  (v2.7.3)
 * Purpose: the Testing group of the panel. It is the WHOLE former Settings > Testing section, reused as it was (owner: "do not build a new tester, move the one that exists"):
 *            tester   = js/features/settings/metadata-tester.js (with tester-core.js and tester-samples.js)
 *            services = js/features/settings/worker-status.js   (Metadata service: version check and the setup check)
 *            log      = js/features/settings/debug-log.js       (the Debug log)
 *          v2.7.7 (owner): the Points tab ("Show points on links") is gone.
 *          Only what the panel needed was adjusted: the Worker client gets the admin's token (admin.js: setTokenProvider), css/admin/testing.css holds the moved styles, admin.html has the toast host.
 * API: tester() services() log() -> Element
 */
import { h } from '../core/dom.js';
import { renderTester } from '../features/settings/metadata-tester.js';
import { renderWorkerCheck } from '../features/settings/worker-status.js';
import { renderDebugLog } from '../features/settings/debug-log.js';

export const tester = () => h('div', { class: 'adm-tool' }, renderTester());
export const services = () => h('div', { class: 'adm-tool' }, renderWorkerCheck({ auto: true }));
export const log = () => h('div', { class: 'adm-tool' }, renderDebugLog());
