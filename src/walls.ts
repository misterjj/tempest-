// Murs natifs d'Owlbear, lus pour arrêter les lumières. Smoke & Spectre! et Dynamic Fog créent,
// chez chaque client, des items WALL locaux à partir de leurs tracés partagés : une porte ouverte
// n'y est plus, une fenêtre y est invisible. Ce fichier ne dépend pas d'Owlbear.

import { simplifyStroke } from "./render/mask";

type Point = { x: number; y: number };

/** Ce qu'on lit d'un item WALL : ses points sont dans son repère (position, rotation en degrés, échelle). */
export interface WallLike {
  points: Point[];
  position: Point;
  rotation: number;
  scale: Point;
  visible: boolean;
  doubleSided: boolean;
}

/**
 * Segment de mur sur la carte. `oneSided` : il n'arrête que la lumière venue de sa droite quand on
 * va de a vers b à l'écran (y vers le bas), comme la vision d'Owlbear.
 */
export interface WallSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  oneSided: boolean;
  /** Pour le son seulement : une fenêtre (voir soundSegments) */
  window?: boolean;
}

/** Point du repère d'un mur ramené sur la carte : échelle, rotation, puis position (comme MathM.fromItem). */
export function toMap(point: Point, wall: Pick<WallLike, "position" | "rotation" | "scale">): Point {
  const turn = (wall.rotation * Math.PI) / 180;
  const x = point.x * wall.scale.x;
  const y = point.y * wall.scale.y;
  return {
    x: wall.position.x + x * Math.cos(turn) - y * Math.sin(turn),
    y: wall.position.y + x * Math.sin(turn) + y * Math.cos(turn),
  };
}

/** Au dixième d'unité, la précision du code des shaders : un écart plus fin ne recompile rien. */
const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * Écart (en unités de la carte) sous lequel un point du tracé est retiré : les coins arrondis des
 * contours de Dynamic Fog comptent des dizaines de points qui ne changent pas l'ombre.
 */
const WALL_TOLERANCE = 1;

/**
 * Segments qui arrêtent la lumière. Une fenêtre (mur invisible) la laisse passer ; `blocking` ne
 * compte pas, il dit seulement si les pions passent.
 */
export function wallSegments(walls: WallLike[]): WallSegment[] {
  return walls.filter((wall) => wall.visible).flatMap((wall) => segmentsOf(wall));
}

/**
 * Segments pour le son : les murs, et les fenêtres (murs invisibles) marquées `window`, qui
 * l'assourdissent un peu sans l'arrêter. Une porte ouverte n'y est pas : le son passe.
 */
export function soundSegments(walls: WallLike[]): WallSegment[] {
  return walls.flatMap((wall) => segmentsOf(wall).map((segment) => (wall.visible ? segment : { ...segment, window: true })));
}

function segmentsOf(wall: WallLike): WallSegment[] {
  const segments: WallSegment[] = [];
  const points = simplifyStroke(
    wall.points.map((point) => toMap(point, wall)),
    WALL_TOLERANCE,
  );
  for (let i = 1; i < points.length; i++) {
    const segment = { ax: tenth(points[i - 1].x), ay: tenth(points[i - 1].y), bx: tenth(points[i].x), by: tenth(points[i].y), oneSided: !wall.doubleSided };
    if (segment.ax !== segment.bx || segment.ay !== segment.by) segments.push(segment);
  }
  return segments;
}

/** Deux listes de segments qui donnent le même shader. */
export const sameSegments = (a: WallSegment[], b: WallSegment[]) => a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

function distanceToSegment(point: Point, segment: WallSegment) {
  const ex = segment.bx - segment.ax;
  const ey = segment.by - segment.ay;
  const along = Math.min(1, Math.max(0, ((point.x - segment.ax) * ex + (point.y - segment.ay) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(point.x - segment.ax - ex * along, point.y - segment.ay - ey * along);
}

/** Une lumière arrêtée par les murs : son centre, et sa portée depuis lui. */
export interface WallSource {
  x: number;
  y: number;
  reach: number;
}

/**
 * Murs que teste chaque lumière, `pairs` paires lumière × mur au plus en tout. Tant qu'elles
 * tiennent, toutes testent tous les murs, la même liste : une lumière qui bouge ne change rien.
 * Au-delà, chacune ne garde que les murs à sa portée, les plus proches d'abord ; celles qui en ont
 * peu laissent leur part aux autres. `cut` : des murs à portée d'une lumière sont laissés de côté.
 */
export function wallsPerSource(segments: WallSegment[], sources: WallSource[], pairs: number) {
  if (sources.length * segments.length <= pairs) return { lists: sources.map(() => segments), cut: false };
  const nearby = sources.map((source) => {
    return segments
      .map((segment) => ({ segment, distance: distanceToSegment(source, segment) }))
      .filter(({ distance }) => distance <= source.reach)
      .sort((a, b) => a.distance - b.distance)
      .map(({ segment }) => segment);
  });
  const lists: WallSegment[][] = [];
  let left = pairs;
  const fewestFirst = nearby.map((_, i) => i).sort((a, b) => nearby[a].length - nearby[b].length);
  fewestFirst.forEach((i, rank) => {
    lists[i] = nearby[i].slice(0, Math.floor(left / (fewestFirst.length - rank)));
    left -= lists[i].length;
  });
  return { lists, cut: lists.some((list, i) => list.length < nearby[i].length) };
}
