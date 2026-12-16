// Ce qu'on entend depuis un point de la carte : les ambiances et la météo de la scène partout, celles
// d'une zone peinte quand on y est (abonnés), et l'ambiance de la scène qui s'efface dans une zone
// qui la couvre. Fichier sans Owlbear ni Web Audio.

import { SCENE_ZONE, type WeatherEffect } from "../state";
import { zonePresence, type ZonesData } from "../zones";
import type { AmbienceSound } from "./state";

type Point = { x: number; y: number };

/** Dans une zone qui couvre la scène, la météo de la scène s'entend encore, comme de l'intérieur. */
export const COVERED_WEATHER = 0.3;

export interface Heard {
  /** Part de chaque ambiance entendue ici, 0 à 1 (identifiant de l'ambiance) */
  ambiences: Map<string, number>;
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
}

/** Une ambiance ou une météo de cette zone peut-elle s'entendre ? (zone qui existe, et abonné) */
export const zoneHeard = (hearer: Pick<Hearer, "zones" | "premium">, zone: string) =>
  zone === SCENE_ZONE || (hearer.premium && hearer.zones.zones.some((candidate) => candidate.id === zone));

/** Le son fait-il appel aux zones ? Alors il faut suivre le point d'écoute. */
export const usesZones = (hearer: Hearer) =>
  [...hearer.ambiences.map((ambience) => ambience.zone), ...hearer.weather.map((effect) => effect.zone)].some(
    (zone) => zone !== SCENE_ZONE && zoneHeard(hearer, zone),
  );

export function heardAt(hearer: Hearer, point: Point): Heard {
  const presence = new Map<string, number>();
  const at = (zone: string) => {
    if (zone === SCENE_ZONE) return 1;
    let value = presence.get(zone);
    if (value === undefined) {
      const found = hearer.premium ? hearer.zones.zones.find((candidate) => candidate.id === zone) : undefined;
      value = found ? zonePresence(found, hearer.unit, point) : 0;
      presence.set(zone, value);
    }
    return value;
  };
  // La scène s'efface autant qu'on est dans la zone qui la couvre le plus.
  let cover = 0;
  for (const ambience of hearer.ambiences) if (ambience.zone !== SCENE_ZONE && ambience.cover) cover = Math.max(cover, at(ambience.zone));
  const ambiences = new Map(hearer.ambiences.map((ambience) => [ambience.id, ambience.zone === SCENE_ZONE ? 1 - cover : at(ambience.zone)]));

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
  return { ambiences, weather, lightning };
}
