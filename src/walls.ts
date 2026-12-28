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
  const segments: WallSegment[] = [];
  for (const wall of walls) {
    if (!wall.visible) continue;
    const points = simplifyStroke(
      wall.points.map((point) => toMap(point, wall)),
      WALL_TOLERANCE,
    );
    for (let i = 1; i < points.length; i++) {
      const segment = { ax: tenth(points[i - 1].x), ay: tenth(points[i - 1].y), bx: tenth(points[i].x), by: tenth(points[i].y), oneSided: !wall.doubleSided };
      if (segment.ax !== segment.bx || segment.ay !== segment.by) segments.push(segment);
    }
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
  /** Son centre n'est connu qu'à la case près, de ce côté ; absent, il est exact. */
  cell?: number;
  /** En deçà, un mur ne l'arrête pas (voir WALL_NEAR) */
  near?: number;
}

/** Au plus, pour ne pas geler le calcul des murs vus : les plus proches de la lumière d'abord. */
const SIGHT_WALLS = 300;
const SIGHT_RAYS = 180;

/** Fraction du trajet de `from` vers `to` où il croise le segment, ou Infinity. */
function crossing(from: Point, dx: number, dy: number, segment: WallSegment) {
  const ex = segment.bx - segment.ax;
  const ey = segment.by - segment.ay;
  const cross = dx * ey - dy * ex;
  if (Math.abs(cross) < 1e-9) return Infinity;
  const ax = segment.ax - from.x;
  const ay = segment.ay - from.y;
  const along = (ax * dy - ay * dx) / cross;
  if (along < 0 || along > 1) return Infinity;
  const t = (ax * ey - ay * ex) / cross;
  return t > 0 ? t : Infinity;
}

/**
 * Parmi `segments`, ceux que la lumière atteint. Un mur entièrement dans l'ombre d'autres n'ajoute
 * rien : ils cachent déjà tout ce qu'il cacherait. Une lumière dans une pièce ne garde ainsi que les
 * murs de la pièce, et ce qu'on voit par ses portes. On vise trois points de chaque mur et tout le
 * tour, depuis neuf points de la case où se trouve la lumière.
 */
export function wallsInSight(segments: WallSegment[], source: WallSource): Set<WallSegment> {
  const seen = new Set<WallSegment>();
  const near = source.near ?? 0;
  const half = (source.cell ?? 0) / 2;
  const steps = half ? [0, -half, half] : [0];
  const rays = Array.from({ length: SIGHT_RAYS }, (_, i) => {
    const turn = (i * 2 * Math.PI) / SIGHT_RAYS;
    return [Math.cos(turn) * source.reach, Math.sin(turn) * source.reach];
  });
  for (const sx of steps)
    for (const sy of steps) {
      const from = { x: source.x + sx, y: source.y + sy };
      const blockers = segments.filter((segment) => {
        if (near && distanceToSegment(from, segment) < near) {
          seen.add(segment);
          return false;
        }
        // À sens unique, il n'arrête que la lumière venue de sa droite (y vers le bas).
        const side = (segment.bx - segment.ax) * (from.y - segment.ay) - (segment.by - segment.ay) * (from.x - segment.ax);
        return !segment.oneSided || side > 0;
      });
      const look = (dx: number, dy: number) => {
        let first = Infinity;
        let hit: WallSegment | undefined;
        for (const segment of blockers) {
          const t = crossing(from, dx, dy, segment);
          if (t < first) {
            first = t;
            hit = segment;
          }
        }
        if (hit) seen.add(hit);
      };
      for (const segment of blockers) {
        if (seen.has(segment)) continue;
        for (const at of [0.5, 0.02, 0.98]) look(segment.ax + (segment.bx - segment.ax) * at - from.x, segment.ay + (segment.by - segment.ay) * at - from.y);
      }
      for (const [dx, dy] of rays) look(dx, dy);
    }
  return seen;
}

/**
 * Murs que teste chaque lumière, `pairs` paires lumière × mur au plus en tout. Jusqu'à
 * `shared` paires, toutes testent tous les murs, la même liste : une lumière qui bouge ne change rien.
 * Au-delà, chacune ne garde que les murs qu'elle voit, les plus proches d'abord, et quelques murs
 * proches en plus, pour une lumière qu'on fait glisser hors de sa pièce. Celles qui en ont peu
 * laissent leur part aux autres. `cut` : des murs vus par une lumière sont laissés de côté.
 */
export function wallsPerSource(segments: WallSegment[], sources: WallSource[], pairs: number, shared = pairs) {
  if (sources.length * segments.length <= shared) return { lists: sources.map(() => segments), cut: false };
  const wanted = sources.map((source) => {
    const nearby = segments
      .map((segment) => ({ segment, distance: distanceToSegment(source, segment) }))
      .filter(({ distance }) => distance <= source.reach)
      .sort((a, b) => a.distance - b.distance)
      .map(({ segment }) => segment);
    const sight = wallsInSight(nearby.slice(0, SIGHT_WALLS), source);
    const seen = nearby.filter((segment) => sight.has(segment));
    const spare = nearby.filter((segment) => !sight.has(segment)).slice(0, 8 + Math.floor(seen.length / 4));
    return { seen: seen.length, list: [...seen, ...spare] };
  });
  const lists: WallSegment[][] = [];
  let left = pairs;
  const fewestFirst = wanted.map((_, i) => i).sort((a, b) => wanted[a].list.length - wanted[b].list.length);
  fewestFirst.forEach((i, rank) => {
    lists[i] = wanted[i].list.slice(0, Math.floor(left / (fewestFirst.length - rank)));
    left -= lists[i].length;
  });
  return { lists, cut: lists.some((list, i) => list.length < wanted[i].seen) };
}
