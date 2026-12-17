// Ambiances : météo, heure du jour et filtres d'une zone, appliqués d'un clic. Les ambiances
// fournies sont décrites ici ; celles du MJ sont gardées dans son navigateur (voir panel.ts).
// Appliquer une ambiance remplace la météo, l'heure et les filtres de la zone, et ajoute ses fonds
// sonores si elle en a (voir sound-tab.ts). Ce fichier ne dépend pas d'Owlbear.

import {
  SCENE_ZONE,
  defaultEffect,
  defaultLook,
  parseEffect,
  parseLook,
  type FilterKind,
  type Look,
  type TempestState,
  type TimeKey,
  type WeatherEffect,
  type WeatherKind,
} from "./state";
import { shortId } from "./compact";
import { newAmbience, parseSound, type AmbienceSound } from "./sound/state";

/** Une ambiance sonore d'un mood, sans zone : elle prend celle où le mood est appliqué. */
export type MoodSound = Omit<AmbienceSound, "id" | "zone">;

const moodSound = ({ id: _id, zone: _zone, ...rest }: AmbienceSound): MoodSound => structuredClone(rest);

/** Ambiance sonore d'un mood fourni : un set de la bibliothèque, ses curseurs, son volume. */
const sound = (set: string, values: Record<string, number> = {}, mix = 0.8): MoodSound => {
  const base = moodSound(newAmbience(set));
  return { ...base, mix, values: { ...base.values, ...values } };
};

export interface Preset {
  id: string;
  /** Nom donné par le MJ ; les ambiances fournies ont une clé de traduction `preset.<id>`. */
  name?: string;
  /** Effets météo, sans zone (ils prennent celle où l'ambiance est appliquée) */
  weather: WeatherEffect[];
  look: Look;
  /**
   * Ambiances sonores posées avec le mood. Absent : le mood ne touche pas au son (les moods
   * enregistrés sans son, et ceux d'avant les sons).
   */
  sounds?: MoodSound[];
}

/** Une heure ou un filtre est actif : l'ambiance touche à l'image. */
export const lookIsActive = (look: Look) => look.time.enabled || look.filters.some((filter) => filter.enabled);

// --- Ambiances fournies -----------------------------------------------------------------------

const effect = (kind: WeatherKind, settings: Partial<Omit<WeatherEffect, "options">> & { options?: WeatherEffect["options"] } = {}) => {
  const base = defaultEffect(kind, SCENE_ZONE, kind);
  return { ...base, ...settings, options: { ...base.options, ...settings.options } };
};

const look = (hour: number | null, filters: Partial<Record<FilterKind, number>> = {}, colors: Partial<Record<TimeKey, string>> = {}): Look => {
  const result = defaultLook();
  if (hour !== null) {
    result.time.enabled = true;
    result.time.hour = hour;
    result.time.colors = { ...result.time.colors, ...colors };
  }
  result.filters = result.filters.map((filter) =>
    filter.kind in filters ? { ...filter, enabled: true, amount: filters[filter.kind]! } : filter,
  );
  return result;
};

/** Ambiances fournies, dans l'ordre de la grille. Filtres centrés : 0,5 = neutre. */
export const BUILTIN_PRESETS: Preset[] = [
  {
    id: "sunny",
    weather: [effect("sunrays", { intensity: 0.45, options: { motes: 0.4 } })],
    look: look(12, { saturation: 0.6, brightness: 0.54 }),
  },
  {
    id: "dusk",
    weather: [effect("sunrays", { direction: 120, intensity: 0.35, color: "#ffb070" })],
    look: look(19, { vignette: 0.35 }),
  },
  {
    id: "clearNight",
    weather: [effect("clouds", { intensity: 0.25, opacity: 0.6 })],
    look: look(23, { vignette: 0.4 }),
  },
  {
    id: "stormNight",
    sounds: [sound("orage")],
    weather: [
      effect("rain", { intensity: 0.8, direction: 165, speed: 1.3, options: { splashes: 0.5, lightning: 0.5, veil: 0.4 } }),
      effect("wind", { intensity: 0.45, direction: 165, speed: 1.4 }),
      effect("clouds", { intensity: 0.6 }),
    ],
    look: look(23, { contrast: 0.56, saturation: 0.4 }),
  },
  {
    id: "blizzard",
    sounds: [sound("vent")],
    weather: [
      effect("snow", { intensity: 0.9, direction: 120, speed: 1.8, options: { nearFlakes: 0.5 } }),
      effect("wind", { intensity: 0.6, direction: 115, speed: 1.6 }),
      effect("fog", { intensity: 0.35, direction: 115, color: "#ffffff" }),
    ],
    look: look(null, { brightness: 0.56, saturation: 0.35 }),
  },
  {
    id: "toxicMist",
    weather: [
      effect("fog", { intensity: 0.6, color: "#7cff6b", options: { wisps: 0.5 } }),
      effect("fireflies", { intensity: 0.3, color: "#a6ff4d", options: { glow: 0.3 } }),
    ],
    look: look(null, { saturation: 0.6, vignette: 0.4 }),
  },
  {
    id: "sandstorm",
    sounds: [sound("vent")],
    weather: [
      effect("sand", { intensity: 0.8, speed: 1.6, options: { whirls: 0.5 } }),
      effect("wind", { intensity: 0.5, speed: 1.5, color: "#f3dcae", options: { debris: 0.4 } }),
    ],
    look: look(null, { sepia: 0.35, contrast: 0.55 }),
  },
  {
    id: "memory",
    weather: [],
    look: look(null, { blur: 0.25, sepia: 0.7, vignette: 0.6, grain: 0.4 }),
  },
  {
    id: "autumnForest",
    sounds: [sound("foret")],
    weather: [
      effect("leaves", { intensity: 0.5 }),
      effect("sunrays", { intensity: 0.35, options: { motes: 0.5 } }),
    ],
    look: look(16.5, { saturation: 0.6 }),
  },
  {
    id: "enchantedGlade",
    weather: [
      effect("fireflies", { intensity: 0.6, options: { glow: 0.8 } }),
      effect("sunrays", { intensity: 0.2, color: "#bcd4ff", options: { motes: 0.6 } }),
    ],
    look: look(21, { saturation: 0.6, vignette: 0.3 }),
  },
  {
    id: "scorchingDesert",
    weather: [effect("heat", { intensity: 0.6 }), effect("sand", { intensity: 0.3, speed: 0.6 })],
    look: look(13, { saturation: 0.6, contrast: 0.55, brightness: 0.55 }),
  },
  {
    id: "forge",
    weather: [
      effect("heat", { intensity: 0.5 }),
      effect("embers", { intensity: 0.5, options: { crackle: 0.5, glow: 0.6 } }),
    ],
    look: look(null, { sepia: 0.2, saturation: 0.62, vignette: 0.5 }),
  },
  {
    id: "rainyDay",
    sounds: [sound("pluie")],
    weather: [
      effect("rain", { intensity: 0.45, direction: 175, options: { splashes: 0.6, veil: 0.3 } }),
      effect("clouds", { intensity: 0.75, opacity: 0.75 }),
      effect("fog", { intensity: 0.3 }),
    ],
    look: look(15, { brightness: 0.45, contrast: 0.47, saturation: 0.35 }),
  },
  {
    id: "mistyDawn",
    weather: [
      effect("fog", { intensity: 0.55, speed: 0.6, options: { wisps: 0.6 } }),
      effect("sunrays", { direction: 115, intensity: 0.2, color: "#ffc890", options: { motes: 0.3 } }),
    ],
    look: look(6.5, { vignette: 0.25 }),
  },
  {
    id: "quietSnow",
    weather: [effect("snow", { intensity: 0.45, speed: 0.7, gusts: 0.05, options: { nearFlakes: 0.3 } })],
    look: look(null, { brightness: 0.55, contrast: 0.47, saturation: 0.38 }),
  },
  {
    id: "springBloom",
    sounds: [sound("foret")],
    weather: [
      effect("leaves", { intensity: 0.4, speed: 0.8, direction: 150, shape: "petal" }),
      effect("sunrays", { intensity: 0.3, color: "#fff1c9", options: { motes: 0.5 } }),
    ],
    look: look(10, { brightness: 0.53, saturation: 0.62 }),
  },
  {
    id: "ashfall",
    sounds: [sound("volcan")],
    weather: [
      effect("fog", { intensity: 0.4, speed: 0.5, color: "#5e534b" }),
      effect("snow", { intensity: 0.6, speed: 0.45, direction: 170, color: "#d6d0c8", options: { nearFlakes: 0.25 } }),
      effect("embers", { intensity: 0.45, options: { crackle: 0.3, glow: 0.7 } }),
      effect("heat", { intensity: 0.3 }),
    ],
    look: look(null, { sepia: 0.35, vignette: 0.45, brightness: 0.44, contrast: 0.58, saturation: 0.45 }),
  },
  {
    id: "swamp",
    weather: [
      effect("fog", { intensity: 0.65, speed: 0.4, color: "#86a85c", patches: 0.5, options: { wisps: 0.4 } }),
      effect("fireflies", { intensity: 0.55, scale: 1.3, options: { glow: 0.9 } }),
    ],
    look: look(19.5, { vignette: 0.4 }),
  },
  {
    id: "hauntedNight",
    sounds: [sound("hante")],
    weather: [
      effect("fog", { intensity: 0.55, speed: 0.5, color: "#e4eaf2", options: { wisps: 0.8 } }),
      effect("wind", { intensity: 0.3, speed: 0.8, options: { debris: 0.5 } }),
    ],
    look: look(0, { grayscale: 0.5, vignette: 0.5, grain: 0.25, brightness: 0.56 }),
  },
  {
    id: "nightmare",
    sounds: [sound("hante")],
    weather: [effect("fog", { intensity: 0.55, color: "#a8141a", patches: 0.5, options: { wisps: 0.6 } }), effect("heat", { intensity: 0.25 })],
    look: look(null, { sepia: 0.25, vignette: 0.7, grain: 0.35, glitch: 0.15, brightness: 0.45, contrast: 0.6, saturation: 0.55 }),
  },
  {
    id: "galaxy",
    weather: [effect("stars", { intensity: 0.3, patches: 0.3, options: { deepSpace: 0.6, nebula: 0.7, shootingStars: 0.35 } })],
    look: look(null, { contrast: 0.55 }),
  },
  {
    id: "underwater",
    weather: [
      effect("bubbles", { intensity: 0.4, options: { caustics: 0.6 } }),
      effect("fog", { intensity: 0.3, speed: 0.4, color: "#8fd4dc" }),
      effect("heat", { intensity: 0.2, speed: 0.5 }),
    ],
    // L'eau teinte la lumière à toute heure : le MJ peut changer l'heure sans sortir de l'eau.
    look: look(19, { vignette: 0.35 }, { dawn: "#5fc0c8", day: "#4fb8c4", dusk: "#2a9fb0", night: "#123a66" }),
  },
];

// --- Appliquer, capturer, annuler --------------------------------------------------------------

/** Ce qu'une zone avait avant une ambiance : de quoi annuler. */
export interface ZoneSnapshot {
  zone: string;
  weather: WeatherEffect[];
  /** Absent : la zone suivait la scène. */
  look?: Look;
}

export function snapshotZone(state: TempestState, zone: string): ZoneSnapshot {
  return {
    zone,
    weather: structuredClone(state.weather.filter((candidate) => candidate.zone === zone)),
    look: structuredClone(state.looks.find((candidate) => candidate.zone === zone)),
  };
}

/** Remet une zone dans l'état d'un instantané (ou y pose une ambiance, qui en est un). */
export function restoreZone(state: TempestState, snapshot: ZoneSnapshot) {
  const { zone } = snapshot;
  state.weather = [...state.weather.filter((candidate) => candidate.zone !== zone), ...snapshot.weather];
  if (zone === SCENE_ZONE) {
    state.looks[0] = snapshot.look ? { ...snapshot.look, zone } : { ...defaultLook(), zone };
    return;
  }
  state.looks = state.looks.filter((candidate) => candidate.zone !== zone);
  if (snapshot.look) state.looks.push({ ...snapshot.look, zone });
}

/**
 * Ce qu'une ambiance pose dans une zone : sa météo, au plus `limit` effets, son heure et ses
 * filtres. Dans une zone peinte, une ambiance sans heure ni filtre laisse la zone suivre la scène
 * (la nuit de la scène continue d'y tomber).
 */
function presetSnapshot(zone: string, preset: Preset, limit: number): ZoneSnapshot {
  const weather = preset.weather.slice(0, limit).map((candidate) => ({ ...structuredClone(candidate), id: shortId(), zone }));
  const keepLook = zone === SCENE_ZONE || lookIsActive(preset.look);
  return { zone, weather, look: keepLook ? structuredClone(preset.look) : undefined };
}

/**
 * Applique une ambiance à une zone : sa météo, son heure et ses filtres sont remplacés (voir
 * presetSnapshot). Renvoie le nombre d'effets laissés de côté par la limite.
 */
export function applyPreset(state: TempestState, zone: string, preset: Preset, limit: number) {
  restoreZone(state, presetSnapshot(zone, preset, limit));
  return Math.max(0, preset.weather.length - limit);
}

/** Contenu d'une zone, sans ce qui change à chaque application : les identifiants des effets, le nom de la zone. */
function zoneContent({ weather, look }: ZoneSnapshot) {
  const effects = weather.map((effect) => JSON.stringify({ ...parseEffect(effect), id: "", zone: "" })).sort();
  return JSON.stringify({ effects, look: look && { ...parseLook(look), zone: "" } });
}

/**
 * Teste si une ambiance est appliquée à la zone : la zone porte exactement ce qu'elle y pose. Une
 * météo, une heure ou un filtre changés depuis, et elle ne l'est plus. La zone est lue une fois,
 * puis chaque ambiance lui est comparée.
 */
export function matchesZone(state: TempestState, zone: string, limit: number) {
  const current = zoneContent(snapshotZone(state, zone));
  return (preset: Preset) => zoneContent(presetSnapshot(zone, preset, limit)) === current;
}

/**
 * L'ambiance actuelle d'une zone, pour l'enregistrer. Sans réglages propres, elle reprend ceux de la
 * scène. Les ambiances sonores de la zone (`ambiences`, celles de la scène) viennent avec, s'il y en a.
 */
export function capturePreset(state: TempestState, zone: string, name: string, ambiences: AmbienceSound[] = []): Preset {
  const own = state.looks.find((candidate) => candidate.zone === zone) ?? state.looks[0];
  const sounds = ambiences.filter((ambience) => ambience.zone === zone).map(moodSound);
  return {
    id: shortId(),
    name: name.trim().slice(0, 40) || "?",
    weather: structuredClone(state.weather.filter((candidate) => candidate.zone === zone)).map((candidate) => ({ ...candidate, zone: SCENE_ZONE })),
    look: { ...structuredClone(own), zone: SCENE_ZONE },
    ...(sounds.length ? { sounds } : {}),
  };
}

/** Les ambiances sonores d'un mood relues prudemment (sets inconnus et liens abîmés oubliés). */
const parseMoodSounds = (raw: unknown): MoodSound[] | undefined =>
  Array.isArray(raw) ? parseSound({ ambiences: raw.map((entry) => ({ ...(entry as object), zone: SCENE_ZONE })) }).ambiences.map(moodSound) : undefined;

// --- Ambiances du MJ ---------------------------------------------------------------------------

export const MAX_CUSTOM_PRESETS = 50;

/** Ambiances enregistrées, lues prudemment : elles viennent du navigateur et peuvent être abîmées. */
export function parseCustomPresets(raw: string | null): Preset[] {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  return data.slice(0, MAX_CUSTOM_PRESETS).flatMap((value) => {
    if (typeof value !== "object" || value === null) return [];
    const item = value as Record<string, unknown>;
    if (typeof item.id !== "string" || typeof item.name !== "string") return [];
    const weather = (Array.isArray(item.weather) ? item.weather : []).map(parseEffect).filter((candidate): candidate is WeatherEffect => candidate !== null);
    const parsedLook = parseLook(item.look) ?? defaultLook();
    const sounds = parseMoodSounds(item.sounds);
    return [{
      id: item.id,
      name: item.name.slice(0, 40),
      weather: weather.map((candidate) => ({ ...candidate, zone: SCENE_ZONE })),
      look: { ...parsedLook, zone: SCENE_ZONE },
      ...(sounds?.length ? { sounds } : {}),
    }];
  });
}
