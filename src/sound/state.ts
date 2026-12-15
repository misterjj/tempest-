// État du son de la scène, sous sa propre clé : les ambiances sonores lancées par le MJ et leurs
// réglages. Chaque client le lit et joue le son chez lui ; seul cet état circule sur le réseau.
// Fichier sans Owlbear ni Web Audio.

import { shortId } from "../compact";
import { PLUGIN_ID } from "../state";
import { defaultValues, setById } from "./sets";

export const SOUND_KEY = `${PLUGIN_ID}/sons`;
export const SOUND_VERSION = 1;

export interface AmbienceSound {
  id: string;
  /** Ambiance de la bibliothèque (sets.ts) */
  set: string;
  /** L'œil de la carte : coupée sans être retirée */
  enabled: boolean;
  /** Volume de l'ambiance dans le mélange, 0 à 1,5 */
  mix: number;
  /** Position de chaque curseur, 0 à 1 */
  values: Record<string, number>;
}

export interface SoundState {
  v: typeof SOUND_VERSION;
  /** « Son pour tous » : coupé, plus rien ne joue chez personne, les réglages restent. */
  on: boolean;
  /** Volume général du MJ, 0 à 1,5 (chaque joueur a en plus le sien) */
  volume: number;
  /** Sons de la météo : la pluie, le vent… de la scène s'entendent, et les éclairs tonnent. */
  weather: boolean;
  /** Volume des sons de la météo, 0 à 1,5 */
  weatherVolume: number;
  ambiences: AmbienceSound[];
}

// Sons de la météo coupés au départ : une mise à jour ne doit pas faire parler les tables en cours.
export const emptySound = (): SoundState => ({ v: SOUND_VERSION, on: true, volume: 0.8, weather: false, weatherVolume: 0.8, ambiences: [] });

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const num = (value: unknown, fallback: number, min = 0, max = 1) => (typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : fallback);

export function newAmbience(set: string): AmbienceSound {
  const def = setById(set);
  return { id: shortId(), set, enabled: true, mix: 0.8, values: def ? defaultValues(def) : {} };
}

/** Lecture tolérante : ce qui manque prend sa valeur de départ, une ambiance inconnue est oubliée. */
export function parseSound(raw: unknown): SoundState {
  const data = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof SoundState, unknown>>;
  const ambiences: AmbienceSound[] = [];
  for (const item of Array.isArray(data.ambiences) ? data.ambiences : []) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Partial<Record<keyof AmbienceSound, unknown>>;
    const def = typeof entry.set === "string" ? setById(entry.set) : undefined;
    if (!def) continue;
    const saved = (entry.values && typeof entry.values === "object" ? entry.values : {}) as Record<string, unknown>;
    const values = Object.fromEntries(Object.entries(defaultValues(def)).map(([key, value]) => [key, num(saved[key], value)]));
    ambiences.push({ id: typeof entry.id === "string" && entry.id ? entry.id : shortId(), set: def.id, enabled: entry.enabled !== false, mix: num(entry.mix, 0.8, 0, 1.5), values });
  }
  return {
    v: SOUND_VERSION,
    on: data.on !== false,
    volume: num(data.volume, 0.8, 0, 1.5),
    weather: data.weather === true,
    weatherVolume: num(data.weatherVolume, 0.8, 0, 1.5),
    ambiences,
  };
}
