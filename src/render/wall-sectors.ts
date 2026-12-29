// Ombre des murs par secteurs, pour les navigateurs qui passent par Direct3D (Windows). Tester chaque
// mur dans le shader (voir wall-shadow.ts) y fige la page : 60 secondes de compilation relevées chez
// un joueur, pour une lumière et 160 places. Ici, le tour de chaque lumière est découpé d'avance en
// secteurs, chacun avec le mur le plus proche dans cette direction ; un pixel cherche le sien par
// dichotomie et ne teste que lui (et ses voisins, pour la pénombre). Mesuré sur une machine Windows
// (bench/run.mjs) : vingt fois moins de compilation, et un dessin dix fois plus rapide.
//
// En échange, les secteurs valent pour un point fixe, la dernière position connue de la lumière
// (réglage sc<i>from). L'outil Lumières la donne pendant le geste, et l'ombre suit. Owlbear ne la
// donne qu'au lâcher quand on glisse le pion : d'ici là, la lumière n'éclaire que ce que ce point
// voyait, plutôt que de traverser les murs.

import type { Uniform, Vector2 } from "@owlbear-rodeo/sdk";
import type { WallSegment } from "../walls";

/**
 * Secteur : il commence à l'angle `edge` (voir turnOf) et va jusqu'au suivant. Son mur est la droite
 * des points v, depuis la lumière, tels que v · (x, y) = 1 ; (0, 0) sans mur.
 */
export interface Sector {
  edge: number;
  x: number;
  y: number;
}

/** Angle sans trigonométrie, de -2 à 2, croissant tout autour : le même calcul que dans le shader. */
export function turnOf(x: number, y: number) {
  const across = x / (Math.abs(x) + Math.abs(y));
  return y < 0 ? -1 - across : 1 + across;
}

/** Direction de l'angle `turn`, l'inverse de turnOf (non normée). */
export function directionOf(turn: number) {
  const x = Math.abs(turn) - 1;
  return { x, y: (turn < 0 ? -1 : 1) * (1 - Math.abs(x)) };
}

/** Écart d'angle sous lequel deux bords sont le même. */
const SAME_TURN = 1e-6;

/** Secteurs d'une lumière en (x, y) qui porte à `reach`. En deçà de `near`, un mur ne l'arrête pas (voir WALL_NEAR). */
export function sectorsAround(segments: WallSegment[], x: number, y: number, reach: number, near: number): Sector[] {
  const walls: { ax: number; ay: number; ex: number; ey: number; area: number }[] = [];
  for (const segment of segments) {
    const [ax, ay, ex, ey] = [segment.ax - x, segment.ay - y, segment.bx - segment.ax, segment.by - segment.ay];
    const length = Math.hypot(ex, ey);
    const area = ax * ey - ay * ex;
    const along = Math.min(1, Math.max(0, -(ax * ex + ay * ey) / (length * length)));
    if (Math.hypot(ax + ex * along, ay + ey * along) > reach) continue;
    // Mêmes exceptions que wallLight : tout près de la lumière, ou à sens unique vu de son côté ouvert.
    const from = -(ax * ex + ay * ey) / length;
    if (Math.abs(area) < Math.max(near * length, 1e-6) && from > -near && from < length + near) continue;
    if (Math.abs(area) < 1e-6 || (segment.oneSided && area < 0)) continue;
    walls.push({ ax, ay, ex, ey, area });
  }
  if (!walls.length) return [{ edge: -2, x: 0, y: 0 }];

  // Le mur le plus proche ne change qu'au bout d'un mur, ou là où deux murs se croisent.
  const turns = [-2, 2];
  walls.forEach((a, i) => {
    turns.push(turnOf(a.ax, a.ay), turnOf(a.ax + a.ex, a.ay + a.ey));
    for (let j = i + 1; j < walls.length; j++) {
      const b = walls[j];
      const cross = a.ex * b.ey - a.ey * b.ex;
      if (Math.abs(cross) < 1e-9) continue;
      const [dx, dy] = [b.ax - a.ax, b.ay - a.ay];
      const t = (dx * b.ey - dy * b.ex) / cross;
      const u = (dx * a.ey - dy * a.ex) / cross;
      if (t > 0 && t < 1 && u > 0 && u < 1) turns.push(turnOf(a.ax + a.ex * t, a.ay + a.ey * t));
    }
  });
  turns.sort((a, b) => a - b);

  const sectors: Sector[] = [];
  let last: (typeof walls)[number] | null | undefined;
  for (let i = 1; i < turns.length; i++) {
    if (turns[i] - turns[i - 1] < SAME_TURN) continue;
    const { x: dx, y: dy } = directionOf((turns[i] + turns[i - 1]) / 2);
    let nearest: (typeof walls)[number] | null = null;
    let first = reach / Math.hypot(dx, dy);
    for (const wall of walls) {
      const cross = dx * wall.ey - dy * wall.ex;
      const t = wall.area / cross;
      if (!(t > 0 && t < first)) continue;
      const u = (wall.ax * dy - wall.ay * dx) / cross;
      if (u < 0 || u > 1) continue;
      first = t;
      nearest = wall;
    }
    if (nearest === last) continue;
    last = nearest;
    sectors.push({ edge: sectors.length ? turns[i - 1] : -2, x: nearest ? nearest.ey / nearest.area : 0, y: nearest ? -nearest.ex / nearest.area : 0 });
  }
  return sectors;
}

/** Au plus `limit` secteurs : les plus étroits rejoignent leur voisin le plus proche de la lumière. */
export function fewerSectors(sectors: Sector[], limit: number): Sector[] {
  const kept = sectors.map((sector) => ({ ...sector }));
  while (kept.length > limit) {
    let narrowest = 1;
    const width = (i: number) => (kept[i + 1]?.edge ?? 2) - kept[i].edge;
    for (let i = 0; i < kept.length; i++) if (width(i) < width(narrowest)) narrowest = i;
    const closeness = (sector?: Sector) => (sector ? Math.hypot(sector.x, sector.y) : -1);
    const [before, after] = [kept[narrowest - 1], kept[narrowest + 1]];
    if (after && closeness(after) > closeness(before)) after.edge = kept[narrowest].edge;
    kept.splice(narrowest, 1);
  }
  if (kept.length) kept[0].edge = -2;
  return kept;
}

/** Tailles possibles d'un arbre : peu nombreuses, le navigateur garde vite chacune déjà compilée. */
const SIZES = [8, 16, 32, 64, 128];

/** Places pour `count` secteurs, `limit` au plus ; `previous` est gardé tant qu'il n'est ni trop court ni quatre fois trop long. */
export function sectorSlots(count: number, limit: number, previous?: number) {
  if (previous !== undefined && previous <= limit && (count <= previous || previous === limit) && count * 4 > previous) return previous;
  return SIZES.find((size) => size >= Math.min(count * 1.15, limit)) ?? limit;
}

/** Plus grande taille d'arbre pour `lamps` lumières qui se partagent `total` places. */
export const sectorLimit = (lamps: number, total: number) => [...SIZES].reverse().find((size) => size * lamps <= total) ?? SIZES[0];

const num = (value: number) => (Number.isInteger(value) ? `${value}.0` : String(value));

/** Fonctions communes ; `hard` : bord net, sans pénombre. */
export function sectorHelpers(hard: boolean, unit: number, penumbra: number) {
  if (hard) return "";
  const soft = num(Math.max(1, Math.round(unit) / 100));
  return `
// Pénombre du mur \`wall\` d'un secteur voisin, qui s'arrête à l'angle \`turn\` : la même que wallLight.
float sectorEdge(vec2 d, vec2 wall, float turn) {
  float across = abs(turn) - 1.0;
  vec2 dir = vec2(across, (turn < 0.0 ? -1.0 : 1.0) * (1.0 - abs(across)));
  float deep = dot(d, wall);
  float ahead = dot(dir, wall);
  float behind = (deep - 1.0) / max(length(wall), 0.0000001);
  float over = length(d - dir * (deep / (ahead > 0.0000001 ? ahead : 1.0)));
  float shade = smoothstep(0.0, ${soft}, behind) * (1.0 - smoothstep(0.0, ${soft} + max(behind, 0.0) * ${num(penumbra)}, over));
  return ahead > 0.0000001 ? 1.0 - shade : 1.0;
}`;
}

/** Fonction \`name\` pour la lumière `index`, à `slots` places ; le code ne dépend que de ce nombre. `s`, sa position à l'écran, ne sert pas : voir l'en-tête. */
export function sectorCode(name: string, index: number, slots: number, hard: boolean, unit: number) {
  const slot = (i: number) => (i < 0 ? `sc${index}first` : i >= slots ? `sc${index}last` : `sc${index}_${i}`);
  const pick = (from: number, to: number, indent: string): string => {
    if (to - from === 1) return `${indent}here = ${slot(from)};${hard ? "" : ` before = ${slot(from - 1)}; after = ${slot(from + 1)};`}`;
    const half = (from + to) >> 1;
    return `${indent}if (turn < ${slot(half)}.x) {\n${pick(from, half, `${indent}  `)}\n${indent}} else {\n${pick(half, to, `${indent}  `)}\n${indent}}`;
  };
  const uniforms = Array.from({ length: slots }, (_, i) => slot(i)).concat(hard ? [] : [slot(-1), slot(slots)]);
  return `
${uniforms.map((uniform) => `uniform vec3 ${uniform};`).join("\n")}
uniform vec2 sc${index}from;
float ${name}(vec2 p, vec2 s) {
  vec2 d = p - sc${index}from;
  float turn = d.x / max(abs(d.x) + abs(d.y), 0.0001);
  turn = d.y < 0.0 ? -1.0 - turn : 1.0 + turn;
  vec3 here = vec3(0.0);${hard ? "" : "\n  vec3 before = vec3(0.0);\n  vec3 after = vec3(0.0);"}
${pick(0, slots, "  ")}
  float deep = dot(d, here.yz) - 1.0;${
    hard
      ? "\n  return deep > 0.0 ? 0.0 : 1.0;"
      : `
  float v = 1.0 - smoothstep(0.0, ${num(Math.max(1, Math.round(unit) / 100))}, deep / max(length(here.yz), 0.0000001));
  return min(v, min(sectorEdge(d, before.yz, here.x), sectorEdge(d, after.yz, after.x)));`
  }
}`;
}

/** Réglages de la lumière `index`, dont les secteurs partent du point `from`. Les places en trop commencent au bout du tour : aucun pixel n'y tombe. */
export function sectorUniforms(index: number, from: Vector2, sectors: Sector[], slots: number, hard: boolean): Uniform[] {
  const vector = ({ edge, x, y }: Sector) => ({ x: edge, y: x, z: y });
  // Le tour se referme : après le dernier secteur vient le premier, et avant le premier, le dernier.
  const end = { ...sectors[0], edge: 2 };
  return [
    ...Array.from({ length: slots }, (_, i) => ({ name: `sc${index}_${i}`, value: vector(sectors[i] ?? end) })),
    ...(hard ? [] : [{ name: `sc${index}first`, value: vector(sectors[sectors.length - 1]) }, { name: `sc${index}last`, value: vector(end) }]),
    { name: `sc${index}from`, value: { x: from.x, y: from.y } },
  ];
}

/** Ce navigateur dessine-t-il avec Direct3D ? Sans réponse, non. */
export function detectDirect3D() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const renderer = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "";
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return /direct3d|d3d11/i.test(renderer);
  } catch {
    return false;
  }
}
