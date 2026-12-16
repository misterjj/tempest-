import { describe, expect, it } from "vitest";
import { LINK, cleanLink, linkName } from "../src/sound/sets";
import { newLinkAmbience, parseSound, soundOf, unlockedSources } from "../src/sound/state";

describe("sons par lien direct", () => {
  it("ne garde que les adresses https", () => {
    expect(cleanLink("  https://exemple.org/pluie.mp3 ")).toBe("https://exemple.org/pluie.mp3");
    expect(cleanLink("http://exemple.org/pluie.mp3")).toBeNull();
    expect(cleanLink("pas un lien")).toBeNull();
    expect(cleanLink(`https://exemple.org/${"a".repeat(600)}.mp3`)).toBeNull();
  });

  it("propose le nom du fichier", () => {
    expect(linkName("https://exemple.org/sons/Taverne_du_Port-nuit.mp3?dl=1")).toBe("Taverne du Port nuit");
    expect(linkName("https://exemple.org/")).toBe("exemple.org");
    expect(linkName("https://exemple.org/Pluie%20douce.ogg")).toBe("Pluie douce");
  });

  it("relit une ambiance et un son posé par lien, et oublie ceux sans lien valable", () => {
    const state = parseSound({
      ambiences: [newLinkAmbience("https://exemple.org/a.mp3", "A"), { set: LINK, url: "http://exemple.org/b.mp3" }],
      sources: [{ id: "s", item: "i", sound: LINK, url: "https://exemple.org/feu.ogg", name: "Feu" }, { item: "j", sound: LINK }],
    });
    expect(state.ambiences).toHaveLength(1);
    expect(state.ambiences[0]).toMatchObject({ set: LINK, url: "https://exemple.org/a.mp3", name: "A", values: {} });
    expect(state.sources).toHaveLength(1);
    expect(soundOf(state.sources[0])).toMatchObject({ link: true, file: "https://exemple.org/feu.ogg", name: "Feu" });
  });

  it("ne compte jamais un lien comme le son posé gratuit", () => {
    const state = parseSound({ sources: [{ id: "l", item: "i", sound: LINK, url: "https://exemple.org/feu.ogg" }, { id: "f", item: "j", sound: "feu" }] });
    expect(unlockedSources(state, false).map((source) => source.id)).toEqual(["f"]);
    expect(unlockedSources(state, true)).toHaveLength(2);
  });
});
