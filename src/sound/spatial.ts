// Son dans l'espace : ce qu'on entend d'une source posée sur la carte, selon la distance et les murs
// entre elle et l'auditeur (son pion, ou le centre de la vue). Fichier sans Owlbear ni Web Audio.
//
// Le son va tout droit, assourdi par chaque mur traversé, ou contourne les murs par les ouvertures
// (une porte ouverte, le bout d'un mur, le coin d'un couloir) : on garde le plus audible des deux.
// Une fenêtre (mur invisible) l'assourdit un peu sans l'arrêter.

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
/** Chaque fenêtre traversée : un demi-mur. */
const WINDOW_GAIN = 0.7;
const WINDOW_LOWPASS = 0.5;
/** Chaque coin contourné : un peu moins fort, un peu plus sourd (le son qui tourne perd ses aigus). */
const BEND_GAIN = 0.85;
const BEND_LOWPASS = 0.6;
/** Pas plus de coins comptés sur un chemin. */
const MAX_BENDS = 4;
/** Les coins sont décalés de si peu (unités de la carte) hors du mur, pour ne pas passer à travers une jointure. */
const NUDGE = 3;
/**
 * Directions des quatre décalages d'un coin. Jamais deux opposées : la ligne entre deux décalages
 * passerait pile par la jointure de deux murs, et le son fuirait par l'angle d'une pièce.
 */
const NUDGE_ANGLES = [20, 115, 205, 290].map((degrees) => (degrees * Math.PI) / 180);
/** Coins gardés autour d'une source : assez pour une maison, sans alourdir le calcul. */
const MAX_CORNERS = 160;

const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** Les segments [p, q] et [a, b] se coupent-ils ? */
function crosses(p: Point, q: Point, a: Point, b: Point) {
  const d1 = cross(a, b, p), d2 = cross(a, b, q), d3 = cross(p, q, a), d4 = cross(p, q, b);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

const crossesWall = (from: Point, to: Point, wall: WallSegment) => crosses(from, to, { x: wall.ax, y: wall.ay }, { x: wall.bx, y: wall.by });

/** Murs entre l'auditeur et la source. Le son passe les deux faces d'un mur à sens unique. */
export const wallsBetween = (from: Point, to: Point, walls: WallSegment[]) => walls.filter((wall) => crossesWall(from, to, wall)).length;

const distanceToWall = (point: Point, wall: WallSegment) => {
  const ex = wall.bx - wall.ax, ey = wall.by - wall.ay;
  const along = Math.min(1, Math.max(0, ((point.x - wall.ax) * ex + (point.y - wall.ay) * ey) / Math.max(ex * ex + ey * ey, 1e-9)));
  return Math.hypot(point.x - wall.ax - ex * along, point.y - wall.ay - ey * along);
};

/** Chemin trouvé autour des murs : sa longueur, ses coins, d'où il arrive, et les fenêtres passées. */
export interface Route {
  length: number;
  bends: number;
  /** Premier point du chemin vu de l'auditeur : le son semble venir de là (la porte). */
  first: Point;
  windows: number;
  /** Tout le chemin, de l'auditeur à la source (pour le voir, en mode trajet du MJ) */
  points: Point[];
}

/**
 * Chemins autour des murs vers une source : calculés une fois pour une source à cet endroit et ces
 * murs (la distance de chaque coin jusqu'à la source), puis chaque position de l'auditeur ne coûte
 * qu'un regard vers les coins.
 */
export class Paths {
  private readonly walls: WallSegment[];
  private readonly windows: WallSegment[];
  private readonly nodes: Point[] = [];
  /** Coin d'origine de chaque point (les quatre décalages d'un même coin comptent pour un) */
  private readonly corner: number[] = [];
  /** Distance du point jusqu'à la source en contournant les murs, et point suivant (-1 : la source) */
  private readonly dist: number[] = [];
  private readonly next: number[] = [];

  constructor(private readonly source: Point, private readonly radius: number, segments: WallSegment[]) {
    // Seuls comptent les murs à portée : un chemin plus long que le rayon ne s'entend plus.
    const near = segments.filter((wall) => distanceToWall(source, wall) < radius);
    this.walls = near.filter((wall) => !wall.window);
    this.windows = near.filter((wall) => wall.window);
    const corners = new Map<string, Point>();
    for (const wall of this.walls) {
      for (const point of [{ x: wall.ax, y: wall.ay }, { x: wall.bx, y: wall.by }]) corners.set(`${point.x},${point.y}`, point);
    }
    const candidates = [...corners.values()]
      .map((point) => ({ point, away: Math.hypot(point.x - source.x, point.y - source.y) }))
      .filter(({ away }) => away < radius)
      .sort((a, b) => a.away - b.away)
      .slice(0, MAX_CORNERS);
    candidates.forEach(({ point }, index) => {
      for (const angle of NUDGE_ANGLES) {
        this.nodes.push({ x: point.x + Math.cos(angle) * NUDGE, y: point.y + Math.sin(angle) * NUDGE });
        this.corner.push(index);
      }
    });
    this.spread();
  }

  private clear(from: Point, to: Point) {
    return !this.walls.some((wall) => crossesWall(from, to, wall));
  }

  /** Dijkstra depuis la source : chaque point garde sa distance à elle et le point suivant. */
  private spread() {
    const count = this.nodes.length;
    const done = new Array<boolean>(count).fill(false);
    for (let i = 0; i < count; i++) {
      const node = this.nodes[i];
      this.dist[i] = this.clear(node, this.source) ? Math.hypot(node.x - this.source.x, node.y - this.source.y) : Infinity;
      this.next[i] = -1;
    }
    for (;;) {
      let best = -1;
      for (let i = 0; i < count; i++) if (!done[i] && this.dist[i] < this.radius && (best < 0 || this.dist[i] < this.dist[best])) best = i;
      if (best < 0) return;
      done[best] = true;
      const from = this.nodes[best];
      for (let i = 0; i < count; i++) {
        if (done[i]) continue;
        const total = this.dist[best] + Math.hypot(this.nodes[i].x - from.x, this.nodes[i].y - from.y);
        if (total >= this.dist[i] || total >= this.radius || !this.clear(this.nodes[i], from)) continue;
        this.dist[i] = total;
        this.next[i] = best;
      }
    }
  }

  /** Le plus court chemin de l'auditeur à la source par les coins, s'il tient dans le rayon. */
  route(listener: Point): Route | null {
    const order = this.nodes
      .map((node, i) => ({ i, total: Math.hypot(node.x - listener.x, node.y - listener.y) + this.dist[i] }))
      .filter(({ total }) => total < this.radius)
      .sort((a, b) => a.total - b.total);
    for (const { i, total } of order) {
      if (!this.clear(listener, this.nodes[i])) continue;
      let bends = 1;
      let windows = wallsBetween(listener, this.nodes[i], this.windows);
      const points = [listener, this.nodes[i]];
      for (let at = i; ; at = this.next[at]) {
        const after = this.next[at];
        const to = after < 0 ? this.source : this.nodes[after];
        windows += wallsBetween(this.nodes[at], to, this.windows);
        points.push(to);
        if (after < 0) break;
        if (this.corner[after] !== this.corner[at]) bends++;
      }
      return { length: total, bends, first: this.nodes[i], windows, points };
    }
    return null;
  }
}

/** Volume à cette part du rayon (0 tout près, 1 au bord), sans mur : le plus qu'on puisse entendre de là. */
export const falloff = (t: number) => (t >= 1 ? 0 : (1 - Math.max(0, (t - NEAR) / (1 - NEAR))) ** 2);

/** Ce qu'on entend à cette part du rayon, d'où vient le son (dx), après ces pertes. */
function heard(t: number, dx: number, radius: number, gainLoss: number, lowpassLoss: number): Hearing {
  if (t >= 1) return { gain: 0, lowpass: 20000, pan: 0 };
  const far = Math.max(0, (t - NEAR) / (1 - NEAR));
  const lowpass = Math.max(250, (1200 + 18800 * (1 - far) ** 2) * lowpassLoss);
  // Plus la source est proche, plus elle peut venir d'un côté ; tout près, elle est partout.
  const pan = Math.max(-1, Math.min(1, dx / (radius * 0.5))) * 0.7 * Math.min(1, t / NEAR);
  return { gain: (1 - far) ** 2 * gainLoss, lowpass, pan };
}

/**
 * Ce qu'on entend d'une source de rayon `radius` (unités de la carte), depuis `listener`. `paths` :
 * les chemins autour des murs vers cette source (sans eux, le son ne va que tout droit).
 */
export const hearing = (listener: Point, source: Point, radius: number, walls: WallSegment[], paths?: Paths): Hearing =>
  trace(listener, source, radius, walls, paths).hearing;

/**
 * Comment le son arrive : tout droit sans obstacle, par un détour, à travers un ou des murs, ou
 * pas du tout (hors de portée).
 */
export type TraceKind = "clear" | "around" | "wall" | "silent";

/** Ce qu'on entend, et par où : le trajet retenu, de l'auditeur à la source. */
export function trace(listener: Point, source: Point, radius: number, walls: WallSegment[], paths?: Paths): { hearing: Hearing; points: Point[]; kind: TraceKind } {
  const r = Math.max(1, radius);
  const dx = source.x - listener.x, dy = source.y - listener.y;
  const blocked = Math.min(3, wallsBetween(listener, source, walls.filter((wall) => !wall.window)));
  const panes = Math.min(3, wallsBetween(listener, source, walls.filter((wall) => wall.window)));
  const direct = heard(Math.hypot(dx, dy) / r, dx, r, WALL_GAIN ** blocked * WINDOW_GAIN ** panes, WALL_LOWPASS ** blocked * WINDOW_LOWPASS ** panes);
  const straight = { hearing: direct, points: [listener, source], kind: (direct.gain <= 0 ? "silent" : blocked ? "wall" : "clear") as TraceKind };
  if (!blocked || !paths) return straight;
  const route = paths.route(listener);
  if (!route) return straight;
  const bends = Math.min(MAX_BENDS, route.bends), windows = Math.min(3, route.windows);
  const around = heard(route.length / r, route.first.x - listener.x, r, BEND_GAIN ** bends * WINDOW_GAIN ** windows, BEND_LOWPASS ** bends * WINDOW_LOWPASS ** windows);
  return around.gain > direct.gain ? { hearing: around, points: route.points, kind: "around" } : straight;
}
