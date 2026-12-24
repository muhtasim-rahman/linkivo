/**
 * Linkivo — js/features/legal/legal-page.js  (v2.5.2)
 * Purpose: /terms and /privacy, simple and honest. Public pages (indexable): one h1, short sections. The text describes what the app really does (guest mode stays on the device,
 *          accounts use Firebase, the Worker fetches page data and checks PINs, nothing is sold, no ads, no tracking scripts).
 * Page module: mount(container, ctx)
 * UNUSED since v2.5.4 (owner): Documentation, Privacy and Terms are separate static pages now (js/features/public/public-render.js, written by gen-seo.mjs). The router no longer renders this page: a link to it opens the static page in a new tab. Kept, not deleted, so the older tests and the history stay readable; safe to remove in a later cleanup.
 */
import { h } from '../../core/dom.js';
import { loadCss } from '../../core/css-loader.js';

const TERMS = [
  ['Using Linkivo', 'Linkivo is a free tool for saving, sorting and rediscovering web links. You can use it as a guest or with an account. You are responsible for the links you save and for keeping your sign-in and PIN safe.'],
  ['Your content', 'Your folders and links belong to you. Linkivo only stores them to show them back to you. Do not use the app to store or share anything illegal or harmful. Links open third-party websites that Linkivo does not control.'],
  ['Availability', 'The app runs on free services and is provided as it is, without a promise that it is always available or error free. Keep a backup: Settings > Import, export and backup lets you export everything.'],
  ['Deleted data', 'Deleted folders and links stay in the Recycle Bin for 15 days. A deleted account can be recovered for 15 days; after that it is removed for good.'],
  ['Changes', 'These terms may change as the app grows. The date of the last change is shown below. Questions: mdturzo.dev@gmail.com.']
];
const PRIVACY = [
  ['What is stored', 'Guest mode: your links stay on this device only. Account mode: your folders, links, history, settings and basic profile are stored in your account in a Supabase database, readable only by you (row level security enforces this). Sign-in is handled by Google Firebase.'],
  ['PIN and locked folders', 'A PIN or locked-folder code is never stored in the clear and never leaves your device except over HTTPS to Linkivo\'s own server function, which stores only a salted, peppered hash. Locked folders are kept on the server behind the code and exist in your browser only while they are open.'],
  ['Page details', 'To show a title, picture or preview, Linkivo\'s server function fetches the public page of a link, and may ask services such as Microlink or thum.io when the page itself cannot be read. Only the link address is sent, never your account details.'],
  ['Shared page details', 'To load links faster for everyone, the page details Linkivo finds (title, description, tags, pictures, a mark if a page says it is adult or violent) are kept once in a shared list, anonymously. A record holds no account, no folder, no device and not even the link address: it is found by a one-way code made from the address, so only a person who already has that link can look it up. Links with a password, token or key in the address, and private document sites, are never shared. This includes links in locked folders unless you turn that off in Settings, Privacy & Security; you can also turn sharing off completely there. Turning it off stops sharing from then on. Details that were already shared can not be taken back, because they are not linked to you.'],
  ['Visit statistics', 'When switched on by the owner, Linkivo counts page visits with Cloudflare Web Analytics and Google Analytics, both without cookies. They receive the kind of page opened (for example Library or a folder page), never your links, folder names, search words or email, and no advertising features are used. Like any web request, it reaches them with your IP address and browser type. You can switch this off in Settings, Privacy & Security; browsers that ask not to be tracked are not counted. For accounts, Linkivo also records on which days the account was used, kept for 120 days, to count active accounts.'],
  ['What is not done', 'No ads, no selling of data, no advertising trackers, no profile picture upload. Your email is shown masked inside the app.'],
  ['Your control', 'You can export all your data, delete folders and links, and delete your account in Settings or Profile. Deleting an account removes its data after the 15-day recovery period.'],
  ['Contact', 'mdturzo.dev@gmail.com. Last updated: 23 December 2026.']
];

export async function mount(container, ctx) {
  await loadCss('/css/pages/pages.css');
  const isTerms = ctx.router.current().route.id === 'terms', data = isTerms ? TERMS : PRIVACY;
  container.appendChild(h('article', { class: 'page page-enter legal' },
    h('header', { class: 'page-head' }, h('h1', { class: 'page-title', text: isTerms ? 'Terms of use' : 'Privacy' })),
    ...data.map(([t, p]) => h('section', { class: 'legal-sec' }, h('h2', { class: 'legal-h', text: t }), h('p', { class: 'legal-p', text: p })))));
}
