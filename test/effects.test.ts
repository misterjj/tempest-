import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { extractEvents } from "../src/sound/analysis";
import { cleanBoard, readBoard, toggleOnBoard, writeBoard } from "../src/sound/board";
import { catalogue, tracks } from "../src/sound/catalogue";
import { DEFAULT_BOARD, EFFECTS, MAX_BOARD, effectById, effectFiles } from "../src/sound/effects";
import { CATEGORIES, GENRES } from "../src/sound/sets";
import { parseSound } from "../src/sound/state";

describe("bruitages", () => {
  it("ont un identifiant unique, trois noms, un univers et une catégorie connus", () => {
    expect(new Set(EFFECTS.map((effect) => effect.id)).size).toBe(EFFECTS.length);
    for (const effect of EFFECTS) {
      for (const language of ["fr", "en", "zh"] as const) expect(effect.name[language], `${effect.id} ${language}`).toBeTruthy();
      for (const genre of effect.genres) expect(GENRES).toContain(genre);
      expect(CATEGORIES).toContain(effect.category);
      expect(effect.shots.length, effect.id).toBeGreaterThan(0);
      expect(effectFiles(effect).every((file) => /^b\d{4}\.m4a$/.test(file)), effect.id).toBe(true);
    }
  });

  it("n'utilisent jamais deux fois la même prise", () => {
    const files = EFFECTS.flatMap(effectFiles);
    expect(new Set(files).size).toBe(files.length);
  });

  it("forment leur propre catalogue, sans pistes à la carte", () => {
    expect(catalogue("effect")).toHaveLength(EFFECTS.length);
    expect(catalogue("effect").every((entry) => entry.preview)).toBe(true);
    expect(tracks("effect")).toEqual([]);
  });

  it("partent d'une table connue", () => {
    for (const id of DEFAULT_BOARD) expect(effectById(id), id).toBeTruthy();
  });

  it("gardent le début d'une prise continue", () => {
    const rate = 1000, data = new Float32Array(rate * 30).fill(0.1);
    data[rate * 20] = 0.9;
    const buf = { sampleRate: rate, length: data.length, duration: 30, numberOfChannels: 1, getChannelData: () => data };
    const [event] = extractEvents(buf, { whole: true, len: 8 });
    expect(event.len).toBe(8);
    // Le pic plus loin ne compte pas : seul ce qu'on joue est normalisé.
    expect(event.norm).toBeCloseTo(0.5 / 0.1);
    expect(extractEvents(buf, { whole: true })[0].len).toBe(30);
  });

  it("ont leur volume dans la scène", () => {
    expect(parseSound({}).effectVolume).toBe(1);
    expect(parseSound({ effectVolume: 9 }).effectVolume).toBe(1.5);
  });
});

describe("table de bruitages", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    globalThis.localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    } as Storage;
  });
  afterEach(() => {
    delete (globalThis as { localStorage?: Storage }).localStorage;
  });

  it("oublie les inconnus et les doublons, et se limite", () => {
    expect(cleanBoard(["epee", "disparu", "epee", 3])).toEqual(["epee"]);
    expect(cleanBoard("nimporte")).toEqual(DEFAULT_BOARD);
    expect(cleanBoard(EFFECTS.map((effect) => effect.id))).toHaveLength(MAX_BOARD);
  });

  it("met un bruitage sur la table, puis le retire", () => {
    expect(readBoard()).toEqual(DEFAULT_BOARD);
    writeBoard(["epee"]);
    toggleOnBoard("gong");
    expect(readBoard()).toEqual(["epee", "gong"]);
    toggleOnBoard("epee");
    expect(readBoard()).toEqual(["gong"]);
    writeBoard([]);
    expect(readBoard()).toEqual([]);
  });
});
