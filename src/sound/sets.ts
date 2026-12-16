// Les ambiances sonores : des prises professionnelles (lots GDC 2020, 2024 et 2026 de Sonniss :
// usage commercial permis dans un projet, sans attribution ; interdit de les revendre telles quelles
// ou de s'en servir pour entraîner une IA). Rien n'est transformé : chaque curseur règle une prise.
// Trois sortes de curseurs :
//  - fond : le volume d'une prise jouée sans fin ;
//  - intensité (blend) : un fondu entre prises d'une même série, de la plus calme à la plus forte ;
//  - ponctuel (shots) : la fréquence de sons découpés dans les prises et tirés au hasard.
// Fichier de données pur : l'état de la scène le lit sans charger le moteur audio.
// POC : les noms sont en français seulement ; ils passeront dans i18n.ts avec l'interface.

import type { ShotSource } from "./analysis";

interface LayerBase {
  key: string;
  label: string;
  /** Position de départ du curseur, 0 à 1 */
  value: number;
}
export type LayerDef =
  | (LayerBase & { file: string })
  | (LayerBase & { blend: string[]; /** volume de l'ensemble, 0 à 1 */ level?: number })
  | (LayerBase & { shots: [string, ShotSource][]; /** à fond */ perMinute: number; thunder?: boolean; wet?: number });

export interface SetDef {
  id: string;
  name: string;
  text: string;
  /** Correction de niveau (dB) mesurée : toutes les ambiances sortent autour de -27 dB par défaut */
  gain?: number;
  layers: LayerDef[];
}

/** Fichier de la bibliothèque (voir tempest-sons/sources.json pour son origine). */
const f = (n: number) => `s${String(n).padStart(4, "0")}.m4a`;

export const SETS: SetDef[] = [
  {
    id: "pluie", name: "Pluie",
    text: "Pluie fine, sous l'avancée d'une cabane, sur une tente, une longue pluie de nuit, une averse sur une vitre.",
    layers: [
      { key: "fine", label: "Pluie fine", file: f(55), value: 0 },
      { key: "porche", label: "Sous l'avancée", file: f(265), value: 0.8 },
      { key: "tente", label: "Sur une tente", file: f(141), value: 0 },
      { key: "nuit", label: "Longue pluie de nuit", file: f(388), value: 0.3 },
      { key: "vitre", label: "Averse sur la vitre", file: f(624), value: 0 },
    ],
  },
  {
    id: "orage", name: "Orage",
    text: "Deux prises d'orage dans un jardin, un vent de tempête, des rafales, et des coups de tonnerre découpés dans cinq prises.",
    layers: [
      { key: "jardin", label: "Orage au jardin", file: f(629), value: 0.8 },
      { key: "jardin2", label: "Orage, autre prise", file: f(630), value: 0 },
      { key: "tempete", label: "Vent de tempête", file: f(547), value: 0 },
      { key: "rafales", label: "Rafales", file: f(653), value: 0.3 },
      {
        key: "tonnerre", label: "Coups de tonnerre", value: 0.35, perMinute: 8, thunder: true,
        shots: [[f(572), { above: 14 }], [f(56), { above: 12 }], [f(57), { above: 12 }], [f(282), { above: 14, len: 12 }], [f(387), { above: 16, len: 12 }]],
      },
    ],
  },
  {
    id: "abri", name: "À l'abri pendant l'orage",
    text: "La pluie sur la vitre et le tonnerre à travers les murs, le vent dans la cheminée et au grenier.",
    layers: [
      { key: "vitre", label: "Pluie sur la vitre", file: f(624), value: 0.8 },
      { key: "cheminee", label: "Vent dans la cheminée", file: f(631), value: 0.35 },
      { key: "grenier", label: "Vent au grenier", file: f(307), value: 0 },
      { key: "tonnerre", label: "Tonnerre étouffé", value: 0.3, perMinute: 6, thunder: true, shots: [[f(625), { above: 12, len: 12 }]] },
    ],
  },
  {
    id: "vent", name: "Vent", gain: 7,
    text: "Brise dans les pins, vent dans les feuillus et les cyprès, vent fort en montagne, sifflement sous une porte.",
    layers: [
      { key: "pins", label: "Brise dans les pins", file: f(277), value: 0.6 },
      { key: "feuillus", label: "Vent dans les feuillus", file: f(437), value: 0 },
      { key: "cypres", label: "Vent dans les cyprès", file: f(305), value: 0.3 },
      { key: "montagne", label: "Vent fort en montagne", file: f(150), value: 0 },
      { key: "porte", label: "Sifflement sous la porte", file: f(148), value: 0 },
    ],
  },
  {
    id: "taverne", name: "Taverne", gain: 3,
    text: "Une salle animée, une salle calme, une salle feutrée, un autre bar, un poêle, et parfois une bouteille ou un fût.",
    layers: [
      { key: "foule", label: "Salle animée", file: f(622), value: 0.75 },
      { key: "calme", label: "Salle calme", file: f(621), value: 0.3 },
      { key: "feutre", label: "Salle feutrée", file: f(430), value: 0 },
      { key: "bar", label: "Autre bar", file: f(636), value: 0 },
      { key: "poele", label: "Poêle", file: f(242), value: 0.3 },
      { key: "comptoir", label: "Bruits de comptoir", value: 0.3, perMinute: 6, shots: [[f(275), { whole: true }], [f(276), { whole: true }]] },
    ],
  },
  {
    id: "camp", name: "Feu de camp la nuit", gain: 3,
    text: "Un feu de camp, un feu de chaudron, des insectes de nuit, un grillon tout proche, des chouettes.",
    layers: [
      { key: "feu", label: "Feu de camp", file: f(615), value: 0.7 },
      { key: "chaudron", label: "Feu de chaudron", file: f(551), value: 0.35 },
      { key: "insectes", label: "Insectes de nuit", file: f(362), value: 0.45 },
      { key: "grillon", label: "Grillon proche", file: f(318), value: 0.25 },
      { key: "chouettes", label: "Chouettes", file: f(438), value: 0 },
    ],
  },
  {
    id: "riviere", name: "Rivière",
    text: "Le débit passe d'une prise à l'autre d'une même série : rivière au loin, proche, rapides, cascade.",
    layers: [
      { key: "debit", label: "Débit", blend: [f(261), f(260), f(259), f(258)], value: 0.3 },
      { key: "ruisseau", label: "Ruisseau", file: f(391), value: 0 },
    ],
  },
  {
    id: "mer", name: "Mer",
    text: "La houle passe des vagues entre les rochers aux vagues fortes contre la falaise. Plus une plage et une grotte marine.",
    layers: [
      { key: "houle", label: "Houle", blend: [f(319), f(322)], value: 0.2 },
      { key: "plage", label: "Plage calme", file: f(80), value: 0 },
      { key: "falaise", label: "Ressac au pied des falaises", file: f(628), value: 0.3 },
      { key: "grotte", label: "Grotte marine", file: f(41), value: 0 },
    ],
  },
  {
    id: "foret", name: "Forêt de jour", gain: 4,
    text: "Feuillus à midi avec merle, lisière avec bruants, conifères avec mésanges, vent dans les pins.",
    layers: [
      { key: "feuillus", label: "Feuillus, merle", file: f(437), value: 0.7 },
      { key: "lisiere", label: "Lisière, bruants", file: f(436), value: 0.3 },
      { key: "coniferes", label: "Conifères, mésanges", file: f(439), value: 0 },
      { key: "pins", label: "Vent dans les pins", file: f(277), value: 0.2 },
    ],
  },
  {
    id: "grotte", name: "Grotte", gain: 9,
    text: "L'entrée d'une grotte sous la pluie, un écoulement souterrain, des gouttes au hasard, une résonance marine.",
    layers: [
      { key: "entree", label: "Entrée, gouttes", file: f(263), value: 0.6 },
      { key: "ecoulement", label: "Écoulement souterrain", file: f(372), value: 0.3 },
      { key: "resonance", label: "Résonance marine", file: f(41), value: 0 },
      { key: "gouttes", label: "Gouttes isolées", value: 0.4, perMinute: 30, wet: 0.7, shots: [[f(373), { whole: true }], [f(301), { above: 10, minGap: 0.5, pre: 0.01, len: 0.6 }]] },
    ],
  },
  {
    id: "village", name: "Village", gain: 6,
    text: "Un matin de village avec des chèvres au loin, un vignoble, des oiseaux et des gens, un pâturage, des cloches.",
    layers: [
      { key: "matin", label: "Matin, chèvres", file: f(85), value: 0.6 },
      { key: "vignoble", label: "Vignoble, voix", file: f(84), value: 0.3 },
      { key: "gens", label: "Oiseaux et gens", file: f(361), value: 0 },
      { key: "chevaux", label: "Pâturage à chevaux", file: f(510), value: 0 },
      { key: "cloches", label: "Cloches au loin", file: f(618), value: 0 },
    ],
  },
  {
    id: "hante", name: "Lieu hanté", gain: 10,
    text: "Des textures sinistres, une angoisse sourde, une nuit inquiétante, une respiration, une présence spectrale.",
    layers: [
      { key: "sinistre", label: "Texture sinistre", file: f(382), value: 0.5 },
      { key: "angoisse", label: "Angoisse sourde", file: f(49), value: 0.3 },
      { key: "nuit", label: "Nuit inquiétante", file: f(125), value: 0 },
      { key: "souffle", label: "Respiration", file: f(552), value: 0 },
      { key: "spectre", label: "Présence spectrale", value: 0.2, perMinute: 3, wet: 0.5, shots: [[f(165), { above: 10, len: 8, minGap: 6 }]] },
    ],
  },
  {
    id: "volcan", name: "Volcan", gain: 8,
    text: "Un grondement d'éruption, une rumeur grave, une marmite qui bout, des bulles, un feu.",
    layers: [
      { key: "eruption", label: "Grondement d'éruption", file: f(40), value: 0.5 },
      { key: "rumeur", label: "Rumeur grave", file: f(378), value: 0.3 },
      { key: "bouillon", label: "Bouillonnement", file: f(323), value: 0.4 },
      { key: "bulles", label: "Bulles", file: f(445), value: 0 },
      { key: "feu", label: "Feu", file: f(551), value: 0.2 },
    ],
  },
];

export const setById = (id: string) => SETS.find((set) => set.id === id);

/** Les curseurs d'une ambiance et leur position de départ (le tonnerre a aussi sa distance). */
export function defaultValues(set: SetDef): Record<string, number> {
  const values: Record<string, number> = {};
  for (const layer of set.layers) {
    values[layer.key] = layer.value;
    if ("thunder" in layer && layer.thunder) values.distance = 0.4;
  }
  return values;
}

/** Fichiers d'une ambiance, chacun une fois. */
export const setFiles = (set: SetDef) => [...new Set(set.layers.flatMap((layer) => ("file" in layer ? [layer.file] : "blend" in layer ? layer.blend : layer.shots.map(([file]) => file))))];

// --- Sons de la météo : chaque météo de Tempest! a son fond, plus fort quand elle est intense ----

/** Fond de chaque météo qui s'entend (les autres sont muettes), et correction de niveau en dB. */
export const WEATHER_BEDS: Partial<Record<string, { file: string; gain?: number }>> = {
  rain: { file: f(265) },
  hail: { file: f(624) },
  snow: { file: f(305), gain: -8 },
  wind: { file: f(277) },
  sand: { file: f(150) },
  embers: { file: f(551), gain: -4 },
  leaves: { file: f(437), gain: -3 },
  fireflies: { file: f(362), gain: -4 },
  bubbles: { file: f(445), gain: -4 },
};

/** Coups de tonnerre des éclairs : ceux de l'ambiance Orage. */
export const THUNDER_SOURCES: [string, ShotSource][] = (() => {
  const layer = SETS.find((set) => set.id === "orage")!.layers.find((candidate) => candidate.key === "tonnerre")!;
  return "shots" in layer ? layer.shots : [];
})();

// --- Sources sonores : un son posé sur un objet de la carte, entendu selon la distance ----------

export interface SourceSound {
  id: string;
  name: string;
  file: string;
  /** Correction de niveau, en dB */
  gain?: number;
  /** Rayon proposé, en cases */
  radius: number;
  /** Son par lien direct : `file` est l'adresse du fichier, lu en continu (voir linkSound). */
  link?: boolean;
}

export const SOURCE_SOUNDS: SourceSound[] = [
  { id: "feu", name: "Feu de camp", file: f(615), radius: 6 },
  { id: "chaudron", name: "Feu sous un chaudron", file: f(551), radius: 5 },
  { id: "poele", name: "Poêle", file: f(242), radius: 4, gain: 3 },
  { id: "marmite", name: "Marmite qui bout", file: f(323), radius: 4 },
  { id: "ruisseau", name: "Ruisseau", file: f(391), radius: 8 },
  { id: "cascade", name: "Cascade", file: f(258), radius: 14 },
  { id: "ressac", name: "Ressac", file: f(628), radius: 16 },
  { id: "taverne", name: "Salle animée", file: f(622), radius: 8 },
  { id: "cloches", name: "Cloches", file: f(618), radius: 20 },
  { id: "grillon", name: "Grillon", file: f(318), radius: 4 },
  { id: "chouettes", name: "Chouettes", file: f(438), radius: 12 },
  { id: "souffle", name: "Respiration", file: f(552), radius: 5, gain: 6 },
  { id: "sinistre", name: "Présence sinistre", file: f(382), radius: 8, gain: 6 },
  { id: "eruption", name: "Grondement de volcan", file: f(40), radius: 20, gain: 4 },
];

export const sourceSoundById = (id: string) => SOURCE_SOUNDS.find((sound) => sound.id === id);

// --- Sons par lien direct (abonnés) : un fichier audio hébergé ailleurs, choisi par le MJ ---------

/** Le « son » ou l'« ambiance » d'une entrée qui joue un lien direct. */
export const LINK = "lien";
/**
 * Niveau d'un lien à plein volume, en dB : une musique du commerce sort bien plus fort que nos
 * prises (normalisées autour de -20 dB) ; le MJ ajuste ensuite au curseur.
 */
export const LINK_GAIN = -12;
/** Plus long lien gardé : la place de la scène est comptée. */
export const MAX_LINK = 500;

/** Le lien, s'il est utilisable : une adresse https (Owlbear refuse le http). */
export function cleanLink(raw: string): string | null {
  const text = raw.trim();
  if (!text || text.length > MAX_LINK) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Nom proposé pour un lien : celui du fichier, sans extension (ou le site). */
export function linkName(url: string) {
  try {
    const parsed = new URL(url);
    const file = decodeURIComponent(parsed.pathname.split("/").filter(Boolean).pop() ?? "").replace(/\.[a-z0-9]{2,4}$/i, "").replace(/[_-]+/g, " ").trim();
    return (file || parsed.hostname).slice(0, 40);
  } catch {
    return url.slice(0, 40);
  }
}

/** Son posé par lien direct, défini à la volée. */
export const linkSound = (url: string, name: string): SourceSound => ({ id: `${LINK}:${url}`, name, file: url, radius: 8, link: true });
