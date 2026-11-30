import { defineConfig } from "vitest/config";
import pkg from "./package.json" with { type: "json" };
// The same build-time version vite.config.ts puts in, so the menu footer renders under test too.
export default defineConfig({ define: { __BARLINE_VERSION__: JSON.stringify(pkg.version) }, test: { globals: true, include: ["src/**/*.test.{ts,tsx}"] } });
