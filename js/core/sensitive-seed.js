/**
 * Linkivo — js/core/sensitive-seed.js  (v2.6.2, owner request)
 * Purpose: the built-in starter lists for "Blur sensitive content": website domains and words that point to adult or violent material. They work for everyone, offline, and also for guests.
 *          The same lists live in the Realtime Database (node `sensitiveLists`, public read, edited by the owner in the console) and EXTEND these without a new release.
 *          `node "@ Creator/tools/gen-sensitive.mjs"` writes the import file for the console from THIS file, so there is one source.
 * Format:  one entry per string, lower case. A leading `v:` means violence; no prefix means adult. A domain matches itself and all its sub-domains. A word matches only as a WHOLE word
 *          (or whole phrase), never inside another word, so "Sussex" and "cocktail" are safe.
 * Nothing is blocked by these lists: they only blur pictures and put a "See anyway" cover over the preview, and a person can mark a link "Not a sensitive URL".
 */
export const SEED_DOMAINS = [
  // adult video, image and cam sites
  'pornhub.com', 'xvideos.com', 'xnxx.com', 'xhamster.com', 'xhamster.desi', 'xhamsterlive.com', 'redtube.com', 'youporn.com', 'tube8.com', 'spankbang.com', 'eporner.com', 'beeg.com',
  'tnaflix.com', 'porn.com', 'pornone.com', 'porntrex.com', 'txxx.com', 'hclips.com', 'drtuber.com', 'sunporno.com', 'thumbzilla.com', 'motherless.com', 'xtube.com', '4tube.com',
  'fapello.com', 'fapality.com', 'hqporner.com', 'daftsex.com', 'nuvid.com', 'camwhores.tv', 'chaturbate.com', 'stripchat.com', 'bongacams.com', 'livejasmin.com', 'cam4.com',
  'myfreecams.com', 'onlyfans.com', 'fansly.com', 'manyvids.com', 'clips4sale.com', 'brazzers.com', 'bangbros.com', 'realitykings.com', 'naughtyamerica.com', 'mofos.com',
  'pornpics.com', 'sex.com', 'xxx.com', 'erome.com', 'javhd.com', 'missav.com', 'jable.tv', 'hotmovies.com', 'adultfriendfinder.com', 'ashleymadison.com', 'pornzog.com',
  'xnxx.tv', 'xvideos.es', 'xvideos2.com', 'pornhat.com', 'pornhd.com', 'fuq.com', 'vporn.com', 'yespornplease.com', 'sxyprn.com', 'noodlemagazine.com', 'rule34.xxx',
  'rule34.paheal.net', 'gelbooru.com', 'e621.net', 'hentaihaven.xyz', 'hanime.tv', 'nhentai.net', 'e-hentai.org', 'exhentai.org', 'hentai2read.com', 'literotica.com', 'iwara.tv',
  'justfor.fans', 'reddxxx.com', 'scrolller.com', 'thothub.to', 'coomer.su', 'kemono.su', 'simpcity.su', 'leakedmodels.com', 'fapopedia.net', 'sexstories.com', 'xossip.com',
  // violence and shock sites
  'v:liveleak.com', 'v:bestgore.com', 'v:kaotic.com', 'v:theync.com', 'v:goregrish.com', 'v:crazyshit.com', 'v:documentingreality.com', 'v:efukt.com', 'v:LiveGore.com'
].map((s) => s.toLowerCase());

export const SEED_WORDS = [
  // adult (English)
  'porn', 'porno', 'pornography', 'pornhub', 'xxx', 'nsfw', 'hentai', 'ecchi', 'nude', 'nudes', 'naked', 'nudity', 'nudist', 'sex video', 'sex videos', 'sex tape', 'sex chat',
  'sex story', 'sex stories', 'sex cam', 'sexcam', 'webcam sex', 'sexy video', 'sexy videos', 'erotic', 'erotica', 'call girl', 'call girls', 'camgirl', 'camgirls',
  'cam girl', 'cam girls', 'onlyfans leak', 'onlyfans leaks', 'leaked nudes', 'leaked video', 'milf', 'blowjob', 'handjob', 'anal sex', 'orgasm', 'masturbation', 'masturbate',
  'fetish', 'bdsm', 'hardcore sex', 'adult video', 'adult videos', 'adult content', 'adult movie', 'adult movies', 'adult site', '18+', '18 plus', 'adults only', 'xnxx', 'xvideos',
  'xhamster', 'boobs', 'pussy', 'dick pics', 'strip club', 'stripper', 'striptease', 'topless', 'rule34', 'rule 34', 'jav', 'gangbang', 'threesome', 'incest', 'sexting',
  'adult group', 'adult groups', '18+ group', '18+ groups', 'sex group', 'sex groups', 'girls number', 'girls numbers', 'hot girls', 'hot girl videos', 'nude pics', 'nude photos',
  // adult (Bangla, Hindi and Urdu in Latin letters, and in their own scripts)
  'bangla choti', 'choti golpo', 'chodachudi', 'desi sex', 'desi porn', 'desi xxx', 'bhabhi sex', 'indian sex', 'bangla sex', 'bengali sex', 'nongra', 'nonggra',
  'পর্ন', 'সেক্স', 'চটি', 'চটি গল্প', 'নগ্ন', 'ন্যুড', 'যৌন ভিডিও', 'पोर्न', 'सेक्स', 'नंगी', 'अश्लील', 'فحش', 'سیکس',
  // violence and shock
  'v:gore', 'v:gory', 'v:bestgore', 'v:snuff', 'v:beheading', 'v:beheaded', 'v:decapitation', 'v:decapitated', 'v:dismemberment', 'v:mutilation', 'v:mutilated', 'v:graphic violence',
  'v:death video', 'v:real death', 'v:murder video', 'v:execution video', 'v:brutal killing', 'v:torture video', 'v:live leak', 'v:shock video', 'v:accident gore', 'v:suicide video',
  'v:fatality video', 'v:lynching', 'v:খুনের ভিডিও', 'v:লাশ'
].map((s) => s.toLowerCase());
