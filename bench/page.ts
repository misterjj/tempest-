// Page du banc : compile un après-rendu avec l'écriture des murs demandée, et chronomètre.
import { ANCHOR_HALF, wantedPost } from "../src/render/post";
import { liveStyle } from "../src/render/wall-live";
import { newLamp } from "../src/state";
import type { WallSegment } from "../src/walls";
import { shaderCost } from "../src/render/shader-cost";
import { VARIANTS } from "./variants";
import type { Uniform } from "@owlbear-rodeo/sdk";
import * as fluid from "../src/render/fluid";
import { benchFluid } from "./fluids";

const [W, H, UNIT] = [1200, 800, 150];
const canvas = document.createElement("canvas");
canvas.width = W;
canvas.height = H;
document.body.append(canvas);
const gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true })!;

/** Murs reproductibles autour de la lumière, au centre ; un sur cinq à sens unique. */
export function wallsAround(count: number): WallSegment[] {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, () => {
    const turn = random() * Math.PI * 2;
    const far = 150 + random() * 900;
    const [ax, ay, way, long] = [600 + Math.cos(turn) * far, 400 + Math.sin(turn) * far, random() * Math.PI * 2, 40 + random() * 200];
    return { ax, ay, bx: ax + Math.cos(way) * long, by: ay + Math.sin(way) * long, oneSided: random() < 0.2 };
  });
}

/** Le SkSL en GLSL, à peu près comme Skia le traduit. */
const glsl = (sksl: string) =>
  `#version 300 es
precision highp float;
#define half float
#define half3 vec3
#define half4 vec4
#define float2 vec2
vec4 sceneEval(vec2 q) { vec2 g = fract(q / 97.0); return vec4(0.3 + 0.5 * g.x, 0.4 + 0.4 * g.y, 0.6, 1.0); }
${sksl.replace("uniform shader scene;", "").replace(/scene\.eval\(/g, "sceneEval(").replace(/half4 main\(float2 (\w+)\)/, "vec4 effect(vec2 $1)")}
out vec4 color;
void main() { color = effect(vec2(gl_FragCoord.x, ${H}.0 - gl_FragCoord.y)); }`;

function program(fragment: string) {
  const built = gl.createProgram()!;
  const shaders = ([[gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }"], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(built, shader);
    return shader;
  });
  gl.linkProgram(built);
  if (!gl.getProgramParameter(built, gl.LINK_STATUS)) throw new Error(`${shaders.map((shader) => gl.getShaderInfoLog(shader)).join("")}${gl.getProgramInfoLog(built)}`);
  return built;
}

export function run(name: string, slots: number, hard: boolean, count = 1) {
  const walls = wallsAround(slots);
  const lamps = Array.from({ length: count }, (_, i) => ({ ...newLamp("", "torch", `l${i}`), x: 600 + ((i * 370) % 900) - (i ? 400 : 0), y: 400 + ((i * 230) % 500) - (i ? 200 : 0), radius: 8, flicker: 0 }));
  if (name.startsWith("direct")) {
    liveStyle.sauts = name !== "direct-droit";
    liveStyle.voisins = name !== "direct-voisins";
    return runLive(walls, lamps[0], hard, name !== "direct-exact");
  }
  const real = name === "secteurs" || name === "publie";
  const light = { tint: { x: 0.5, y: 0.6, z: 1 }, bright: 0.5, sat: 0.6, contr: 1 };
  const [post] = wantedPost({ weather: [], looks: [{ zone: "scene", weight: 1, light, filters: {} }] }, [], hard ? "low" : "high", UNIT, lamps, [], null, null, real ? { walls, sectors: name === "secteurs" } : name === "exact" ? { walls, wallPairs: 1e9 } : { walls: walls.slice(0, 1) });
  const variant = real || name === "exact" ? { code: post.parts!.murs, uniforms: [] } : name === "aucun" ? { code: "float wallsAt0(vec2 p, vec2 s) { return 1.0; }", uniforms: [] } : VARIANTS[name](walls, slots, hard, UNIT);
  const sksl = post.sksl.replace(post.parts!.murs, variant.code);
  return measure(sksl, [...post.uniforms, ...variant.uniforms]);
}

/** Une lumière glissée de `MOVED` depuis son dernier point connu ; sinon l'ombre exacte à l'arrivée. */
const MOVED = { x: 170, y: -90 };
function runLive(walls: WallSegment[], lamp: ReturnType<typeof newLamp>, hard: boolean, live: boolean) {
  const light = { tint: { x: 0.5, y: 0.6, z: 1 }, bright: 0.5, sat: 0.6, contr: 1 };
  const placed = { ...lamp, item: "pion", x: 600 + (live ? 0 : MOVED.x), y: 400 + (live ? 0 : MOVED.y) };
  // Coin de l'effet à l'origine de la carte : model, l'identité, ne change rien.
  const anchor = { item: "pion", x: ANCHOR_HALF, y: ANCHOR_HALF, pose: "", screen: { x: W, y: H } };
  const [post] = wantedPost({ weather: [], looks: [{ zone: "scene", weight: 1, light, filters: {} }] }, [], hard ? "low" : "high", UNIT, [placed], [], null, anchor, live ? { walls, sectors: true } : { walls, wallPairs: 1e9 });
  const moved = post.uniforms.map((uniform) => {
    if (!live || (uniform.name !== "lamp0" && uniform.name !== "liveLamp")) return uniform;
    const at = uniform.value as { x: number; y: number };
    return { ...uniform, value: { ...at, x: at.x + MOVED.x, y: at.y + MOVED.y } };
  });
  return measure(post.sksl, moved);
}

function measure(sksl: string, uniforms: Uniform[]) {
  // Le premier dessin fait partie de la compilation : Direct3D peut la remettre jusque-là.
  const start = performance.now();
  const built = program(glsl(sksl));
  gl.useProgram(built);
  for (const { name: uniform, value } of uniforms) {
    const at = gl.getUniformLocation(built, uniform);
    if (typeof value === "number") gl.uniform1f(at, value);
    else if ("z" in value) gl.uniform3f(at, value.x, value.y, value.z);
    else if ("x" in value) gl.uniform2f(at, value.x, value.y);
  }
  gl.uniform1f(gl.getUniformLocation(built, "time"), 12.5);
  gl.uniform2f(gl.getUniformLocation(built, "size"), W, H);
  gl.uniformMatrix3fv(gl.getUniformLocation(built, "model"), false, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  gl.uniformMatrix3fv(gl.getUniformLocation(built, "view"), false, [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const pixels = new Uint8Array(W * H * 4);
  const draw = () => {
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  };
  draw();
  const compileMs = Math.round(performance.now() - start);
  const again = performance.now();
  for (let i = 0; i < 5; i++) draw();
  return { compileMs, frameMs: Math.round((performance.now() - again) / 5), ops: shaderCost(sksl).total, pixels };
}

/** `src/render/fluid-avant.ts`, s'il existe : une version à laquelle se comparer. */
const [avant] = Object.values(import.meta.glob<typeof fluid>("../src/render/fluid-avant.ts", { eager: true }));

/** Un fluide de `segments` segments en `strokes` traits (voir fluids.ts) ; `fleches` : les chevrons du MJ. */
export function runFluid(name: string, segments: number, low: boolean, strokes: number) {
  const dense = new URLSearchParams(location.search).has("tasse");
  const { wantedArrows, wantedFluids } = new URLSearchParams(location.search).has("avant") ? avant : fluid;
  const drawn = benchFluid(name === "fleches" || name === "cache" || name === "rochers" ? "water" : name, segments, strokes, name, dense);
  const [effect] = name === "fleches" ? wantedArrows([drawn], null, UNIT) : wantedFluids([drawn], low ? "low" : "high", UNIT);
  return measure(effect.sksl, effect.uniforms ?? []);
}

/** Part des pixels qui s'écartent de l'écriture d'origine, avec tous ses murs (0 à 100). */
export function difference(name: string, slots: number, hard: boolean, count = 1) {
  const reference = run(name.startsWith("direct") ? "direct-exact" : "exact", slots, hard, count).pixels.slice();
  const { pixels } = run(name, slots, hard, count);
  const shown = new Uint8ClampedArray(pixels.length);
  let off = 0;
  let worst = 0;
  for (let i = 0; i < pixels.length; i++) {
    const gap = Math.abs(pixels[i] - reference[i]);
    worst = Math.max(worst, gap);
    if (gap > 3) off++;
    if (i % 4 !== 3) shown[i] = Math.min(255, gap * 3);
    else shown[i] = 255;
  }
  const picture = Object.assign(document.createElement("canvas"), { width: W, height: H });
  picture.getContext("2d")!.putImageData(new ImageData(shown, W, H), 0, 0);
  picture.style.transform = "scaleY(-1)";
  document.body.append(picture);
  return { off: (off / pixels.length) * 100, worst };
}

Object.assign(window, { run, runFluid, difference });
const query = new URLSearchParams(location.search);
const name = query.get("cas");
if (name) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "?";
  let result: object;
  try {
    const args = [Number(query.get("murs")), query.get("net") === "1", Number(query.get("lumieres") ?? 1)] as const;
    const { pixels: _, ...measured } = query.get("fluide") ? runFluid(name, ...args) : run(name, ...args);
    result = { gpu, ...measured, ...(query.get("ecart") ? difference(name, Number(query.get("murs")), query.get("net") === "1", Number(query.get("lumieres") ?? 1)) : {}) };
  } catch (error) {
    result = { gpu, error: String(error).slice(0, 400) };
  }
  void fetch("/resultat", { method: "POST", body: JSON.stringify(result) });
}
