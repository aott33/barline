import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import pkg from "./package.json" with { type: "json" };

/**
 * The service worker exists so a drummer in a garage with no signal can open a
 * chart they have opened before. Everything else was already offline tolerant:
 * practice writes to localStorage, the outbox queues sync for later, and signed
 * out is the complete product. Loading the code at all was the only part that
 * needed the network.
 *
 * Five decisions, each of which was a way this could have shipped broken.
 *
 * `manifest: false` because `public/manifest.webmanifest` is written by hand and
 * already linked from index.html. Generating a second one would leave two
 * manifests disagreeing about the same app.
 *
 * `.wav` is in the glob on purpose. Workbox's defaults do not include it, and
 * the spoken counts are seventeen wav files fetched at runtime from `/counts/`.
 * Without them an offline session would draw the chart and click the metronome
 * while the counting voice silently vanished, which is worse than being plainly
 * offline because two of the three things still work.
 *
 * `injectRegister: "script"` writes a real file and links it. The CSP is
 * `script-src 'self'` with no `unsafe-inline`, so an inline registration snippet
 * would be blocked in production while working perfectly in local preview. The
 * CSP also needs `worker-src 'self'`; it said `'none'`, which blocks
 * registration outright, and that is changed in vercel.json alongside this.
 *
 * `skipWaiting` and `clientsClaim` are OFF, which is the important one. This app
 * imports the Supabase client lazily (`supabaseBackend.ts`), so a page can ask
 * for a chunk minutes after it loaded. A worker that claimed control mid-session
 * and cleaned up the previous precache would delete that chunk under a running
 * page, and the deploy that replaced it means the network has no copy either. So
 * a new worker installs and waits: the running page keeps the exact assets it
 * started with, and the update lands on the next full start of the app, which on
 * a phone is very soon. Slower to update, and it cannot strand anyone mid-session.
 *
 * `cleanupOutdatedCaches` is safe precisely because of that: it runs at
 * activation, which now only happens once no page is still using the old build.
 */
export default defineConfig({
  // The release number from package.json, shown in the menu footer so a bug report can say which build a phone runs. CHANGELOG.md says how it moves.
  define: { __BARLINE_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script",
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,wav,webmanifest}"],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
        // One page behind a hash router, so every route is index.html.
        navigateFallback: "index.html",
      },
    }),
  ],
});
