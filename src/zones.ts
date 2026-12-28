// Zones peintes par le MJ : un nom, un fondu et des formes (pinceau, rectangle, cercle, polygone,
// gomme). Le fondu vaut pour toute la zone, ou chaque trait garde le sien.
// Stockées à part de l'état des réglages (clé ZONES_KEY) : elles ne changent que quand le MJ
// peint, alors que les réglages changent à chaque mouvement de curseur.
// Ce fichier ne dépend pas d'Owlbear.

import { HARD_LIMITS, type Limits } from "./limits";
import { simplifyStroke, type Stroke } from "./render/mask";
import { PLUGIN_ID } from "./state";
import { shortId } from "./compact";

export const ZONES_KEY = `${PLUGIN_ID}/zones`;
export const ZONES_VERSION = 1;
export const MAX_FEATHER = 5;

/** Couleurs de surimpression, attribuées aux zones dans l'ordre. */
export const ZONE_COLORS = ["#4f9dff", "#ff8a3d", "#3ddc97", "#d36bff", "#ffd23d", "#ff5f7e", "#3dd6ff", "#a3e635"];

/**
 * Formes au format stocké, en coordonnées entières de la carte. `e: 1` : coup de gomme. `f` : fondu
 * au bord, en cases, d'une forme tracée en mode « par trait » ; il ne sert que dans ce mode.
 * Pinceau : rayon et liste de points à plat [x0, y0, x1, y1, …].
 */
export type Shape = { e?: 1; f?: number } & (
  | { t: "b"; r: number; p: number[] }
  | { t: "r"; x: number; y: number; w: number; h: number }
  | { t: "c"; x: number; y: number; r: number }
  /** Polygone fermé : au moins 3 points à plat [x0, y0, x1, y1, …] */
  | { t: "g"; p: number[] }
);

/**
 * Fondu d'une zone : le même pour toutes ses formes, ou celui de chaque trait. Passer de l'un à
 * l'autre ne perd rien : les fondus des traits restent gardés.
 */
export const FEATHER_MODES = ["zone", "shape"] as const;
export type FeatherMode = (typeof FEATHER_MODES)[number];

export interface Zone {
  id: string;
  name: string;
  featherMode: FeatherMode;
  /** Fondu au bord, en cases : celui de toute la zone, et en mode par trait celui des formes tracées avant */
  feather: number;
  color: string;
  shapes: Shape[];
}

export interface ZonesData {
  v: typeof ZONES_VERSION;
  zones: Zone[];
}

export const emptyZones = (): ZonesData => ({ v: ZONES_VERSION, zones: [] });

/**
 * Segments de rendu d'une forme : un pinceau de n points en compte n - 1 (un seul point : 1),
 * un polygone de n points en compte n (une arête par côté).
 */
export const shapeCost = (shape: Shape) =>
  shape.t === "b" ? Math.max(1, shape.p.length / 2 - 1) : shape.t === "g" ? shape.p.length / 2 : 1;
export const zoneCost = (zone: Zone) => zone.shapes.reduce((total, shape) => total + shapeCost(shape), 0);

/**
 * Segments au plus dans un shader, toutes ses zones comprises. Skia refuse un programme trop gros, et
 * la scène entière devient noire : mesuré dans Owlbear, 1 000 segments passent, 2 000 non. En qualité
 * basse, moins : ce sont surtout les petites cartes graphiques qui peinent à compiler.
 */
export const maskBudget = (low: boolean) => (low ? 400 : 1000);

/** Le trait de pinceau, sans les points qui s'écartent de moins de `coarse` fois son rayon. */
function coarser(shape: Shape, coarse: number): Shape {
  if (shape.t !== "b" || shape.p.length <= 4) return shape;
  const points = Array.from({ length: shape.p.length / 2 }, (_, i) => ({ x: shape.p[i * 2], y: shape.p[i * 2 + 1] }));
  return { ...shape, p: simplifyStroke(points, shape.r * coarse).flatMap((point) => [point.x, point.y]) };
}

/**
 * Simplification à donner à zoneStrokes pour que ces zones tiennent dans `budget` segments : 0 tant
 * qu'elles tiennent telles quelles, sinon la plus légère qui suffit.
 */
export function coarsenessFor(zones: Zone[], budget: number) {
  const steps = [0, 0.4, 0.7, 1, 1.5, 2.5];
  const cost = (coarse: number) => zones.reduce((sum, zone) => sum + zone.shapes.reduce((total, shape) => total + shapeCost(coarse ? coarser(shape, coarse) : shape), 0), 0);
  return steps.find((coarse) => cost(coarse) <= budget) ?? steps.at(-1)!;
}

/**
 * Formes prêtes pour le shader, en unités de la carte (`unit` par case). En mode par trait, chaque
 * forme porte son fondu ; sinon, ou pour une forme qui n'en a pas, le masque lui donne celui de la zone.
 * `coarse` : simplification des traits (voir coarsenessFor).
 */
export function zoneStrokes(zone: Zone, unit: number, coarse = 0): Stroke[] {
  const strokes: Stroke[] = [];
  for (const original of zone.shapes) {
    const shape = coarse ? coarser(original, coarse) : original;
    const own = zone.featherMode === "shape" && shape.f !== undefined;
    const marks = { ...(shape.e === 1 ? { erase: true } : {}), ...(own ? { feather: shape.f! * unit } : {}) };
    if (shape.t === "r") strokes.push({ k: "rect", x: shape.x, y: shape.y, w: shape.w, h: shape.h, ...marks });
    else if (shape.t === "c") strokes.push({ k: "circle", x: shape.x, y: shape.y, r: shape.r, ...marks });
    else if (shape.t === "g") strokes.push({ k: "poly", p: shape.p, ...marks });
    else if (shape.p.length <= 2) strokes.push({ k: "circle", x: shape.p[0], y: shape.p[1], r: shape.r, ...marks });
    else {
      for (let i = 2; i < shape.p.length; i += 2) {
        strokes.push({ k: "line", x1: shape.p[i - 2], y1: shape.p[i - 1], x2: shape.p[i], y2: shape.p[i + 1], r: shape.r, ...marks });
      }
    }
  }
  return strokes;
}

/** Cadre de ce qui est peint dans la zone (sans les coups de gomme), ou rien si elle est vide. */
export function zoneBounds(zone: Zone): { min: { x: number; y: number }; max: { x: number; y: number } } | undefined {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const take = (x: number, y: number, r = 0) => {
    x0 = Math.min(x0, x - r);
    y0 = Math.min(y0, y - r);
    x1 = Math.max(x1, x + r);
    y1 = Math.max(y1, y + r);
  };
  for (const shape of zone.shapes) {
    if (shape.e === 1) continue;
    if (shape.t === "r") {
      take(shape.x, shape.y);
      take(shape.x + shape.w, shape.y + shape.h);
    } else if (shape.t === "c") take(shape.x, shape.y, shape.r);
    else for (let i = 0; i < shape.p.length; i += 2) take(shape.p[i], shape.p[i + 1], shape.t === "b" ? shape.r : 0);
  }
  return x0 <= x1 ? { min: { x: x0, y: y0 }, max: { x: x1, y: y1 } } : undefined;
}

/**
 * Coup de pinceau prêt à stocker : simplifié (les points presque alignés disparaissent, avec une
 * tolérance proportionnelle à la taille du pinceau) et arrondi au pixel.
 */
export function brushShape(points: { x: number; y: number }[], radius: number, erase = false): Shape {
  const simple = simplifyStroke(points, Math.max(1, radius * 0.25));
  return {
    t: "b",
    r: Math.max(1, Math.round(radius)),
    p: simple.flatMap((point) => [Math.round(point.x), Math.round(point.y)]),
    ...(erase ? { e: 1 as const } : {}),
  };
}

/** Forme tracée prête pour sa zone : en mode par trait, elle garde le fondu de l'outil (en cases). */
export const withStrokeFeather = (zone: Zone, shape: Shape, feather: number): Shape =>
  zone.featherMode === "shape" ? { ...shape, f: feather } : shape;

export class ZoneFullError extends Error {}
export class TooManyZonesError extends Error {}

/** Ajoute une forme si la zone a encore la place dans la limite de la salle ; sinon ZoneFullError. */
export function addShape(zone: Zone, shape: Shape, limits: Limits) {
  if (zoneCost(zone) + shapeCost(shape) > limits.shapes) throw new ZoneFullError();
  zone.shapes.push(shape);
}

/** Ajoute une zone si la scène en a encore la place ; sinon TooManyZonesError. */
export function addZone(data: ZonesData, zone: Zone, limits: Limits) {
  if (data.zones.length >= limits.zones) throw new TooManyZonesError();
  data.zones.push(zone);
}

/**
 * Remet les formes d'une zone telles qu'un geste les a laissées. `created` : le geste a créé la
 * zone. Annuler ce geste la retire alors (si `removable`), et le rétablir la recrée si elle n'est
 * plus là. Renvoie false si la zone a disparu entre-temps et que rien n'a été fait.
 */
export function restoreShapes(data: ZonesData, zone: Zone, shapes: Shape[], { created = false, removable = false } = {}) {
  const target = data.zones.find((candidate) => candidate.id === zone.id);
  if (!target) {
    if (!created || !shapes.length) return false;
    data.zones.push({ ...structuredClone(zone), shapes: structuredClone(shapes) });
    return true;
  }
  if (created && removable && !shapes.length) data.zones = data.zones.filter((candidate) => candidate !== target);
  else target.shapes = structuredClone(shapes);
  return true;
}

export function newZone(name: string, existing: Zone[], id: string = shortId()): Zone {
  const used = new Set(existing.map((zone) => zone.color));
  const color = ZONE_COLORS.find((candidate) => !used.has(candidate)) ?? ZONE_COLORS[existing.length % ZONE_COLORS.length];
  return { id, name, featherMode: "zone", feather: 1, color, shapes: [] };
}

// --- Lecture prudente -------------------------------------------------------------------

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === "object" && value !== null;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

export function parseShape(value: unknown): Shape | null {
  if (!isObject(value)) return null;
  const erase = { ...(value.e === 1 ? { e: 1 as const } : {}), ...(isNumber(value.f) ? { f: Math.min(MAX_FEATHER, Math.max(0, value.f)) } : {}) };
  if (value.t === "b" && isNumber(value.r) && value.r > 0 && Array.isArray(value.p) && value.p.length >= 2 && value.p.length % 2 === 0 && value.p.every(isNumber)) {
    return { t: "b", r: value.r, p: value.p as number[], ...erase };
  }
  if (value.t === "r" && [value.x, value.y, value.w, value.h].every(isNumber)) {
    return { t: "r", x: value.x as number, y: value.y as number, w: value.w as number, h: value.h as number, ...erase };
  }
  if (value.t === "g" && Array.isArray(value.p) && value.p.length >= 6 && value.p.length % 2 === 0 && value.p.every(isNumber)) {
    return { t: "g", p: value.p as number[], ...erase };
  }
  if (value.t === "c" && [value.x, value.y, value.r].every(isNumber) && (value.r as number) > 0) {
    return { t: "c", x: value.x as number, y: value.y as number, r: value.r as number, ...erase };
  }
  return null;
}

/**
 * Zones valides : formes inconnues ignorées. Seules les bornes maximales des réglages coupent :
 * des zones faites avec une limite plus haute restent lisibles si le MJ la baisse ensuite.
 */
export function parseZones(value: unknown): ZonesData {
  const data = emptyZones();
  if (!isObject(value) || value.v !== ZONES_VERSION || !Array.isArray(value.zones)) return data;
  const ids = new Set<string>();
  for (const raw of value.zones) {
    if (data.zones.length >= HARD_LIMITS.zones) break;
    if (!isObject(raw) || typeof raw.id !== "string" || !raw.id || raw.id === "scene" || ids.has(raw.id)) continue;
    ids.add(raw.id);
    const zone: Zone = {
      id: raw.id,
      name: typeof raw.name === "string" ? raw.name.slice(0, 40) : "",
      featherMode: raw.featherMode === "shape" ? "shape" : "zone",
      feather: isNumber(raw.feather) ? Math.min(MAX_FEATHER, Math.max(0, raw.feather)) : 1,
      color: isColor(raw.color) ? raw.color.toLowerCase() : ZONE_COLORS[data.zones.length % ZONE_COLORS.length],
      shapes: [],
    };
    for (const shape of Array.isArray(raw.shapes) ? raw.shapes : []) {
      const parsed = parseShape(shape);
      if (!parsed || zoneCost(zone) + shapeCost(parsed) > HARD_LIMITS.shapes) continue;
      zone.shapes.push(parsed);
    }
    data.zones.push(zone);
  }
  return data;
}

