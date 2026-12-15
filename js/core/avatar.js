/**
 * Linkivo — js/core/avatar.js  (v2.7.0)
 * Purpose: the profile photo in Supabase Storage (bucket "avatars"). ONE object per account (<uid>/photo), written over the old one, so only the newest picture is kept.
 *          The picture is made small first: 256 x 256 WebP (JPEG where the browser can not write WebP). The bucket is public to read; only the owner can write (row level security).
 * API: uploadAvatar(uid, jpegBase64, now?) -> public url   removeAvatar(uid)
 */
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { loadFirebase } from './firebase-loader.js';

const SIZE = 256;
const target = (uid) => `${SUPABASE_URL}/storage/v1/object/avatars/${encodeURIComponent(uid)}/photo`;

async function shrink(base64) {
  const src = await (await fetch(`data:image/jpeg;base64,${base64}`)).blob();
  try {
    const bmp = await createImageBitmap(src), canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE; canvas.getContext('2d').drawImage(bmp, 0, 0, SIZE, SIZE);
    const out = await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.78));
    return out || src;
  } catch { return src; }
}
async function headers() {
  const { auth } = await loadFirebase();
  if (!auth.currentUser) throw new Error('unauthorized');
  return { apikey: SUPABASE_KEY, Authorization: `Bearer ${await auth.currentUser.getIdToken()}` };
}
export async function uploadAvatar(uid, base64, now = Date.now()) {
  const body = await shrink(base64);
  const res = await fetch(target(uid), { method: 'POST', headers: { ...(await headers()), 'Content-Type': body.type || 'image/jpeg', 'x-upsert': 'true', 'cache-control': '31536000' }, body });
  if (!res.ok) throw new Error(res.status === 413 ? 'too_large' : res.status === 401 || res.status === 403 ? 'unauthorized' : 'upload_failed');
  return `${SUPABASE_URL}/storage/v1/object/public/avatars/${encodeURIComponent(uid)}/photo?v=${now}`;   // v= : the new picture is fetched at once
}
export async function removeAvatar(uid) { const res = await fetch(target(uid), { method: 'DELETE', headers: await headers() }); return res.ok; }
