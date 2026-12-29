// Ombre en direct de la lumière que l'on glisse, pour les navigateurs qui passent par Direct3D.
// Les secteurs (voir wall-sectors.ts) valent pour la dernière position connue de la lumière, et
// Owlbear ne donne la nouvelle qu'au lâcher du pion. Le shader, lui, la connaît par `model` : tant
// qu'elle s'écarte de ce point, il teste les murs les plus proches, trois à la fois (une composante
// de vec3 par mur). Une seule lumière à la fois est glissée : le calcul n'est écrit qu'une fois.
//
// Au-delà des murs retenus (liveCover, autour du point connu), les secteurs reprennent.

import type { Uniform, Vector2 } from "@owlbear-rodeo/sdk";
import type { WallSegment } from "../walls";
import { PENUMBRA, WALL_NEAR } from "./wall-shadow";

/** Murs testés en direct, au plus. */
export const LIVE_WALLS = 96;
/** Tailles possibles, en murs : peu nombreuses, le navigateur garde vite chacune déjà compilée. */
const SIZES = [24, 48, LIVE_WALLS];
/** Trios par fonction : des paquets indépendants se compilent bien mieux qu'une longue suite. */
const PACK = 4;
const PARTS = ["ax", "ay", "bx", "by", "len", "one"] as const;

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

/** `wallsLive(p, s)`, à `slots` places : le même calcul que wallLight (voir wall-shadow.ts), pour trois murs. */
export function liveCode(slots: number, hard: boolean, unit: number) {
  const soft = Math.max(1, unit * 0.01).toFixed(1);
  const near = (WALL_NEAR * unit).toFixed(1);
  const trios = Array.from({ length: slots / 3 }, (_, j) => PARTS.map((part) => `lw${j}${part}`));
  const packs = Array.from({ length: Math.ceil(trios.length / PACK) }, (_, k) => trios.slice(k * PACK, (k + 1) * PACK));
  return `
${trios.map((trio) => trio.map((name) => `uniform vec3 ${name};`).join(" ")).join("\n")}
uniform vec2 liveLamp;
uniform vec2 liveFrom;
uniform float liveReach;
uniform float liveCover;
vec3 liveTrio(vec2 d, vec2 s, vec3 ax, vec3 ay, vec3 bx, vec3 by, vec3 len, vec3 one) {
  ax -= s.x; ay -= s.y; bx -= s.x; by -= s.y;
  vec3 c1 = d.x * ay - d.y * ax;
  vec3 c2 = d.x * by - d.y * bx;
  vec3 area = ax * by - ay * bx;
  vec3 past = area + c1 - c2;
  vec3 k = len / (area + step(abs(area), vec3(0.0001)));
  vec3 over = max(c1 * k, -c2 * k);
  vec3 along = abs(ax * (bx - ax) + ay * (by - ay) + 0.5 * len * len);
  vec3 near = step(abs(area), ${near} * len) * step(along, (0.5 * len + ${near}) * len);
  // Une place vide (longueur nulle) ne cache rien : les arrondis de la carte graphique laissent à
  // \`area\` et \`past\` un reste au hasard, qui criblait l'image de points sombres.
  vec3 shut = step(vec3(0.5), len) * (1.0 - step(vec3(0.0), area * past)) * step(vec3(0.0), area * one) * (1.0 - near);${
    hard
      ? `
  return shut * step(over, vec3(0.0));`
      : `
  vec3 behind = abs(past) / max(len, vec3(0.01));
  return shut * smoothstep(vec3(0.0), vec3(${soft}), behind) * (1.0 - smoothstep(vec3(0.0), ${soft} + behind * ${PENUMBRA}, over));`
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
  vec2 d = p - s;
  return 1.0 - ${maxOf(packs.map((_, k) => `livePack${k}(d, s)`))};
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

/** Réglages : `lamp`, la lumière par rapport au coin de l'effet ; `from`, son dernier point connu ; `reach` nul, aucune n'est suivie. */
export function liveUniforms(walls: WallSegment[], slots: number, lamp: Vector2, from: Vector2, reach: number, cover: number): Uniform[] {
  const read: Record<(typeof PARTS)[number], (wall: WallSegment) => number> = {
    ax: (wall) => wall.ax,
    ay: (wall) => wall.ay,
    bx: (wall) => wall.bx,
    by: (wall) => wall.by,
    len: (wall) => Math.hypot(wall.bx - wall.ax, wall.by - wall.ay),
    // Nul : le mur arrête la lumière des deux côtés.
    one: (wall) => (wall.oneSided ? 1 : 0),
  };
  const uniforms: Uniform[] = [];
  for (let j = 0; j < slots / 3; j++) {
    const at = (part: (typeof PARTS)[number], k: number) => (walls[j * 3 + k] ? read[part](walls[j * 3 + k]) : 0);
    for (const part of PARTS) uniforms.push({ name: `lw${j}${part}`, value: { x: at(part, 0), y: at(part, 1), z: at(part, 2) } });
  }
  return [...uniforms, { name: "liveLamp", value: { x: lamp.x, y: lamp.y } }, { name: "liveFrom", value: { x: from.x, y: from.y } }, { name: "liveReach", value: reach }, { name: "liveCover", value: cover }];
}
