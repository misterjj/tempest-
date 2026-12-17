// État du son de la scène, sous sa propre clé : les ambiances sonores lancées par le MJ et leurs
// réglages. Chaque client le lit et joue le son chez lui ; seul cet état circule sur le réseau.
// Fichier sans Owlbear ni Web Audio.

import { shortId } from "../compact";
import { PLUGIN_ID, SCENE_ZONE } from "../state";
import { LINK, cleanLink, defaultValues, linkSound, setById, sourceSoundById, type SourceSound } from "./sets";

export const SOUND_KEY = `${PLUGIN_ID}/sons`;
/** Sur l'objet qui porte un son : l'identifiant de sa source (pour le menu et les copies). */
export const SOURCE_ITEM_KEY = `${PLUGIN_ID}/source-son`;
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
  /**
   * SCENE_ZONE : entendue partout. Une zone peinte (abonnés) : entendue quand on y est, avec son
   * fondu au bord.
   */
  zone: string;
  /** Ambiance de zone : dedans, l'ambiance de la scène s'efface (et sa météo s'atténue). */
  cover: boolean;
  /**
   * Ambiance de zone : elle s'entend encore jusqu'à tant de cases hors de la zone, assourdie par
   * les murs, plus claire par une porte ouverte (0 : seulement dans la zone).
   */
  spill: number;
  /** Ambiance par lien direct (set LINK, abonnés) : l'adresse du fichier, et son nom affiché */
  url?: string;
  name?: string;
}

/** Un son posé sur un objet de la carte : on l'entend de plus près ou de plus loin. */
export interface SoundSource {
  id: string;
  /** Objet de la carte qui porte le son */
  item: string;
  /** Son choisi (SOURCE_SOUNDS) */
  sound: string;
  enabled: boolean;
  /** Rayon où il s'entend, en cases (1 à 40) */
  radius: number;
  /** Volume, 0 à 1,5 */
  volume: number;
  /** Son par lien direct (sound LINK, abonnés) : l'adresse du fichier, et son nom affiché */
  url?: string;
  name?: string;
}

/** Ce que joue une source : un son de la bibliothèque, ou son lien direct. */
export const soundOf = (source: SoundSource): SourceSound | undefined =>
  source.sound === LINK ? (source.url ? linkSound(source.url, source.name ?? "") : undefined) : sourceSoundById(source.sound);

/** Débordement d'une ambiance de zone, en cases : proposé, et au plus. */
export const DEFAULT_SPILL = 4;
export const MAX_SPILL = 12;

/** Au-delà, la scène s'alourdit pour peu : une table n'a pas besoin de plus de sources. */
export const MAX_SOURCES = 24;
/** Sons posés qui s'entendent sans abonnement : les premiers posés de la scène. */
export const FREE_SOURCES = 1;

/** Sons posés débloqués : tous pour un abonné, sinon les premiers de la scène (hors liens directs, réservés). */
export const unlockedSources = (state: SoundState, premium: boolean) =>
  premium ? state.sources : state.sources.filter((source) => source.sound !== LINK).slice(0, FREE_SOURCES);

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
  /** Volume des bruitages, 0 à 1,5 */
  effectVolume: number;
  ambiences: AmbienceSound[];
  sources: SoundSource[];
  /**
   * Pion de chaque joueur, choisi par le MJ : le joueur entend les sons posés depuis ce pion
   * seulement. Clé : identifiant Owlbear du joueur (le même d'une session à l'autre).
   */
  ears: Record<string, { item: string; name: string }>;
}

// Sons de la météo coupés au départ : une mise à jour ne doit pas faire parler les tables en cours.
export const emptySound = (): SoundState => ({ v: SOUND_VERSION, on: true, volume: 0.8, weather: false, weatherVolume: 0.8, effectVolume: 1, ambiences: [], sources: [], ears: {} });

export function newSource(item: string, sound = "feu"): SoundSource {
  return { id: shortId(), item, sound, enabled: true, radius: sourceSoundById(sound)?.radius ?? 6, volume: 1 };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const num = (value: unknown, fallback: number, min = 0, max = 1) => (typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : fallback);

/** Ambiance par lien direct. */
export const newLinkAmbience = (url: string, name: string): AmbienceSound => ({ ...newAmbience(LINK), url, name });

export function newAmbience(set: string): AmbienceSound {
  const def = setById(set);
  return { id: shortId(), set, enabled: true, mix: 0.8, values: def ? defaultValues(def) : {}, zone: SCENE_ZONE, cover: true, spill: DEFAULT_SPILL };
}

/** Lecture tolérante : ce qui manque prend sa valeur de départ, une ambiance inconnue est oubliée. */
export function parseSound(raw: unknown): SoundState {
  const data = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof SoundState, unknown>>;
  const ambiences: AmbienceSound[] = [];
  for (const item of Array.isArray(data.ambiences) ? data.ambiences : []) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Partial<Record<keyof AmbienceSound, unknown>>;
    const link = entry.set === LINK ? cleanLink(typeof entry.url === "string" ? entry.url : "") : null;
    const def = typeof entry.set === "string" ? setById(entry.set) : undefined;
    if (!def && !link) continue;
    const saved = (entry.values && typeof entry.values === "object" ? entry.values : {}) as Record<string, unknown>;
    const values = def ? Object.fromEntries(Object.entries(defaultValues(def)).map(([key, value]) => [key, num(saved[key], value)])) : {};
    ambiences.push({
      ...(link ? { url: link, name: typeof entry.name === "string" ? entry.name.slice(0, 40) : "" } : {}),
      id: typeof entry.id === "string" && entry.id ? entry.id : shortId(),
      set: def ? def.id : LINK,
      enabled: entry.enabled !== false,
      mix: num(entry.mix, 0.8, 0, 1.5),
      values,
      zone: typeof entry.zone === "string" && entry.zone ? entry.zone.slice(0, 64) : SCENE_ZONE,
      cover: entry.cover !== false,
      spill: Math.round(num(entry.spill, DEFAULT_SPILL, 0, MAX_SPILL)),
    });
  }
  const sources: SoundSource[] = [];
  for (const item of Array.isArray(data.sources) ? data.sources : []) {
    if (!item || typeof item !== "object" || sources.length >= MAX_SOURCES) continue;
    const entry = item as Partial<Record<keyof SoundSource, unknown>>;
    if (typeof entry.item !== "string" || typeof entry.sound !== "string") continue;
    const link = entry.sound === LINK ? cleanLink(typeof entry.url === "string" ? entry.url : "") : null;
    if (!link && !sourceSoundById(entry.sound)) continue;
    sources.push({
      ...(link ? { url: link, name: typeof entry.name === "string" ? entry.name.slice(0, 40) : "" } : {}),
      id: typeof entry.id === "string" && entry.id ? entry.id : shortId(),
      item: entry.item,
      sound: entry.sound,
      enabled: entry.enabled !== false,
      radius: Math.round(num(entry.radius, 6, 1, 40)),
      volume: num(entry.volume, 1, 0, 1.5),
    });
  }
  const ears: SoundState["ears"] = {};
  const rawEars = data.ears && typeof data.ears === "object" ? (data.ears as Record<string, unknown>) : {};
  for (const [player, value] of Object.entries(rawEars).slice(0, 40)) {
    const ear = (value && typeof value === "object" ? value : {}) as { item?: unknown; name?: unknown };
    if (typeof ear.item === "string" && ear.item) ears[player] = { item: ear.item, name: typeof ear.name === "string" ? ear.name.slice(0, 60) : "" };
  }
  return {
    v: SOUND_VERSION,
    on: data.on !== false,
    volume: num(data.volume, 0.8, 0, 1.5),
    weather: data.weather === true,
    weatherVolume: num(data.weatherVolume, 0.8, 0, 1.5),
    effectVolume: num(data.effectVolume, 1, 0, 1.5),
    ambiences,
    sources,
    ears,
  };
}
