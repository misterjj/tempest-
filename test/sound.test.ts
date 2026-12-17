import { describe, expect, it } from "vitest";
import { extractEvents } from "../src/sound/analysis";
import { blendWeights } from "../src/sound/engine";
import { SETS, defaultValues, setFiles } from "../src/sound/sets";
import { newAmbience, parseSound } from "../src/sound/state";

describe("état du son", () => {
  it("part d'un son allumé, sans ambiance", () => {
    expect(parseSound(undefined)).toEqual({ v: 1, on: true, volume: 0.8, weather: false, weatherVolume: 0.8, effectVolume: 1, ambiences: [], sources: [], ears: {} });
  });

  it("oublie les ambiances inconnues et borne les curseurs", () => {
    const state = parseSound({ ambiences: [{ id: "a", set: "orage", mix: 9, values: { jardin: -1, tonnerre: 0.5, inconnu: 1 } }, { id: "b", set: "disparue" }] });
    expect(state.ambiences).toHaveLength(1);
    const [orage] = state.ambiences;
    expect(orage.mix).toBe(1.5);
    expect(orage.values.jardin).toBe(0);
    expect(orage.values.tonnerre).toBe(0.5);
    expect(orage.values).not.toHaveProperty("inconnu");
    expect(orage.values.distance).toBe(0.4);
  });

  it("donne à une nouvelle ambiance ses curseurs de départ", () => {
    const entry = newAmbience("riviere");
    expect(entry.values).toEqual(defaultValues(SETS.find((set) => set.id === "riviere")!));
    expect(parseSound({ ambiences: [entry] }).ambiences[0]).toEqual(entry);
  });
});

describe("bibliothèque", () => {
  it("a des identifiants et des clés de curseur uniques", () => {
    expect(new Set(SETS.map((set) => set.id)).size).toBe(SETS.length);
    for (const set of SETS) expect(new Set(set.layers.map((layer) => layer.key)).size, set.id).toBe(set.layers.length);
    expect(setFiles(SETS[0]).every((file) => /^s\d{4}\.m4a$/.test(file))).toBe(true);
  });
});

describe("moteur", () => {
  it("garde une puissance constante dans les fondus d'intensité", () => {
    for (const position of [0, 0.2, 0.5, 0.77, 1]) {
      const weights = blendWeights(4, position);
      expect(weights.reduce((sum, w) => sum + w * w, 0)).toBeCloseTo(1);
    }
    expect(blendWeights(3, 0)).toEqual([1, 0, 0]);
    expect(blendWeights(3, 1)[2]).toBeCloseTo(1);
  });

  it("repère les sons nets au-dessus du fond", () => {
    const rate = 8000, data = new Float32Array(rate * 20);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() - 0.5) * 0.002;
    for (const at of [3, 11]) for (let i = 0; i < rate * 0.5; i++) data[at * rate + i] = Math.sin(i / 3) * 0.6;
    const buf = { sampleRate: rate, length: data.length, duration: 20, numberOfChannels: 1, getChannelData: () => data };
    const events = extractEvents(buf, { above: 12 });
    expect(events.map((event) => Math.round(event.at))).toEqual([3, 11]);
    expect(events[0].norm).toBeCloseTo(0.5 / 0.6, 1);
  });
});
