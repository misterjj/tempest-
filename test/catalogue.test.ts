import { afterEach, describe, expect, it } from "vitest";
import { setLanguage } from "../src/i18n";
import { catalogue, categoriesOf, filterEntries, genresOf, matches, tracks } from "../src/sound/catalogue";
import { newAmbience, parseSound } from "../src/sound/state";
import { CATEGORIES, GENRES, SETS, SOURCE_SOUNDS, setById, setFiles, sourceSoundById, trackId } from "../src/sound/sets";

afterEach(() => setLanguage(undefined));
const ambiences = catalogue("ambience");
const sources = catalogue("source");
const ids = (list: { id: string }[]) => list.map((entry) => entry.id);

describe("catalogue des sons", () => {
  it("nomme chaque son dans les trois langues, avec un univers et une catégorie connus", () => {
    for (const entry of [...ambiences, ...sources]) {
      for (const language of ["fr", "en", "zh"] as const) expect(entry.name[language], `${entry.id} ${language}`).toBeTruthy();
      expect(entry.genres.length, entry.id).toBeGreaterThan(0);
      for (const genre of entry.genres) expect(GENRES).toContain(genre);
      expect(CATEGORIES).toContain(entry.category);
    }
    for (const set of SETS) for (const layer of set.layers) expect(layer.label.en && layer.label.zh, `${set.id} ${layer.key}`).toBeTruthy();
    expect(ambiences).toHaveLength(SETS.length);
    expect(sources).toHaveLength(SOURCE_SOUNDS.length);
  });

  it("fait écouter une prise de l'ambiance, la plus présente au départ", () => {
    for (const entry of ambiences) if (entry.preview) expect(setFiles(SETS.find((set) => set.id === entry.id)!)).toContain(entry.preview);
    expect(ambiences.find((entry) => entry.id === "pluie")!.preview).toBe("s0265.m4a");
    // Des sons ponctuels seuls : l'enregistrement d'où ils viennent.
    expect(tracks("ambience").find((entry) => entry.id === "piste:orage/tonnerre")!.preview).toBe("s0572.m4a");
    expect(tracks("ambience").every((entry) => entry.preview)).toBe(true);
  });

  it("cherche sans accents, dans toutes les langues, et dans les curseurs", () => {
    const find = (query: string) => ids(filterEntries(ambiences, { query }));
    expect(find("foret")).toContain("foret");
    expect(find("forest")).toContain("foret");
    expect(find("洞穴")).toContain("grotte");
    expect(find("chouettes")).toContain("camp");
    expect(find("tonnerre")).toEqual(expect.arrayContaining(["orage", "abri"]));
    expect(find("tonnerre jardin")).toEqual(["orage"]);
    expect(find("zzzz")).toEqual([]);
    expect(matches(ambiences[0], "   ")).toBe(true);
  });

  it("trouve aussi par catégorie et univers, dans la langue de l'interface", () => {
    setLanguage("en");
    expect(ids(filterEntries(ambiences, { query: "eerie" }))).toContain("hante");
  });

  it("montre un univers avec les sons universels", () => {
    const fantasy = ids(filterEntries(ambiences, { genre: "fantasy" }));
    expect(fantasy).toEqual(expect.arrayContaining(["taverne", "pluie"]));
    const scifi = ids(filterEntries(ambiences, { genre: "scifi" }));
    expect(scifi).toEqual(expect.arrayContaining(["vaisseau", "planete", "pluie"]));
    expect(scifi).not.toContain("bureau");
    const horror = ids(filterEntries(ambiences, { genre: "horror" }));
    expect(horror).toContain("hante");
    expect(horror).not.toContain("taverne");
    expect(ids(filterEntries(ambiences, { genre: "universal" }))).not.toContain("taverne");
  });

  it("filtre par catégorie et par favoris", () => {
    expect(ids(filterEntries(ambiences, { category: "water" })).sort()).toEqual(["mer", "navire", "riviere"]);
    expect(ids(filterEntries(ambiences, { category: "favourites", favourites: new Set(["mer"]) }))).toEqual(["mer"]);
    expect(filterEntries(ambiences, { category: "favourites" })).toEqual([]);
  });

  it("ne propose que les univers et catégories qui ont des sons", () => {
    expect(genresOf(ambiences)).toEqual(["fantasy", "horror", "scifi", "modern", "western", "cyberpunk"]);
    expect(categoriesOf(ambiences)).toContain("machines");
    expect(categoriesOf(ambiences)).toContain("magic");
    expect(categoriesOf(ambiences)).toContain("combat");
    // Les catégories des bruitages ne s'affichent pas parmi les ambiances.
    expect(categoriesOf(ambiences)).not.toContain("doors");
    expect(categoriesOf(sources)).toContain("fire");
  });
});

describe("pistes à la carte", () => {
  it("fait de chaque piste une ambiance d'un seul curseur, toujours le même objet", () => {
    const track = setById(trackId("rue", "sirene"))!;
    expect(track.layers).toHaveLength(1);
    expect(track.layers[0].key).toBe("sirene");
    expect(track.parent).toBe("rue");
    expect(track.name.fr).toBe("Sirène au loin");
    expect(setById(trackId("rue", "sirene"))).toBe(track);
    expect(setById(trackId("rue", "inconnue"))).toBeUndefined();
    expect(setById("piste:nulle/part")).toBeUndefined();
  });

  it("s'ajoute à la scène et survit à la relecture", () => {
    const id = trackId("orage", "tonnerre");
    const entry = newAmbience(id);
    expect(Object.keys(entry.values).sort()).toEqual(["distance", "tonnerre"]);
    const read = parseSound({ ambiences: [entry] });
    expect(read.ambiences[0].set).toBe(id);
  });

  it("se pose sur la carte si elle joue en continu, pas si ce sont des sons ponctuels", () => {
    expect(sourceSoundById(trackId("rue", "sirene"))?.file).toBe("s1034.m4a");
    expect(sourceSoundById(trackId("orage", "tonnerre"))).toBeUndefined();
    const placed = tracks("source");
    expect(placed.some((entry) => entry.id === trackId("orage", "tonnerre"))).toBe(false);
    // Le feu de camp est déjà un son à poser : sa piste n'est pas proposée en double.
    expect(placed.some((entry) => entry.preview === "s0615.m4a")).toBe(false);
  });

  it("ne propose chaque prise qu'une fois, et la retrouve par l'ambiance d'où elle vient", () => {
    const list = tracks("ambience");
    const ids_ = list.map((entry) => entry.id);
    expect(new Set(ids_).size).toBe(ids_.length);
    expect(ids(filterEntries(list, { query: "rue de ville" }))).toContain(trackId("rue", "sirene"));
  });
});
