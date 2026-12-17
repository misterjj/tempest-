import { createReadStream, existsSync, readFileSync } from "node:fs";
import { importPrivateKey, signLicence } from "./src/licence";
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

/**
 * En dev, /licence-essai?salle=…&jours=7 signe une licence d'essai avec la clé privée du poste
 * (../tempest-licence/essai-privee.jwk, ou TEMPEST_LICENCE). Elle n'existe pas dans le build publié.
 */
const trialLicence = (): Plugin => ({
  name: "licence-essai",
  configureServer(server) {
    const file = resolve(process.env.TEMPEST_LICENCE ?? "../tempest-licence/essai-privee.jwk");
    server.middlewares.use("/licence-essai", async (request, response) => {
      const query = new URL(request.url ?? "", "http://dev").searchParams;
      const room = query.get("salle");
      const days = Math.min(30, Math.max(0, Number(query.get("jours") ?? 7)));
      response.setHeader("Content-Type", "application/json");
      if (!room || !existsSync(file)) {
        response.statusCode = !room ? 400 : 404;
        response.end(JSON.stringify({ error: !room ? "salle manquante" : "clé d'essai introuvable" }));
        return;
      }
      const key = await importPrivateKey(JSON.parse(readFileSync(file, "utf8")));
      const licence = await signLicence({ v: 1, room, exp: Math.round(Date.now() / 1000 + days * 86400), from: "essai" }, key);
      response.end(JSON.stringify({ licence }));
    });
  },
});

export default defineConfig({
  plugins: [lampIcons(), soundFiles(), trialLicence()],
  // En dev, Owlbear charge le manifest depuis un autre domaine.
  // Port fixe, distinct des fiches (5173) et de Spellcast FX (5174), pour les lancer ensemble.
  server: { cors: true, port: 5175, strictPort: true },
  build: {
    rollupOptions: {
      input: { guide: resolve("index.html"), guideFr: resolve("fr/index.html"), guideZh: resolve("zh/index.html"), background: resolve("background.html"), panel: resolve("panel.html"), palette: resolve("palette.html"), fluidPalette: resolve("fluid-palette.html"), premium: resolve("premium.html"), sons: resolve("sons.html"), news: resolve("news.html") },
    },
  },
});
