import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnv } from "vite";
import { defineConfig, type Plugin } from "vitest/config";
import { markerColor, markerSvg } from "./src/lamp-marker";

/** En dev, sert /icone/rrggbb.svg comme la fonction Cloudflare du site publié (functions/icone). */
const lampIcons = (): Plugin => ({
  name: "icones-lumieres",
  configureServer(server) {
    server.middlewares.use("/icone/", (request, response, next) => {
      const color = markerColor((request.url ?? "").slice(1).split("?")[0]);
      if (!color) return next();
      response.setHeader("Content-Type", "image/svg+xml");
      response.end(markerSvg(color));
    });
  },
});

/** Version d'essai : le manifest porte un autre nom, pour la distinguer de Tempest! dans Owlbear. */
const testManifest = (version: string): Plugin => ({
  name: "manifest-essai",
  closeBundle() {
    const path = resolve("dist/manifest.json");
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    writeFileSync(path, JSON.stringify({ ...manifest, name: "Tempest! TEST", version, action: { ...manifest.action, title: "Tempest! TEST" } }, null, 2));
  },
});

export default defineConfig(({ mode }) => ({
  plugins: [lampIcons(), ...(mode === "debug" ? [testManifest(loadEnv(mode, process.cwd()).VITE_TEST_VERSION)] : [])],
  // En dev, Owlbear charge le manifest depuis un autre domaine.
  // Port fixe, distinct des fiches (5173) et de Spellcast FX (5174), pour les lancer ensemble.
  server: { cors: true, port: 5175, strictPort: true },
  build: {
    rollupOptions: {
      input: { guide: resolve("index.html"), guideFr: resolve("fr/index.html"), guideZh: resolve("zh/index.html"), background: resolve("background.html"), panel: resolve("panel.html"), palette: resolve("palette.html"), fluidPalette: resolve("fluid-palette.html"), news: resolve("news.html") },
    },
  },
}));
