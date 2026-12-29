// Banc de compilation des ombres de murs, dans un vrai Chrome : `node bench/run.mjs [chrome] [angle] [écriture] [ecart]`.
// Sous Windows (voir .github/workflows/bench-windows.yml), les shaders passent par le compilateur de
// Direct3D, celui qui fige le navigateur des joueurs ; un Mac n'en montre rien.
import { spawn, execSync } from "node:child_process";
import { appendFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "vite";

const chrome = process.argv[2] ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const angle = process.argv[3] ?? "d3d11-warp";
const only = process.argv[4];
/** `ecart` : compare aussi l'image à celle de l'écriture actuelle. */
const compare = process.argv.includes("ecart");
const TIMEOUT_S = 90;
let cases = [["aucun", 0, true]];
for (const slots of [20, 40, 80, 160]) cases.push(["actuel", slots, true]);
cases.push(["actuel", 80, false], ["actuel", 160, false]);
for (const name of ["trio", "trio-boucle", "boucle", "arbre"]) for (const slots of [80, 160, 320]) for (const hard of [true, false]) if (hard || slots === 160) cases.push([name, slots, hard]);

for (const name of ["secteurs", "publie"]) cases.push([name, 40, true], [name, 160, true], [name, 160, false], [name, 160, true, 4], [name, 160, false, 4]);
cases.push(["secteurs", 600, true], ["secteurs", 600, false], ["secteurs", 300, false, 8]);
for (const name of ["direct", "direct-droit", "direct-voisins"]) for (const slots of [20, 40, 80]) cases.push([name, slots, true], [name, slots, false]);
// Fluides : [type, segments, bas, traits]. « rochers » et « cache » : une rivière avec ses obstacles, ou cachée au pinceau.
const FLUIDS = ["water", "lava", "pool", "smoke", "shore", "waterfall", "formes", "rochers", "cache", "fleches"];
for (const name of FLUIDS) for (const before of [true, false]) cases.push([name, 40, false, 1, false, before], [name, 80, false, 1, false, before], [name, 80, false, 1, true, before]);
if (only && only !== "ecart") cases = cases.filter(([name]) => name === "aucun" || only.split(",").includes(name));

let answer = () => {};
const server = await createServer({
  server: { port: 5190, strictPort: true },
  plugins: [{
    name: "resultats",
    configureServer: ({ middlewares }) => void middlewares.use("/resultat", (request, response) => {
      let body = "";
      request.on("data", (part) => (body += part)).on("end", () => (response.end(), answer(JSON.parse(body))));
    }),
  }],
});
await server.listen();

const rows = ["| écriture | murs | bord | compilation | image | opérations |", "|---|---|---|---|---|---|"];
let gpu = "";
for (const [name, slots, hard, lamps = 1, dense = false, before = false] of cases) {
  const profile = mkdtempSync(join(tmpdir(), "banc-"));
  const url = `http://localhost:5190/bench/index.html?cas=${name}&murs=${slots}&net=${hard ? 1 : 0}&lumieres=${lamps}${FLUIDS.includes(name) ? "&fluide=1" : ""}${dense ? "&tasse" : ""}${before ? "&avant" : ""}${compare && name !== "aucun" ? "&ecart=1" : ""}`;
  const browser = spawn(chrome, ["--headless=new", `--use-angle=${angle}`, "--ignore-gpu-blocklist", "--disable-gpu-watchdog", "--disable-gpu-shader-disk-cache", "--no-first-run", `--user-data-dir=${profile}`, url], { stdio: "ignore" });
  const result = await new Promise((done) => {
    const timer = setTimeout(() => done({ error: `plus de ${TIMEOUT_S} s` }), TIMEOUT_S * 1000);
    answer = (value) => (clearTimeout(timer), done(value));
  });
  if (process.platform === "win32") try { execSync(`taskkill /F /T /PID ${browser.pid}`, { stdio: "ignore" }); } catch { /* déjà fermé */ }
  else browser.kill("SIGKILL");
  gpu ||= result.gpu ?? "";
  const row = `| ${name}${lamps > 1 ? ` ×${lamps}` : ""}${dense ? " tassé" : ""}${before ? " avant" : ""} | ${slots} | ${hard ? "net" : "doux"} | ${result.error ?? `${result.compileMs} ms`} | ${result.frameMs ?? ""} | ${result.ops ?? ""} |${result.worst === undefined ? "" : ` écart ${result.off.toFixed(4)} %, au plus ${result.worst}`}`;
  rows.push(row);
  console.log(row);
}
console.log(gpu);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${gpu}\n\n${rows.join("\n")}\n`);
await server.close();
process.exit(0);
