/**
 * Linkivo — js/core/config.js  (introduced in v2.0.0)
 * Public client configuration. Everything here is PUBLIC by design:
 *  - The Firebase web config is not a secret; access is protected by Auth + Realtime Database rules.
 *  - Restrict the API key by HTTP referrer in Google Cloud Console (see @ Creator/docs/SETUP-GUIDE.md).
 * NEVER put private keys, service-account JSON, PIN pepper or any Worker secret in this repository.
 * Analytics is intentionally not configured (not needed, avoids extra load and tracking).
 */
export const FIREBASE_CONFIG = Object.freeze({
  apiKey: 'AIzaSyDWoYM48lMzyCB43jlLJN1CkRgsWkTdi8c',
  authDomain: 'linkivo.firebaseapp.com', // see SETUP-GUIDE.md: consider switching to the hosting domain for redirect sign-in
  projectId: 'linkivo',
  storageBucket: 'linkivo.firebasestorage.app',
  messagingSenderId: '830330759960',
  appId: '1:830330759960:web:5b2d88843a1e829883cc6d'
});

/** Cloudflare Worker (metadata, PIN/session, account lifecycle, cron). */
/** v2.7.0: the data lives in Supabase (sign-in stays on Firebase). The publishable key is public by design; row level security protects the data. */
export const SUPABASE_URL = 'https://zvwapnxorafcmjjbbfsd.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_8W9Cf-qCmi-UQT5_rJlrcA_viaKDW2S';
/** The name of the device cache of one account ("sb": a cache from the Firebase database days is never reused). */
export const CACHE_DB = (uid) => `linkivo-sb-${uid}`;
export const WORKER_URL = 'https://linkivo.programs-turzo.workers.dev';
