// Draft build (SPEC 6.1, 6.2): a multi-page Vite build of the index and one page per board, kept apart from the
// app build. `react-router build` never reads this folder. Output: ../.draft-dist (git-ignored), relative paths.
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vite";

import { pageFile } from "./artifact-host.js";
import { mapAssets } from "./map-assets.js";
import { notices } from "./notices.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const repo = fileURLToPath(new URL("..", import.meta.url));
// One page per generated board, under the name draft/pages.mjs writes (pageFile: Shell.dc.html for _Shell).
const pages = readdirSync(new URL("../app/ui/generated/", import.meta.url)).filter((f) => f.endsWith(".tsx")).map((f) => pageFile(f.slice(0, -4)));

export default defineConfig(({ command }) => ({
  root: here,
  base: command === "build" ? "./" : "/__draft/",
  publicDir: false,
  // mapAssets: the map packs as map/*, the MapLibre worker beside its chunk, and the live-source guard (map toolbar).
  plugins: [mapAssets(), notices()],
  logLevel: "warn",
  resolve: { dedupe: ["react", "react-dom"] },
  // In dev, MapLibre stays in node_modules, so its import.meta.url finds the worker beside it (X1).
  optimizeDeps: { exclude: ["maplibre-gl"] },
  css: { transformer: "postcss", postcss: { plugins: [] } },
  define: { "process.env.NODE_ENV": JSON.stringify(command === "build" ? "production" : "development") },
  build: {
    outDir: fileURLToPath(new URL("../.draft-dist", import.meta.url)),
    emptyOutDir: true,
    cssMinify: false,
    assetsInlineLimit: 0,
    target: "es2022",
    modulePreload: { polyfill: false },
    chunkSizeWarningLimit: 4096,
    rolldownOptions: {
      input: Object.fromEntries([["index", here + "index.html"], ["map-credits", here + "map-credits.html"], ...pages.map((p) => [p.replace(/\.html$/, ""), here + p])]),
    },
  },
  server: { host: "127.0.0.1", port: 5174, strictPort: true, fs: { allow: [repo] } },
}));
