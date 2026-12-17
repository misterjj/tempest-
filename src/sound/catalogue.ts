// Le catalogue du navigateur de sons : les ambiances (fonds sonores), les sons à poser et les bruitages, avec de quoi
// les filtrer par univers et catégorie, et les chercher dans toutes les langues. Fichier sans Owlbear.

import { t, type Key } from "../i18n";
import { EFFECTS } from "./effects";
import { CATEGORIES, GENRES, SETS, SOURCE_SOUNDS, say, sourceSoundById, trackId, type Category, type Genre, type Text } from "./sets";

export type CatalogueKind = "ambience" | "source" | "effect";

export interface Entry {
  id: string;
  name: Text;
  genres: Genre[];
  category: Category;
  tags?: string;
  /** Description (ambiances) */
  text?: Text;
  /** Noms des curseurs (ambiances) */
  layers: Text[];
  /** Prise jouée par l'écoute, si l'ambiance en a une qui joue en continu */
  preview?: string;
  /** Correction de niveau, en dB */
  gain: number;
  /** Portée proposée, en cases (sons posés) */
  radius?: number;
  /** Piste seule : le nom de l'ambiance d'où elle vient */
  from?: Text;
}

/**
 * La prise la plus présente au départ : elle donne l'idée de l'ambiance. Des sons ponctuels seuls
 * (le tonnerre, les gouttes) : l'enregistrement d'où ils sont découpés, qui les contient.
 */
function previewOf(layers: (typeof SETS)[number]["layers"]) {
  let best: { file: string; value: number } | undefined;
  for (const layer of layers) {
    const file = "file" in layer ? layer.file : "blend" in layer ? layer.blend[Math.min(layer.blend.length - 1, Math.round(layer.value * (layer.blend.length - 1)))] : undefined;
    if (file && (!best || layer.value > best.value)) best = { file, value: layer.value };
  }
  return best?.file ?? layers.flatMap((layer) => ("shots" in layer ? [layer.shots[0][0]] : []))[0];
}

export function catalogue(kind: CatalogueKind): Entry[] {
  if (kind === "ambience")
    return SETS.map((set) => ({
      id: set.id, name: set.name, genres: set.genres, category: set.category, tags: set.tags, text: set.text,
      layers: set.layers.map((layer) => layer.label), preview: previewOf(set.layers), gain: set.gain ?? 0,
    }));
  if (kind === "effect")
    return EFFECTS.map((effect) => ({
      id: effect.id, name: effect.name, genres: effect.genres, category: effect.category, tags: effect.tags,
      layers: [], preview: effect.shots[0][0], gain: effect.gain ?? 0,
    }));
  return SOURCE_SOUNDS.map((sound) => ({
    id: sound.id, name: sound.name, genres: sound.genres, category: sound.category, tags: sound.tags,
    layers: [], preview: sound.file, gain: sound.gain ?? 0, radius: sound.radius,
  }));
}

/**
 * Chaque piste des ambiances, seule : pour un fond sonore toutes, pour un son posé celles qui jouent
 * un fichier en continu. Une prise présente dans plusieurs ambiances n'apparaît qu'une fois, et pas
 * si c'est déjà un son à poser.
 */
export function tracks(kind: CatalogueKind): Entry[] {
  if (kind === "effect") return [];
  const seen = new Set(kind === "source" ? SOURCE_SOUNDS.map((sound) => sound.file) : []);
  const entries: Entry[] = [];
  for (const set of SETS)
    for (const layer of set.layers) {
      if (kind === "source" && !("file" in layer)) continue;
      const file = "file" in layer ? layer.file : "blend" in layer ? layer.blend.join() : `${set.id}/${layer.key}`;
      if (seen.has(file)) continue;
      seen.add(file);
      const id = trackId(set.id, layer.key);
      entries.push({
        id, name: layer.label, genres: set.genres, category: set.category, tags: set.tags, layers: [],
        preview: previewOf([{ ...layer, value: 1 }]), gain: set.gain ?? 0, radius: kind === "source" ? sourceSoundById(id)?.radius : undefined, from: set.name,
      });
    }
  return entries;
}

/** Minuscules, sans accents : « Forêt » se trouve en tapant « foret ». */
export const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const allLanguages = (text: Text | undefined) => (text ? Object.values(text).join(" ") : "");

function haystack(entry: Entry) {
  return fold(
    [
      allLanguages(entry.name), allLanguages(entry.text), allLanguages(entry.from), entry.layers.map(allLanguages).join(" "), entry.tags ?? "",
      t(`category.${entry.category}` as Key), ...entry.genres.map((genre) => t(`genre.${genre}` as Key)),
    ].join(" "),
  );
}

/** Chaque mot tapé doit se trouver quelque part (nom, description, curseurs, mots-clés, catégorie). */
export function matches(entry: Entry, query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = haystack(entry);
  return words.every((word) => text.includes(word));
}

/** Un univers montre ses sons et les sons universels ; « universal » seul, les universels. */
export const inGenre = (entry: Entry, genre: Genre | undefined) => !genre || entry.genres.includes(genre) || entry.genres.includes("universal");

export interface Filter {
  genre?: Genre;
  category?: Category | "favourites";
  query?: string;
  favourites?: ReadonlySet<string>;
}

export function filterEntries(entries: Entry[], filter: Filter) {
  return entries.filter(
    (entry) =>
      inGenre(entry, filter.genre) &&
      (!filter.category || (filter.category === "favourites" ? !!filter.favourites?.has(entry.id) : entry.category === filter.category)) &&
      matches(entry, filter.query ?? ""),
  );
}

/** Univers qui ont des sons (sans « universel », toujours compris), dans l'ordre de GENRES. */
export const genresOf = (entries: Entry[]) => GENRES.filter((genre) => genre !== "universal" && entries.some((entry) => entry.genres.includes(genre)));
/** Catégories qui ont des sons, dans l'ordre de CATEGORIES. */
export const categoriesOf = (entries: Entry[]) => CATEGORIES.filter((category) => entries.some((entry) => entry.category === category));

/** Tri dans une catégorie : par nom, dans la langue de l'interface. */
export const byName = (a: Entry, b: Entry) => say(a.name).localeCompare(say(b.name));
