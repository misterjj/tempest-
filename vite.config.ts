import { createReadStream, existsSync } from "node:fs";
import { resolve } from "node:path";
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

/**
 * En dev, sert /sons/ depuis le dossier des prises, hors du dépôt (../tempest-sons, ou TEMPEST_SONS) :
 * ce sont des fichiers de banques sous licence, trop lourds pour git.
 */
const soundFiles = (): Plugin => ({
  name: "sons",
  configureServer(server) {
    const folder = resolve(process.env.TEMPEST_SONS ?? "../tempest-sons");
    server.middlewares.use("/sons/", (request, response, next) => {
      const name = decodeURIComponent((request.url ?? "").slice(1).split("?")[0]);
      const path = resolve(folder, name);
      if (!/^[\w.-]+\.m4a$/.test(name) || !existsSync(path)) return next();
      response.setHeader("Content-Type", "audio/mp4");
      response.setHeader("Cache-Control", "max-age=3600");
      createReadStream(path).pipe(response);
    });
  },
});

export default defineConfig({
  plugins: [lampIcons(), soundFiles()],
  // En dev, Owlbear charge le manifest depuis un autre domaine.
  // Port fixe, distinct des fiches (5173) et de Spellcast FX (5174), pour les lancer ensemble.
  server: { cors: true, port: 5175, strictPort: true },
  build: {
    rollupOptions: {
      input: { guide: resolve("index.html"), guideFr: resolve("fr/index.html"), guideZh: resolve("zh/index.html"), background: resolve("background.html"), panel: resolve("panel.html"), palette: resolve("palette.html"), fluidPalette: resolve("fluid-palette.html"), news: resolve("news.html") },
    },
  },
});
