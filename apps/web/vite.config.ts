import { defineConfig, type Plugin } from "vite";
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
 * `.wav` and `.mp3` are in the glob on purpose. Workbox's defaults do not
 * include them, and the spoken counts are seventeen wav files fetched at runtime
 * from `/counts/`, the drum kit a hundred or so mp3 files from `/kit/`. Without
 * them an offline session would draw the chart and click the metronome while
 * the counting voice silently vanished and the kit fell back to the synth,
 * which is worse than being plainly offline because most things still work.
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
 *
 * The menu's Update row (update.ts) is the way round the wait: it tells the
 * waiting worker to take over and reloads, at a moment the drummer chose. The
 * row names the version it would move to, read from `version.json`, which
 * `versionFile` writes beside the bundle. `.json` is not in the precache glob
 * on purpose: the running page's fetch of it goes past the old worker to the
 * network, so the answer is the build that is deployed, which is the one
 * waiting.
 */

/** Writes `version.json` into the build so a running page can ask which build is deployed. */
function versionFile(): Plugin {
  return {
    name: "barline-version-file",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version: pkg.version }) });
    },
  };
}
export default defineConfig({
  // The release number from package.json, shown in the menu footer so a bug report can say which build a phone runs. CHANGELOG.md says how it moves.
  define: { __BARLINE_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    versionFile(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "script",
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,wav,mp3,webmanifest}"],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
        // One page behind a hash router, so every route is index.html.
        navigateFallback: "index.html",
      },
    }),
  ],
});
