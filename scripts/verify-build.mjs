/**
 * BrassLock: build check.
 *
 * Runs after "vite build" (npm run build) and fails the build if dist/ is missing the page's shell,
 * brand assets, icons, posters, the Tinkercad picture, fonts, manifest, or sitemap, if the firmware
 * module is not there, or if Three.js ended up in the entry script instead of its own, later chunk.
 */

import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";

/** @typedef {{ purpose?: string }} ManifestIcon */

// --- Static files ---
const required = [
  "index.html",
  "manifest.webmanifest",
  "favicon.svg",
  "favicon.ico",
  "apple-touch-icon.png",
  "web-app-manifest-192x192.png",
  "web-app-manifest-512x512.png",
  "web-app-manifest-maskable-512x512.png",
  "og-image.jpg",
  "poster.webp",
  "poster-portrait.webp",
  "tinkercad.webp",
  "tinkercad-640.webp",
  "sitemap.xml",
  "brand/logo.svg",
  "brand/mark.svg",
];
for (const file of required)
  assert.ok(existsSync(`dist/${file}`), `Missing build asset: ${file}`);

// --- Manifest and page head ---
const manifest = JSON.parse(readFileSync("dist/manifest.webmanifest", "utf8"));
assert.ok(
  manifest.icons.some(
    (/** @type {ManifestIcon} */ icon) => icon.purpose === "maskable",
  ),
  "The manifest needs a maskable icon",
);
const html = readFileSync("dist/index.html", "utf8");
assert.ok(html.includes("og:image"), "index.html lost its social preview");
assert.ok(
  html.includes("manifest.webmanifest"),
  "index.html lost its manifest link",
);

// --- Scripts: the firmware ships, and Three.js waits in its own chunk ---
const assets = readdirSync("dist/assets");
const wasm = assets.find((file) => /^brasslock-.*\.wasm$/.test(file));
assert.ok(wasm, "The firmware (brasslock.wasm) is missing from the build");
assert.ok(
  statSync(`dist/assets/${wasm}`).size < 16_000,
  "The firmware grew past 16 KB",
);

const entry = html.match(
  /<script type="module" crossorigin src="[^"]*\/assets\/([^"]+)"/,
)?.[1];
assert.ok(entry, "index.html has no entry script");
const entryCode = readFileSync(`dist/assets/${entry}`, "utf8");
assert.ok(
  !entryCode.includes("WebGLRenderer"),
  "Three.js is in the entry script. It must load later, in its own chunk",
);

// --- Fonts ---
// Zilla Slab and Atkinson Hyperlegible Next are bundled from Fontsource. Without them the page
// falls back to system fonts.
for (const font of [
  "zilla-slab-latin-600",
  "atkinson-hyperlegible-next-latin-wght",
])
  assert.ok(
    assets.some((file) => file.startsWith(font) && file.endsWith(".woff2")),
    `Missing font: ${font}`,
  );

console.log(
  "Build verified: page shell, brand assets, icons, posters, Tinkercad picture, fonts, manifest, sitemap, firmware, and a separate 3D chunk.",
);
