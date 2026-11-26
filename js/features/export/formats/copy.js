/**
 * Linkivo — js/features/export/formats/copy.js  (v2.6.1, owner request)
 * Purpose: the "Copy" card of the export popup. It builds exactly the same text as the Text format (same line template, numbering, group headings,
 *          line endings and filters) but the popup puts it on the clipboard instead of downloading a file. By default it is just the links, one per line.
 * API: default export = a format object like the others, with `copy: true`. export-sheet.js reads `copy` to change the button ("Copy 120 links") and
 *      to skip the file name and the download.
 * Why a separate file: the defaults differ from Text (URLs only ON, group headings OFF); the options and the builder are reused, not copied.
 */
import txt from './txt.js';

const DEFAULTS = { urlsOnly: true, headings: false };

export default {
  ...txt,
  id: 'copy', label: 'Copy', icon: 'copy', copy: true,
  desc: 'Copy the links to the clipboard instead of downloading a file. One link per line by default.',
  // every Text option stays; only its starting value changes (a remembered choice of the person still wins, see defaultOptions)
  options: txt.options.map((o) => (o.id in DEFAULTS ? { ...o, default: DEFAULTS[o.id] } : o))
};
