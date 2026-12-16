// Son dans l'espace : ce qu'on entend d'une source posée sur la carte, selon la distance et les murs
// entre elle et l'auditeur (son pion, ou le centre de la vue). Fichier sans Owlbear ni Web Audio.

import type { WallSegment } from "../walls";

type Point = { x: number; y: number };

export interface Hearing {
  /** Volume, 0 à 1 */
  gain: number;
  /** Coupure des aigus, en Hz : le son s'assourdit avec la distance et derrière un mur */
  lowpass: number;
  /** Place gauche-droite, -1 à 1 */
  pan: number;
}

/** Jusqu'à cette part du rayon, la source s'entend à plein. */
const NEAR = 0.15;
/** Chaque mur traversé : -8 dB, et des aigus coupés. */
const WALL_GAIN = 0.4;
const WALL_LOWPASS = 0.25;

const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Les segments [p, q] et [a, b] se coupent-ils ? */
function crosses(p: Point, q: Point, a: Point, b: Point) {
  const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Murs entre l'auditeur et la source. Le son passe les deux faces d'un mur à sens unique. */
export const wallsBetween = (from: Point, to: Point, walls: WallSegment[]) =>
  walls.filter((wall) => crosses(from, to, { x: wall.ax, y: wall.ay }, { x: wall.bx, y: wall.by })).length;

/** Ce qu'on entend d'une source de rayon `radius` (unités de la carte), depuis `listener`. */
export function hearing(listener: Point, source: Point, radius: number, walls: WallSegment[]): Hearing {
  const dx = source.x - listener.x, dy = source.y - listener.y;
  const t = Math.hypot(dx, dy) / Math.max(1, radius);
  if (t >= 1) return { gain: 0, lowpass: 20000, pan: 0 };
  const far = Math.max(0, (t - NEAR) / (1 - NEAR));
  let gain = (1 - far) ** 2;
  let lowpass = 1200 + 18800 * (1 - far) ** 2;
  const blocked = wallsBetween(listener, source, walls);
  if (blocked) {
    gain *= WALL_GAIN ** Math.min(blocked, 3);
    lowpass = Math.max(250, lowpass * WALL_LOWPASS ** Math.min(blocked, 3));
  }
  // Plus la source est proche, plus elle peut venir d'un côté ; tout près, elle est partout.
  const pan = Math.max(-1, Math.min(1, dx / (radius * 0.5))) * 0.7 * Math.min(1, t / NEAR);
  return { gain, lowpass, pan };
}
