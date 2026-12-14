/**
 * Linkivo — js/ui/icons.js  (v2.1.0)
 * Purpose: the single inline-SVG icon set (outline, 1.75px stroke, 24px grid). Everything is bundled so icons work offline.
 * API: icon(name, {size=20, cls, label}) -> SVGElement     hasIcon(name)     ICON_NAMES     FOLDER_ICONS (category set, v2.2.0)
 *      googleMark(size) -> SVGElement  (the multicolor Google "G", used only on the login button)
 * Format of one icon: segments joined by "|"; a segment is a path "d" string, or
 *   "o:cx,cy,r" circle, "f:cx,cy,r" filled dot, "r:x,y,w,h,rx" rect, "l:x1,y1,x2,y2" line.
 */
import { h } from '../core/dom.js';

const I = {
  // navigation and actions
  library: 'r:4,4,4,16,1|r:10,4,4,16,1|M16.2 5.2l3.9 1-3.5 14-3.9-1z',
  random: 'M3 7h3.5c2.5 0 4 1.5 5.5 4s3 4 5.500 4H21|M3 17h3.500c1.400 0 2.500-.5 3.400-1.400|M14 8.600c.900-.900 2-1.600 3.500-1.600H21|M18 4l3 3-3 3|M18 14l3 3-3 3',
  plus: 'M12 5v14|M5 12h14',
  panel: 'r:3.500,4.500,17,15,3|M9.500 4.500v15',
  expand: 'M4 9V4h5|M20 9V4h-5|M4 15v5h5|M20 15v5h-5',   // v2.3.0 (Preview: fullscreen)
  shrink: 'M9 4v5H4|M15 4v5h5|M9 20v-5H4|M15 20v-5h5',
  import: 'M12 4v11|M7.500 10.500L12 15l4.500-4.500|M4.500 19.500h15',
  upload: 'M12 15V4|M7.500 8.500L12 4l4.500 4.500|M4.500 19.500h15',
  search: 'o:10.5,10.5,6.5|M15.500 15.500L20 20',
  menu: 'M4 7h16|M4 12h16|M4 17h16',
  rows: 'M4 6h16|M4 10h16|M4 14h16|M4 18h16',
  settings: 'M4 7h9|M17 7h3|o:15,7,2|M4 17h3|M11 17h9|o:9,17,2',
  sun: 'o:12,12,4|M12 3v2|M12 19v2|M3 12h2|M19 12h2|M5.600 5.600L7 7|M17 17l1.400 1.400|M5.600 18.400L7 17|M17 7l1.400-1.400',
  moon: 'M20 14.500A8 8 0 0 1 9.500 4a8 8 0 1 0 10.500 10.500z',
  monitor: 'r:3,4,18,12,2|M8 20h8|M12 16v4',
  more: 'f:12,5,1.400|f:12,12,1.400|f:12,19,1.400',
  'more-h': 'f:5,12,1.400|f:12,12,1.400|f:19,12,1.400',
  'chevron-left': 'M14.500 5.500L8 12l6.500 6.500',
  'chevron-right': 'M9.500 5.500L16 12l-6.500 6.500',
  'chevron-down': 'M5.500 9.500L12 16l6.500-6.500',
  'chevron-up': 'M5.500 14.500L12 8l6.500 6.500',
  'arrow-left': 'M19 12H5|M11 6l-6 6 6 6',
  close: 'M6 6l12 12|M18 6L6 18',
  check: 'M5 12.500l4.500 4.500L19 7.500',
  'check-circle': 'o:12,12,9|M8 12.500l2.800 2.800L16 9.500',
  'x-circle': 'o:12,12,9|M9 9l6 6|M15 9l-6 6',
  copy: 'r:8.500,8.500,11,11,2|M15.500 8.500V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2h2.500',
  trash: 'M4 7h16|M9.500 7V4.500h5V7|M6.500 7l.8 12a1.500 1.500 0 0 0 1.500 1.400h6.400a1.500 1.500 0 0 0 1.500-1.400l.8-12|M10 11v6|M14 11v6',
  edit: 'M4 20l1-4L16.500 4.500a2 2 0 0 1 2.800 0l.2.2a2 2 0 0 1 0 2.800L8 19z|M14.500 6.500l3 3',
  link: 'M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1|M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1',
  external: 'M13 4h7v7|M20 4l-9 9|M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4',
  popout: 'M8 4h11a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-1|M3 10a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z|M3 12h12',   // v2.6.13 (owner): two windows; the old drawing looked like the suggested-column button
  info: 'o:12,12,9|M12 11v5|f:12,7.800,1.100',
  alert: 'M12 4l9.500 16.500h-19z|M12 10v4.500|f:12,17.300,1.100',
  logout: 'M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3|M16 8l4 4-4 4|M20 12H9',
  login: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3|M11 8l4 4-4 4|M15 12H4',
  eye: 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z|o:12,12,3',
  github: 'M15 22v-4a4.800 4.800 0 0 0-1-3.500c3 0 6-2 6-5.500.080-1.250-.270-2.480-1-3.500.280-1.150.280-2.350 0-3.500 0 0-1 0-3 1.500-2.640-.500-5.360-.500-8 0C6 2 5 2 5 2c-.300 1.150-.300 2.350 0 3.500A5.400 5.400 0 0 0 4 9c0 3.500 3 5.500 6 5.500-.390.490-.680 1.050-.850 1.650-.170.600-.220 1.230-.150 1.850v4|M9 18c-4.510 2-5-2-7-2',   // v2.6.4: GitHub mark (outline)
  'check-all': 'M2 13l4 4L14 8|M10 16l1.500 1.500L21 8',   // v2.6.4: Select all (double tick)
  'eye-off': 'M4 4l16 16|M9.900 5.800A9 9 0 0 1 12 5.500c6 0 9.500 6.500 9.500 6.500a15 15 0 0 1-2.600 3.300|M6.300 7.800A15 15 0 0 0 2.500 12S6 18.500 12 18.500a9 9 0 0 0 3.600-.8|M10 10a3 3 0 0 0 4 4',
  refresh: 'M20 11a8 8 0 0 0-14.500-3.500L4 9|M4 4v5h5|M4 13a8 8 0 0 0 14.500 3.500L20 15|M20 20v-5h-5',
  'wifi-off': 'M3 3l18 18|M5 12.500a10 10 0 0 1 3.600-2.200|M19 12.500a10 10 0 0 0-8-3.300|M8.500 16a5 5 0 0 1 5-1.400|f:12,19.500,1.200',
  install: 'r:7,3,10,18,2.500|M12 8v6|M9.500 11.500L12 14l2.500-2.500|M10.500 18h3',
  filter: 'M4 5h16l-6 7.500V19l-4 1.500v-8z',
  sort: 'M7 4v16|M3.500 16.500L7 20l3.500-3.500|M17 20V4|M13.500 7.500L17 4l3.500 3.500',
  grid: 'r:4,4,7,7,1.500|r:13,4,7,7,1.500|r:4,13,7,7,1.500|r:13,13,7,7,1.500',
  list: 'M9 6h11|M9 12h11|M9 18h11|f:4.500,6,1|f:4.500,12,1|f:4.500,18,1',
  merge: 'M6 4v5a4 4 0 0 0 4 4h4a4 4 0 0 1 4 4v3|M18 4v5a4 4 0 0 1-4 4|M15 17l3 3 3-3',
  download: 'M12 4v11|M7.500 11l4.500 4.500L16.500 11|M5 19.500h14',
  // v2.6.10 (owner: two different actions must never share an icon): new icons for Fetch details, Duplicate folder, Find duplicate links, Show in folder, page orientation, Security
  'cloud-down': 'M7 18a4.500 4.500 0 0 1-.500-9A6 6 0 0 1 18 9.500a4.500 4.500 0 0 1-1 8.500|M12 11v8|M9 16.500l3 3 3-3',
  layers: 'M12 3.500l8.500 4.500-8.500 4.500L3.500 8z|M3.500 12.500L12 17l8.500-4.500|M3.500 16.500L12 21l8.500-4.500',
  // v2.6.11 (owner): Find duplicate links is a PAIR of equal cards (an "=" between them); Copy to folder is a folder with a copy square in front of it; Background jobs is a queue of two bars
  // (it shared the clock with Read later, and Copy to folder shared `copy` with Copy URL). ! old dup-find: 'r:3,3,10,10,2|M16 8.500h1a2 2 0 0 1 2 2V12|o:15.500,15.500,3.500|M18 18l3 3'
  'dup-find': 'r:3,5,7.500,14,2|r:13.500,5,7.500,14,2|M10.500 10.500h3|M10.500 13.500h3',
  'move-folder': 'M3 17.500V6a2 2 0 0 1 2-2h3l2 2h7a2 2 0 0 1 2 2v3|M11 16h10|M18 12.500l3.500 3.500-3.500 3.500',   // v2.6.12 (owner): Move to a folder has its own icon (a folder and an arrow), like Copy to a folder (a folder with a plus)
  'copy-folder': 'M3 17V6a2 2 0 0 1 2-2h3l2 2h4a2 2 0 0 1 2 2v1.500|r:9,10,12,10,2|M15 12.500v5|M12.500 15h5',
  jobs: 'r:3,4,18,6,2|r:3,14,18,6,2|f:7,7,1|M11 7h6|f:7,17,1|M11 17h4',
  'folder-open': 'M4 20h13a2 2 0 0 0 1.900-1.400L21 10H8L5.500 18.300|M4 20V6a2 2 0 0 1 2-2h3.500l2 2H17a2 2 0 0 1 2 2v2',
  'page-portrait': 'r:6,3,12,18,2',
  'page-landscape': 'r:3,6,18,12,2',
  key: 'o:8,15,4.500|M11.500 11.500L20 3|M16 7l3 3|M18 5l2 2',
  block: 'o:12,12,8.500|M6 6l12 12',
  'thumb-up': 'M8 11v8.500H5.500a1 1 0 0 1-1-1v-6.500a1 1 0 0 1 1-1H8z|M8 11l3.500-6.500a2 2 0 0 1 2 2.500L13 10h5a2 2 0 0 1 2 2.300l-1.200 5.500a2 2 0 0 1-2 1.700H8',
  'thumb-down': 'M8 13V4.500H5.500a1 1 0 0 0-1 1V12a1 1 0 0 0 1 1H8z|M8 13l3.500 6.500a2 2 0 0 0 2-2.500L13 14h5a2 2 0 0 0 2-2.300l-1.200-5.500a2 2 0 0 0-2-1.700H8',
  minus: 'M5 12h14',
  'check-square': 'r:4,4,16,16,3|M8.500 12.500l2.500 2.500 4.500-5',
  'select-off': 'r:4,4,16,16,3|M9.500 9.500l5 5|M14.500 9.500l-5 5',   // v2.6.5: Close selection (a square with a cross)
  archive: 'r:3.500,4,17,5,1|M5 9v9.500a1.500 1.500 0 0 0 1.500 1.500h11a1.500 1.500 0 0 0 1.500-1.500V9|M10 13h4',
  restore: 'M4 12a8 8 0 1 0 2.600-5.900|M4 4v4.500h4.500',
  pin: 'M9 4h6l-.8 5.500 2.800 2.500V13.500H7V12l2.800-2.500z|M12 14v6',
  'eye-off': 'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12z|o:12,12,3|M4 4l16 16',   // v2.6.4: hide (the account id on the Profile page)
  'pin-off': 'M9 4h6l-.8 5.500 2.800 2.500V13.500H7V12l2.800-2.500z|M12 14v6|M4 4l16 16',   // v2.6.3: Unpin
  'clock-off': 'o:12,12,9|M12 7v5l3.500 2|M5 5l14 14',   // v2.6.3: Remove from read later
  'clock-x': 'M12 3.500A8.500 8.500 0 1 0 20.500 12|M12 7.500v4.500l3 2|M16.500 3.500l4 4|M20.500 3.500l-4 4',   // v2.6.8: Remove from read later (a clock with a cross in its gap; clock-off looked like a plain "off" icon)
  'heart-off': 'M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0 1 12 7.200 4.300 4.300 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z|M4 4l16 16',   // v2.6.8: Remove from favourites
  unblock: 'o:12,12,8.500|M8.500 12.500l2.500 2.500 4.500-5',   // v2.6.3: Unblock from Random
  history: 'M4 12a8 8 0 1 0 2.600-5.900L4 8.500|M4 4v4.500h4.500|M12 8v4.500l3 2',
  undo: 'M9 14L4 9l5-5|M4 9h10a6 6 0 0 1 0 12h-3',
  play: 'M8 5.500v13l11-6.500z',
  pause: 'M8 5v14|M16 5v14',
  stop: 'r:6,6,12,12,2',
  tag: 'M3.500 12.200V4.500a1 1 0 0 1 1-1h7.700l8.300 8.300a1.500 1.500 0 0 1 0 2.100l-6.100 6.100a1.500 1.500 0 0 1-2.100 0z|f:8,8,1.300',
  share: 'o:6,12,2.500|o:18,6,2.500|o:18,18,2.500|M8.200 10.800l7.600-3.600|M8.200 13.200l7.600 3.600',
  database: 'M4 6c0-1.700 3.600-3 8-3s8 1.300 8 3-3.600 3-8 3-8-1.300-8-3z|M4 6v6c0 1.700 3.600 3 8 3s8-1.300 8-3V6|M4 12v6c0 1.700 3.600 3 8 3s8-1.300 8-3v-6',
  bug: 'r:8,8,8,11,4|M12 8v11|M8 12H4|M16 12h4|M9 5l1.500 2|M15 5l-1.500 2|M8 16.500l-3 1.500|M16 16.500l3 1.500',
  type: 'M4 19L9.500 5h1L16 19|M6.200 14h8.600|M17 12h4|M19 12v7',
  zap: 'M13 3L5 13.500h6L10 21l8-10.500h-6z',
  points: 'M12 3.500l7.500 8.500-7.500 8.500L4.500 12z|M12 8.500v7|M9 12h6',   // v2.3.1: a small diamond with a plus, the "points" mark in toasts
  rings: 'o:8.500,14,5.500|o:15.500,14,5.500|M8.500 8.500V6a3.500 3.500 0 0 1 7 0v2.500',
  // category icons (folder icon picker, v2.2.0)
  // v2.5.4 (owner): a folder with a small plus in its top-right corner, the icon button for "New folder" on phones
  'folder-plus': 'M3 9.500a2 2 0 0 1 2-2h3l2 2h7a2 2 0 0 1 2 2v6.500a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z|M18.500 2.500v5|M16 5h5',
  folder: 'M3.500 7a2 2 0 0 1 2-2h4l2 2.500h7a2 2 0 0 1 2 2V17.500a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z',
  star: 'M12 3.800l2.500 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8z',
  heart: 'M12 20s-7.500-4.600-7.500-10A4.300 4.300 0 0 1 12 7.200 4.300 4.300 0 0 1 19.500 10c0 5.400-7.500 10-7.500 10z',
  bookmark: 'M6.500 4h11v16.500L12 16.500l-5.500 4z',
  // v2.2.1: export format icons
  printer: 'M7 9V4h10v5|r:4,9,16,8,2|r:7,14,10,6,1|M16.500 12h.010',
  table: 'r:3.500,5,17,14,2|M3.500 10h17|M3.500 14.500h17|M9.500 10v9',
  file: 'M7 3.500h6.500L18 8v12.500H7z|M13.500 3.500V8H18|M9.500 13h6|M9.500 16.500h6',
  cards: 'r:4,4,7,7,1.500|r:13,4,7,7,1.500|r:4,13,7,7,1.500|r:13,13,7,7,1.500',
  book: 'M5 4.500h10.500A2.500 2.500 0 0 1 18 7v13H7.500A2.500 2.500 0 0 1 5 17.500z|M5 17.500A2.500 2.500 0 0 1 7.500 15H18',
  graduation: 'M2.500 9.500L12 5l9.500 4.500L12 14z|M6.500 11.500V16c0 1.200 2.500 2.500 5.500 2.500s5.500-1.300 5.500-2.500v-4.500|M21.500 9.500v5',
  briefcase: 'r:3.500,7.500,17,12,2|M9 7.500V5.500A1.500 1.500 0 0 1 10.500 4h3A1.500 1.500 0 0 1 15 5.500v2|M3.500 13h17',
  code: 'M8.500 7.500L3.500 12l5 4.500|M15.500 7.500l5 4.500-5 4.500|M13.500 5l-3 14',
  terminal: 'r:3,4.500,18,15,2|M7 10l3 2.500L7 15|M12.500 15H17',
  palette: 'M12 3.500a8.500 8.500 0 1 0 0 17c1.400 0 2-.9 2-1.800 0-.8-.5-1.200-.5-2 0-1 .8-1.700 1.800-1.700H17A3.500 3.500 0 0 0 20.500 12 8.500 8.500 0 0 0 12 3.500z|f:7.500,11,1.200|f:10,7.500,1.200|f:14.500,7.500,1.200',
  image: 'r:3.500,4.500,17,15,2|o:9,10,1.700|M4 17.500l5-4.500 4 3.500 3-2.500 4.500 4',
  video: 'r:3,6,13.500,12,2.500|M16.500 10.500L21 8v8l-4.500-2.500',
  music: 'M9 17.500v-12l10-2v12|o:6.500,17.500,2.500|o:16.500,15.500,2.500',
  volume: 'M4 9.500h3L12 5.500v13L7 14.500H4z|M15.500 9a4 4 0 0 1 0 6|M18 6.500a8 8 0 0 1 0 11',   // v2.6.12: the video player
  'volume-off': 'M4 9.500h3L12 5.500v13L7 14.500H4z|M16 9.500l5 5|M21 9.500l-5 5',
  game: 'r:3,8,18,10,4|M8 11v4|M6 13h4|f:15.500,12,1|f:17.800,14.200,1',
  news: 'r:4,4.500,16,15,2|M8 9h8|M8 12.500h8|M8 16h5',
  shopping: 'M4 5h2l2 11h9.500l2-8H7|o:9.500,19.500,1.300|o:17,19.500,1.300',
  finance: 'o:12,12,9|M14.500 9.200c-.4-.8-1.300-1.200-2.500-1.200-1.500 0-2.500.8-2.500 1.900 0 2.500 5 1.200 5 3.700 0 1.100-1 1.900-2.500 1.900-1.300 0-2.200-.5-2.600-1.400|M12 6v2|M12 16v2',
  health: 'r:9.500,3.500,5,17,1.500|r:3.500,9.500,17,5,1.500',
  food: 'M7 3.500v7a2 2 0 0 0 2 2v8.500|M5 3.500V9|M9 3.500V9|M17 20.500v-17c-2 1.500-3 4-3 7h3',
  travel: 'M21 4L3 11l6.500 2.500L12 20z|M9.500 13.500L21 4',
  map: 'M9 4.500L3.500 6.500v13L9 17.500l6 2 5.500-2v-13L15 6.500z|M9 4.500v13|M15 6.500v13',
  home: 'M4 11l8-6.500 8 6.500|M6 9.500V20h12V9.500|M10 20v-5h4v5',
  tool: 'M14.500 6.500a4 4 0 0 0-5 5L4 17a2 2 0 0 0 3 3l5.500-5.500a4 4 0 0 0 5-5l-2.500 2.500-2.500-.5-.5-2.500z',
  flask: 'M9.500 3.500h5|M10 3.500v6L4.500 18.500a1.500 1.500 0 0 0 1.300 2h12.400a1.500 1.500 0 0 0 1.300-2L14 9.500v-6|M7.500 14.500h9',
  cpu: 'r:6,6,12,12,2|r:9.500,9.500,5,5,.5|M9 3v3|M15 3v3|M9 18v3|M15 18v3|M3 9h3|M3 15h3|M18 9h3|M18 15h3',
  cloud: 'M7 18.500a4.500 4.500 0 0 1-.5-9A6 6 0 0 1 18 9.500a4.500 4.500 0 0 1-.5 9z',
  shield: 'M12 3.500l7.500 3V12c0 4.500-3 7.800-7.500 9-4.500-1.200-7.500-4.500-7.500-9V6.500z',
  lock: 'r:5,11,14,9.500,2|M8 11V8a4 4 0 0 1 8 0v3|f:12,15.700,1.200',
  unlock: 'r:5,11,14,9.500,2|M8 11V8a4 4 0 0 1 7.500-2|f:12,15.700,1.200',   // v2.5.2
  globe: 'o:12,12,9|M3 12h18|M12 3c2.600 2.600 4 5.600 4 9s-1.400 6.400-4 9c-2.600-2.600-4-5.600-4-9s1.400-6.400 4-9z',
  chat: 'M4 5.500h16v11H11l-4.500 3.500v-3.500H4z',
  mail: 'r:3.500,5.500,17,13,2|M4 7.500l8 6 8-6',
  calendar: 'r:3.500,5,17,15.500,2|M3.500 10h17|M8 3v4|M16 3v4',
  clock: 'o:12,12,9|M12 7v5l3.500 2',
  flag: 'M5 21V4|M5 4.500h11l-2 4 2 4H5',
  fire: 'M12 3c.5 3.500 4.500 5 4.500 9.500a4.500 4.500 0 0 1-9 0c0-2 1-3 2-4 .2 1.400.8 2 1.500 2.200C11 9 10.500 6 12 3z',
  bulb: 'M9 18h6|M10 21h4|M12 3a6 6 0 0 0-3.500 10.900c.6.500 1 1.200 1 2.100h5c0-.9.4-1.600 1-2.100A6 6 0 0 0 12 3z',
  gift: 'r:3.500,9,17,4,1|M5 13v7h14v-7|M12 9v11|M12 9c-1-3-4.500-4-4.500-1.500S10 9 12 9z|M12 9c1-3 4.500-4 4.500-1.500S14 9 12 9z',
  user: 'o:12,8.500,3.500|M5 20c.6-3.600 3.400-5.500 7-5.500s6.400 1.900 7 5.500',
  'map-pin': 'M12 21s-6.500-5.800-6.500-11a6.500 6.500 0 0 1 13 0c0 5.200-6.500 11-6.500 11z|o:12,10,2.300',   // v2.4.4
  gift: 'r:4,10.500,16,9.500,1.500|r:3,7,18,3.500,1|M12 7v13.500|M12 7c-2.500 0-4-1-4-2.500S10 2.500 12 7|M12 7c2.500 0 4-1 4-2.500S14 2.500 12 7',   // v2.4.4
  languages: 'M4 5h9|M8.500 3v2|M6 5c.5 4 3 7 6.500 9|M12 5c-.7 4-3.500 7.500-8 9.500|M13 20l4-9 4 9|M14.500 17h5',   // v2.4.4
  users: 'o:9,8.500,3|M3.500 19.500c.5-3 2.800-4.500 5.500-4.500s5 1.500 5.500 4.500|o:17,9.500,2.400|M16 15.200c2.500-.2 4.500 1 5 4'  ,
  mosque: 'M6 20v-6.500C6 10 8.700 7.500 12 7.500S18 10 18 13.500V20|M12 3.500v4|M10.700 5h2.600|M3.500 20h17|M10 20v-3.500a2 2 0 0 1 4 0V20'
};

export const ICON_NAMES = Object.keys(I);
export const FOLDER_ICONS = ['folder', 'star', 'heart', 'bookmark', 'book', 'graduation', 'briefcase', 'code', 'terminal', 'palette', 'image', 'video', 'music', 'game', 'news', 'shopping', 'finance', 'health', 'food', 'travel', 'map', 'home', 'tool', 'flask', 'cpu', 'cloud', 'shield', 'lock', 'globe', 'chat', 'mail', 'calendar', 'clock', 'flag', 'fire', 'bulb', 'gift', 'user', 'users', 'mosque'];
export const hasIcon = (name) => name in I;

/** v2.5.4: the same icon as a plain SVG string (no DOM), for the static public pages made by gen-seo.mjs. Same shapes, same stroke. */
export function iconSvg(name, size = 20, cls = '') {
  const def = I[name] || I.info, num = (t) => t.split(',').map(Number);
  const seg = (sg) => {
    if (sg.startsWith('o:')) { const [cx, cy, r] = num(sg.slice(2)); return `<circle cx="${cx}" cy="${cy}" r="${r}"/>`; }
    if (sg.startsWith('f:')) { const [cx, cy, r] = num(sg.slice(2)); return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" stroke="none"/>`; }
    if (sg.startsWith('r:')) { const [x, y, w, hh, rx] = num(sg.slice(2)); return `<rect x="${x}" y="${y}" width="${w}" height="${hh}" rx="${rx}"/>`; }
    if (sg.startsWith('l:')) { const [x1, y1, x2, y2] = num(sg.slice(2)); return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`; }
    return `<path d="${sg}"/>`;
  };
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" class="ic${cls ? ' ' + cls : ''}" focusable="false" aria-hidden="true">${def.split('|').map(seg).join('')}</svg>`;
}

function segment(seg) {
  const n = (s) => s.split(',').map(Number);
  if (seg.startsWith('o:')) { const [cx, cy, r] = n(seg.slice(2)); return h('circle', { cx, cy, r }); }
  if (seg.startsWith('f:')) { const [cx, cy, r] = n(seg.slice(2)); return h('circle', { cx, cy, r, fill: 'currentColor', stroke: 'none' }); }
  if (seg.startsWith('r:')) { const [x, y, w, hh, rx] = n(seg.slice(2)); return h('rect', { x, y, width: w, height: hh, rx }); }
  if (seg.startsWith('l:')) { const [x1, y1, x2, y2] = n(seg.slice(2)); return h('line', { x1, y1, x2, y2 }); }
  return h('path', { d: seg });
}

export function icon(name, { size = 20, cls = '', label = '' } = {}) {
  const def = I[name] || I.info;
  const el = h('svg', {
    viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.75',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: ['ic', cls], focusable: 'false'
  }, def.split('|').map(segment));
  if (label) { el.setAttribute('role', 'img'); el.setAttribute('aria-label', label); } else el.setAttribute('aria-hidden', 'true');
  return el;
}

/** The Google "G" keeps its four brand colors; it is the only multicolor icon in the app. */
export function googleMark(size = 18) {
  const p = (d, fill) => h('path', { d, fill });
  return h('svg', { viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', focusable: 'false' },
    p('M21.6 12.230c0-.710-.060-1.230-.190-1.770H12v3.340h5.500c-.110.830-.710 2.080-2.040 2.920l-.020.110 2.960 2.290.210.020c1.880-1.740 2.970-4.300 2.970-6.910z', '#4285F4'),
    p('M12 22c2.700 0 4.970-.890 6.630-2.420l-3.160-2.450c-.850.590-1.980 1-3.470 1-2.640 0-4.880-1.740-5.680-4.150l-.110.010-3.080 2.390-.040.100C4.740 19.780 8.100 22 12 22z', '#34A853'),
    p('M6.320 14.020A6.040 6.040 0 0 1 5.990 12c0-.700.120-1.380.320-2.020l-.010-.140-3.120-2.430-.100.050A9.980 9.980 0 0 0 2 12c0 1.610.390 3.140 1.070 4.500l3.250-2.480z', '#FBBC05'),
    p('M12 5.840c1.870 0 3.130.810 3.850 1.480l2.810-2.740C16.960 3.010 14.700 2 12 2 8.100 2 4.740 4.220 3.070 7.500l3.240 2.510C7.120 7.600 9.360 5.840 12 5.840z', '#EA4335'));
}
