import { initializeApp, getApps, type FirebaseApp } from "firebase/app";

/**
 * Firebase wiring for HOT OR NOT · RMKEC.
 *
 * Firebase Hosting serves only the static files here — the backend is
 * Supabase (lib/supabase.ts). Firebase's only runtime job is Analytics:
 * counting visits so the free-tier transfer budget can be watched.
 *
 * That is why ONLY firebase/app is imported at the top. Auth, Firestore,
 * and Storage are never imported, so tree-shaking keeps them out of the
 * shipped bundle entirely.
 *
 * All seven config values come from NEXT_PUBLIC_FIREBASE_* env vars, so the
 * project id / measurement id can change without touching code.
 */

function readConfig() {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
  };
}

/** True only when every Firebase env var is present (checked at call time). */
export function isFirebaseConfigured(): boolean {
  return Object.values(readConfig()).every((v) => typeof v === "string" && v.length > 0);
}

let app: FirebaseApp | null = null;

/** The shared Firebase app instance, created on first use. Safe during prerender. */
export function getFirebaseApp(): FirebaseApp | null {
  if (typeof window === "undefined") return null;
  if (!isFirebaseConfigured()) return null;
  if (!app) {
    app = getApps().length > 0 ? getApps()[0] : initializeApp(readConfig());
  }
  return app;
}

let analyticsStarted = false;

/**
 * Starts Google Analytics for Firebase. Fire-and-forget: call it from a
 * client component effect and never await it.
 *
 * Deliberately lazy:
 *  - `firebase/analytics` is dynamically imported, so it ships as a separate
 *    chunk AFTER the page is interactive instead of weighing down first paint.
 *  - `isSupported()` is checked because Analytics throws on browsers that
 *    block it (private mode, some ad-blockers) — the app must never crash
 *    over a page-view counter.
 *  - Every failure path resolves silently; analytics is observability, not load-bearing.
 */
export function getFirebaseAnalytics(): void {
  if (typeof window === "undefined" || analyticsStarted) return;
  analyticsStarted = true;
  if (!getFirebaseApp()) return;
  import("firebase/analytics")
    .then(async ({ getAnalytics, isSupported }) => {
      if (await isSupported()) {
        const instance = getFirebaseApp();
        if (instance) getAnalytics(instance);
      }
    })
    .catch(() => {
      // Analytics is best-effort. A blocked tracker must never break the app.
    });
}
