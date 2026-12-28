/**
 * BrassLock: Vite config.
 *
 * DEPLOY_BASE sets the base path, such as /brasslock/ on GitHub Pages. The 3D model is imported
 * dynamically, so Three.js lands in its own chunk and loads after the first paint.
 */

import { defineConfig } from "vitest/config";

export default defineConfig({
  base: process.env.DEPLOY_BASE || "/",
  build: {
    target: "es2022",
    sourcemap: false,
    // Three.js makes the 3D chunk about 600 kB (150 kB gzipped). It loads lazily, after the safe's
    // controls work.
    chunkSizeWarningLimit: 700,
  },
  // Vitest reads this file too. Page tests opt into a simulated browser per file.
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    restoreMocks: true,
  },
});
