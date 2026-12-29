// Ombre en direct de la lumière que l'on glisse, pour les navigateurs qui passent par Direct3D.
// Les secteurs (voir wall-sectors.ts) valent pour la dernière position connue de la lumière, et
// Owlbear ne donne la nouvelle qu'au lâcher du pion. Le shader, lui, la connaît par `model` : tant
// qu'elle s'écarte de ce point, il teste les murs les plus proches, trois à la fois (une composante
// de vec3 par mur). Une seule lumière à la fois est glissée : le calcul n'est écrit qu'une fois.
//
// Au-delà des murs retenus (liveCover, autour du point connu), les secteurs reprennent.

import type { Uniform, Vector2 } from "@owlbear-rodeo/sdk";
import type { WallSegment } from "../walls";
import { PENUMBRA, WALL_NEAR, wallLine } from "./wall-shadow";

/** Murs testés en direct, au plus. */
export const LIVE_WALLS = 96;
/** Tailles possibles, en murs : peu nombreuses, le navigateur garde vite chacune déjà compilée. */
const SIZES = [24, 48, LIVE_WALLS];
/** Trios par fonction : des paquets indépendants se compilent bien mieux qu'une longue suite. */
const PACK = 4;
const PARTS = ["nx", "ny", "at", "from", "len", "one"] as const;
/** Essais du banc : `sauts`, un paquet dont le cadre est à l'écart du trajet est sauté ; `voisins`, l'exception des murs tout proches. */
export const liveStyle = { sauts: true, voisins: true };

/** Distance du point (x, y) au mur. */
function distanceTo({ ax, ay, bx, by }: WallSegment, x: number, y: number) {
  const [ex, ey] = [bx - ax, by - ay];
  const along = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
  return Math.hypot(ax + ex * along - x, ay + ey * along - y);
}

/** Les murs les plus proches de `from`, et le rayon dans lequel il n'en manque aucun. */
export function liveWalls(walls: WallSegment[], from: Vector2, limit = LIVE_WALLS) {
  const sorted = walls.map((wall) => ({ wall, far: distanceTo(wall, from.x, from.y) })).sort((a, b) => a.far - b.far);
  return { near: sorted.slice(0, limit).map(({ wall }) => wall), cover: sorted[limit]?.far ?? 1e6 };
}

/** Places pour `count` murs ; `previous` est gardé tant qu'il suffit sans être quatre fois trop grand. */
export function liveSlots(count: number, previous?: number) {
  if (previous !== undefined && count <= previous && count * 4 > previous) return previous;
  return SIZES.find((size) => size >= count) ?? LIVE_WALLS;
}

const maxOf = (values: string[]): string => (values.length === 1 ? values[0] : `max(${maxOf(values.slice(0, values.length >> 1))}, ${maxOf(values.slice(values.length >> 1))})`);

/**
 * `wallsLive(p, s)`, à `slots` places : le même calcul que wallLight (voir wall-shadow.ts), pour
 * trois murs. `ds`, `dp` : distances de la lumière et du pixel à la droite du mur ; `over` : de
 * combien le trajet passe à côté du segment, ramené à la profondeur du pixel.
 */
export function liveCode(slots: number, hard: boolean, unit: number) {
  const soft = Math.max(1, unit * 0.01).toFixed(1);
  const near = (WALL_NEAR * unit).toFixed(1);
  const trios = Array.from({ length: slots / 3 }, (_, j) => PARTS.map((part) => `lw${j}${part}`));
  const packs = Array.from({ length: Math.ceil(trios.length / PACK) }, (_, k) => trios.slice(k * PACK, (k + 1) * PACK));
  const { sauts, voisins } = liveStyle;
  return `
${trios.map((trio) => trio.map((name) => `uniform vec3 ${name};`).join(" ")).join("\n")}
${packs.map((_, k) => `uniform vec2 lb${k}lo; uniform vec2 lb${k}hi;`).join("\n")}
uniform vec2 liveLamp;
uniform vec2 liveFrom;
uniform float liveReach;
uniform float liveCover;
vec3 liveTrio(vec2 d, vec2 s, vec3 nx, vec3 ny, vec3 at, vec3 from, vec3 len, vec3 one) {
  vec3 ds = s.x * nx + s.y * ny - at;
  vec3 dn = d.x * nx + d.y * ny;
  vec3 dp = ds + dn;
  vec3 start = s.x * ny - s.y * nx - from;
  // Le trajet coupe la droite du mur à la fraction t ; sans croisement, sa valeur ne sert pas.
  vec3 cut = step(ds * dp, vec3(-0.000001));
  vec3 t = ds / (1.0 - cut - cut * dn);
  vec3 along = start + (d.x * ny - d.y * nx) * t;
  vec3 past = max(-along, along - len);
  // Une place vide (longueur nulle) ne cache rien, ni un sens unique vu de son côté ouvert.
  vec3 shut = cut * step(vec3(0.5), len) * step(vec3(0.0), ds * one)${
    voisins ? ` * (1.0 - step(abs(ds), vec3(${near})) * step(abs(start - 0.5 * len), 0.5 * len + ${near}))` : ""
  };${
    hard
      ? `
  return shut * step(past, vec3(0.0));`
      : `
  vec3 behind = abs(dp);
  return shut * smoothstep(vec3(0.0), vec3(${soft}), behind) * (1.0 - smoothstep(vec3(0.0), ${soft} + behind * ${PENUMBRA}, past / max(t, vec3(0.0001))));`
  }
}
${packs
  .map(
    (pack, k) => `float livePack${k}(vec2 d, vec2 s) {
  vec3 h = ${maxOf(pack.map((trio) => `liveTrio(d, s, ${trio.join(", ")})`))};
  return max(h.x, max(h.y, h.z));
}`,
  )
  .join("\n")}
float wallsLive(vec2 p, vec2 s) {
  vec2 d = p - s;${
    sauts
      ? `
  vec2 lo = min(p, s);
  vec2 hi = max(p, s);
  float shade = 0.0;
${packs.map((_, k) => `  if (lo.x < lb${k}hi.x && lo.y < lb${k}hi.y && hi.x > lb${k}lo.x && hi.y > lb${k}lo.y) shade = max(shade, livePack${k}(d, s));`).join("\n")}
  return 1.0 - shade;`
      : `
  return 1.0 - ${maxOf(packs.map((_, k) => `livePack${k}(d, s)`))};`
  }
}`;
}

/** Dans main : liveOn vaut 1 là où l'ombre en direct remplace les secteurs, et liveShade est cette ombre. */
export const LIVE_MAIN = `
  vec2 liveAt = (vec3(liveLamp, 1.0) * model).xy;
  float liveOn = 0.0;
  float liveShade = 1.0;
  if (distance(liveAt, liveFrom) > 1.0 && distance(liveAt, liveFrom) < liveCover && distance(coord, liveFrom) < liveCover && distance(coord, liveAt) < liveReach) {
    liveOn = 1.0;
    liveShade = wallsLive(coord, liveAt);
  }`;

/** Marge du cadre d'un paquet, pour la pénombre qui dépasse de ses murs, en part de la portée. */
const BOX_MARGIN = PENUMBRA + 0.01;

/** Réglages : `lamp`, la lumière par rapport au coin de l'effet ; `from`, son dernier point connu ; `reach` nul, aucune n'est suivie. */
export function liveUniforms(walls: WallSegment[], slots: number, lamp: Vector2, from: Vector2, reach: number, cover: number): Uniform[] {
  // Rangés par direction autour du point connu : les murs d'un paquet se touchent, et son cadre est petit.
  const turn = (wall: WallSegment) => Math.atan2((wall.ay + wall.by) / 2 - from.y, (wall.ax + wall.bx) / 2 - from.x);
  const sorted = [...walls].sort((a, b) => turn(a) - turn(b));
  const lines = sorted.map(wallLine);
  const read: Record<(typeof PARTS)[number], (line: ReturnType<typeof wallLine>) => number> = {
    nx: ({ line }) => line.x,
    ny: ({ line }) => line.y,
    at: ({ line }) => line.z,
    from: ({ run }) => run.x,
    len: ({ run }) => run.y,
    // Nul : le mur arrête la lumière des deux côtés.
    one: ({ run }) => run.z,
  };
  const uniforms: Uniform[] = [];
  for (let j = 0; j < slots / 3; j++) {
    const at = (part: (typeof PARTS)[number], k: number) => (lines[j * 3 + k] ? read[part](lines[j * 3 + k]) : 0);
    for (const part of PARTS) uniforms.push({ name: `lw${j}${part}`, value: { x: at(part, 0), y: at(part, 1), z: at(part, 2) } });
  }
  const margin = 2 + reach * BOX_MARGIN;
  for (let k = 0; k < Math.ceil(slots / 3 / PACK); k++) {
    const pack = sorted.slice(k * PACK * 3, (k + 1) * PACK * 3);
    const xs = pack.flatMap((wall) => [wall.ax, wall.bx]);
    const ys = pack.flatMap((wall) => [wall.ay, wall.by]);
    // Un paquet vide a un cadre à l'envers : il est toujours sauté.
    uniforms.push({ name: `lb${k}lo`, value: pack.length ? { x: Math.min(...xs) - margin, y: Math.min(...ys) - margin } : { x: 1e7, y: 1e7 } });
    uniforms.push({ name: `lb${k}hi`, value: pack.length ? { x: Math.max(...xs) + margin, y: Math.max(...ys) + margin } : { x: -1e7, y: -1e7 } });
  }
  return [...uniforms, { name: "liveLamp", value: { x: lamp.x, y: lamp.y } }, { name: "liveFrom", value: { x: from.x, y: from.y } }, { name: "liveReach", value: reach }, { name: "liveCover", value: cover }];
}
