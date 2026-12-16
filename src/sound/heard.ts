// Ce qu'on entend depuis un point de la carte : les ambiances et la météo de la scène partout, celles
// d'une zone peinte quand on y est (abonnés), et l'ambiance de la scène qui s'efface dans une zone
// qui la couvre. Une ambiance de zone déborde aussi de quelques cases, comme un son posé : assourdie
// par les murs, plus claire par une porte ouverte (voir spatial.ts). Fichier sans Owlbear ni Web Audio.

import { SCENE_ZONE, type WeatherEffect } from "../state";
import type { WallSegment } from "../walls";
import { maskAt } from "../render/mask";
import { zonePresence, zoneStrokes, type Zone, type ZonesData } from "../zones";
import { Paths, falloff, trace, type TraceKind } from "./spatial";
import type { AmbienceSound } from "./state";

type Point = { x: number; y: number };

/** Dans une zone qui couvre la scène, la météo de la scène s'entend encore, comme de l'intérieur. */
export const COVERED_WEATHER = 0.3;

/** Comment une ambiance de zone arrive jusqu'ici (pour le mode trajet du MJ). */
export interface ZoneTrace {
  /** De l'endroit d'où vient le son (dans la zone) jusqu'au point d'écoute ; un seul point : on est dedans. */
  points: Point[];
  kind: TraceKind;
}

export interface Heard {
  /** Part de chaque ambiance entendue ici, 0 à 1 (identifiant de l'ambiance) */
  ambiences: Map<string, number>;
  /** Par où arrive chaque ambiance de zone entendue */
  traces: Map<string, ZoneTrace>;
  /** Météo entendue : l'intensité de l'effet le plus audible de chaque type, et sa part ici */
  weather: Record<string, { intensity: number; presence: number }>;
  /** Fréquence d'éclairs la plus forte parmi la météo qu'on peut entendre */
  lightning: number;
}

export interface Hearer {
  /** Ambiances qui jouent (allumées, son en marche) */
  ambiences: AmbienceSound[];
  /** Effets de météo affichés, ou rien si leurs sons sont coupés */
  weather: WeatherEffect[];
  zones: ZonesData;
  /** Les zones ne s'entendent que pour les abonnés : sans abonnement, elles restent muettes. */
  premium: boolean;
  /** Taille d'une case, en unités de la carte */
  unit: number;
  /** Murs (et fenêtres) qui assourdissent ce qui déborde d'une zone */
  walls?: WallSegment[];
}

/** Une ambiance ou une météo de cette zone peut-elle s'entendre ? (zone qui existe, et abonné) */
export const zoneHeard = (hearer: Pick<Hearer, "zones" | "premium">, zone: string) =>
  zone === SCENE_ZONE || (hearer.premium && hearer.zones.zones.some((candidate) => candidate.id === zone));

/** Le son fait-il appel aux zones ? Alors il faut suivre le point d'écoute. */
export const usesZones = (hearer: Hearer) =>
  [...hearer.ambiences.map((ambience) => ambience.zone), ...hearer.weather.map((effect) => effect.zone)].some(
    (zone) => zone !== SCENE_ZONE && zoneHeard(hearer, zone),
  );

/** Points de la zone essayés autour de l'auditeur, au plus : une grille d'une demi-case environ. */
const SPILL_STEPS = 24;

/**
 * Chemins autour des murs depuis l'auditeur, gardés tant qu'il ne bouge pas : le son qui déborde
 * part de la zone et va jusqu'à lui (le même trajet dans l'autre sens).
 */
let around: { key: string; walls: WallSegment[]; paths: Paths } | undefined;

function pathsFrom(listener: Point, reach: number, walls: WallSegment[]) {
  const key = `${Math.round(listener.x)},${Math.round(listener.y)},${Math.round(reach)}`;
  if (around?.key !== key || around.walls !== walls) around = { key, walls, paths: new Paths(listener, reach, walls) };
  return around.paths;
}

/**
 * Ce qui déborde d'une zone jusqu'à l'auditeur, dehors : le plus audible des points de la zone à
 * portée (`reach`, unités de la carte), selon la distance, les murs et les portes.
 */
function spillOf(zone: Zone, unit: number, listener: Point, reach: number, walls: WallSegment[]): { gain: number; trace?: ZoneTrace } {
  if (reach <= 0) return { gain: 0 };
  // La forme de la zone, préparée une fois pour tous les points essayés.
  const strokes = zoneStrokes(zone, unit);
  const step = Math.max(unit * 0.5, (reach * 2) / SPILL_STEPS);
  // Grille un peu décalée : un point posé pile sur la ligne d'un mur passerait au travers.
  const shift = step * 0.371;
  const candidates: { point: Point; away: number }[] = [];
  for (let x = listener.x - reach + shift; x <= listener.x + reach; x += step) {
    for (let y = listener.y - reach + shift; y <= listener.y + reach; y += step) {
      const away = Math.hypot(x - listener.x, y - listener.y);
      if (away < reach && maskAt(strokes, zone.feather * unit, { x, y }, unit) >= 0.5) candidates.push({ point: { x, y }, away });
    }
  }
  if (!candidates.length) return { gain: 0 };
  const paths = walls.length ? pathsFrom(listener, reach, walls) : undefined;
  candidates.sort((a, b) => a.away - b.away);
  let best = { gain: 0 } as { gain: number; trace?: ZoneTrace };
  for (const { point, away } of candidates) {
    // Plus loin, rien ne peut s'entendre mieux que le meilleur déjà trouvé.
    if (falloff(away / reach) <= best.gain) break;
    const heard = trace(point, listener, reach, walls, paths);
    if (heard.hearing.gain > best.gain) best = { gain: heard.hearing.gain, trace: { points: [...heard.points].reverse(), kind: heard.kind } };
  }
  return best;
}

export function heardAt(hearer: Hearer, point: Point): Heard {
  const inside = new Map<string, number>();
  const at = (zone: string) => {
    if (zone === SCENE_ZONE) return 1;
    let value = inside.get(zone);
    if (value === undefined) {
      const found = hearer.premium ? hearer.zones.zones.find((candidate) => candidate.id === zone) : undefined;
      value = found ? zonePresence(found, hearer.unit, point) : 0;
      inside.set(zone, value);
    }
    return value;
  };
  // La scène s'efface autant qu'on est dans la zone qui la couvre le plus (ce qui déborde ne compte pas).
  let cover = 0;
  for (const ambience of hearer.ambiences) if (ambience.zone !== SCENE_ZONE && ambience.cover) cover = Math.max(cover, at(ambience.zone));
  const ambiences = new Map<string, number>();
  const traces = new Map<string, ZoneTrace>();
  for (const ambience of hearer.ambiences) {
    if (ambience.zone === SCENE_ZONE) {
      ambiences.set(ambience.id, 1 - cover);
      continue;
    }
    const share = at(ambience.zone);
    const zone = hearer.premium ? hearer.zones.zones.find((candidate) => candidate.id === ambience.zone) : undefined;
    // Dedans, à plein ; dehors, ce qui déborde, s'il porte plus loin que le fondu du bord.
    const spill = zone && share < 1 ? spillOf(zone, hearer.unit, point, ambience.spill * hearer.unit, hearer.walls ?? []) : { gain: 0 };
    ambiences.set(ambience.id, Math.max(share, spill.gain));
    if (spill.trace && spill.gain > share) traces.set(ambience.id, spill.trace);
    else if (share > 0) traces.set(ambience.id, { points: [point], kind: "clear" });
  }

  const weather: Heard["weather"] = {};
  let lightning = 0;
  for (const effect of hearer.weather) {
    if (!zoneHeard(hearer, effect.zone)) continue;
    const share = effect.zone === SCENE_ZONE ? 1 - (1 - COVERED_WEATHER) * cover : at(effect.zone);
    // L'effet le plus audible de chaque météo l'emporte (même loin : le fond reste chargé, muet).
    const best = weather[effect.kind];
    const loudness = (entry: { intensity: number; presence: number }) => entry.presence * (0.6 + 0.4 * entry.intensity);
    const entry = { intensity: effect.intensity, presence: share };
    if (!best || loudness(entry) > loudness(best) || (loudness(entry) === loudness(best) && entry.intensity > best.intensity)) weather[effect.kind] = entry;
    lightning = Math.max(lightning, effect.options.lightning ?? 0);
  }
  return { ambiences, traces, weather, lightning };
}
