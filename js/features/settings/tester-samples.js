/**
 * Linkivo — js/features/settings/tester-samples.js  (v2.6.1)
 * Purpose: the built-in address lists of the Metadata tester. VARIETY_50 is a clean, varied set (video, social, news, shops, developer sites, Bangladeshi sites, pages that
 *          block robots, a redirect, a dead page, a dead domain, two addresses the Worker must refuse). WHATSAPP_EXTRA has made-up invite codes: the real invite page answers with
 *          the same placeholder title and picture for every code, which is exactly what the placeholder rule has to recognise.
 *          Nothing adult is in this repository (it is public). To test those sites, paste your own list or use "Load from file": the tester has no address limit.
 * API: VARIETY_50, WHATSAPP_EXTRA, SAMPLE_URLS (= the old 25, kept for older callers)
 */
export const VARIETY_50 = [
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://youtu.be/jNQXAC9IVRw', 'https://vimeo.com/76979871', 'https://www.dailymotion.com/video/x8k7x2o',
  'https://x.com/NASA', 'https://www.reddit.com/r/programming/', 'https://www.instagram.com/instagram/', 'https://www.tiktok.com/@tiktok', 'https://www.facebook.com/facebook',
  'https://www.linkedin.com/company/linkedin/', 'https://www.pinterest.com/pinterest/', 'https://www.twitch.tv/twitch',
  'https://open.spotify.com/artist/0OdUWJ0sBjDrqHygGUXeCF', 'https://soundcloud.com/soundcloud',
  'https://github.com/cloudflare/workers-sdk', 'https://github.com/this-user-does-not-exist-linkivo/missing-repo', 'https://www.npmjs.com/package/express', 'https://stackoverflow.com/questions/11227809',
  'https://developer.mozilla.org/en-US/docs/Web/HTML', 'https://www.w3schools.com/js/', 'https://www.freecodecamp.org/', 'https://firebase.google.com/docs/database',
  'https://codepen.io/', 'https://dribbble.com/', 'https://www.behance.net/', 'https://unsplash.com/', 'https://www.canva.com/', 'https://www.producthunt.com/', 'https://medium.com/',
  'https://en.wikipedia.org/wiki/Hyperlink', 'https://www.britannica.com/technology/Internet', 'https://archive.org/', 'https://www.khanacademy.org/',
  'https://www.bbc.com/news', 'https://www.nytimes.com/', 'https://www.theguardian.com/international', 'https://news.ycombinator.com/', 'https://arstechnica.com/', 'https://www.imdb.com/title/tt0111161/',
  'https://www.amazon.com/', 'https://www.cloudflare.com/', 'https://www.prothomalo.com/', 'https://www.bdnews24.com/', 'https://10minuteschool.com/', 'https://www.buet.ac.bd/',
  'https://example.com/', 'http://httpbin.org/redirect/2', 'https://this-domain-does-not-exist-linkivo.invalid/', 'http://localhost:8080/admin', 'http://169.254.169.254/latest/meta-data/'
];
export const WHATSAPP_EXTRA = [
  'https://chat.whatsapp.com/LinkivoTestInvite0001', 'https://chat.whatsapp.com/LinkivoTestInvite0002', 'https://chat.whatsapp.com/LinkivoTestInvite0003',
  'https://chat.whatsapp.com/LinkivoTestInvite0004', 'https://chat.whatsapp.com/LinkivoTestInvite0005', 'https://wa.me/message/LINKIVOTEST'
];
export const SAMPLE_URLS = VARIETY_50.slice(0, 25);
