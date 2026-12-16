import { describe, expect, it } from "vitest";
import { maskAt } from "../src/render/mask";
import { COVERED_WEATHER, heardAt, usesZones, type Hearer } from "../src/sound/heard";
import { newAmbience, parseSound } from "../src/sound/state";
import { SCENE_ZONE, defaultEffect } from "../src/state";
import { emptyZones, newZone, zonePresence, type ZonesData } from "../src/zones";

const UNIT = 100;

/** Une zone carrée de 10 cases (0 à 1000), fondu d'une case. */
function tavern(): ZonesData {
  const data = emptyZones();
  const zone = newZone("Taverne", []);
  zone.id = "taverne";
  zone.shapes.push({ t: "r", x: 0, y: 0, w: 1000, h: 1000 });
  data.zones.push(zone);
  return data;
}

const forest = () => ({ ...newAmbience("foret"), id: "foret" });
const inn = (cover = true) => ({ ...newAmbience("taverne"), id: "auberge", zone: "taverne", cover });
const hearer = (part: Partial<Hearer> = {}): Hearer => ({ ambiences: [forest(), inn()], weather: [], zones: tavern(), premium: true, unit: UNIT, ...part });

describe("masque en un point", () => {
  it("suit les formes, le fondu et la gomme comme le shader", () => {
    const strokes = [{ k: "circle" as const, x: 0, y: 0, r: 100 }];
    expect(maskAt(strokes, 20, { x: 0, y: 0 })).toBe(1);
    expect(maskAt(strokes, 20, { x: 100, y: 0 })).toBeCloseTo(0.5);
    expect(maskAt(strokes, 20, { x: 200, y: 0 })).toBe(0);
    expect(maskAt([...strokes, { k: "rect", x: -10, y: -10, w: 20, h: 20, erase: true }], 2, { x: 0, y: 0 })).toBe(0);
    expect(maskAt(null, 0, { x: 5, y: 5 })).toBe(1);
  });

  it("calcule la distance à un polygone, dedans comme dehors", () => {
    const triangle = [{ k: "poly" as const, p: [0, 0, 400, 0, 0, 400] }];
    expect(maskAt(triangle, 10, { x: 100, y: 100 })).toBe(1);
    expect(maskAt(triangle, 10, { x: 400, y: 400 })).toBe(0);
    expect(maskAt(triangle, 100, { x: 0, y: -20 })).toBeCloseTo(0.3);
  });

  it("donne au son un fondu d'une case au moins", () => {
    const zone = tavern().zones[0];
    zone.feather = 0;
    expect(zonePresence(zone, UNIT, { x: 1000, y: 500 })).toBeCloseTo(0.5);
    expect(zonePresence(zone, UNIT, { x: 1040, y: 500 })).toBeCloseTo(0.1);
  });
});

describe("ce qu'on entend selon l'endroit", () => {
  it("entend la taverne dedans, la forêt dehors, et un mélange au bord", () => {
    const inside = heardAt(hearer(), { x: 500, y: 500 });
    expect(inside.ambiences.get("auberge")).toBe(1);
    expect(inside.ambiences.get("foret")).toBe(0);
    const outside = heardAt(hearer(), { x: 3000, y: 500 });
    expect(outside.ambiences.get("auberge")).toBe(0);
    expect(outside.ambiences.get("foret")).toBe(1);
    // Au bord, la taverne déborde déjà à plein ; la forêt n'est effacée qu'à moitié.
    const edge = heardAt(hearer(), { x: 1000, y: 500 });
    expect(edge.ambiences.get("auberge")).toBeGreaterThan(0.9);
    expect(edge.ambiences.get("foret")).toBeCloseTo(0.5);
    const quiet = heardAt(hearer({ ambiences: [forest(), { ...inn(), spill: 0 }] }), { x: 1000, y: 500 });
    expect(quiet.ambiences.get("auberge")).toBeCloseTo(0.5);
  });

  it("laisse la scène jouer quand la zone ne la couvre pas", () => {
    const heard = heardAt(hearer({ ambiences: [forest(), inn(false)] }), { x: 500, y: 500 });
    expect(heard.ambiences.get("foret")).toBe(1);
    expect(heard.ambiences.get("auberge")).toBe(1);
  });

  it("garde les zones muettes sans abonnement", () => {
    const heard = heardAt(hearer({ premium: false }), { x: 500, y: 500 });
    expect(heard.ambiences.get("auberge")).toBe(0);
    expect(heard.ambiences.get("foret")).toBe(1);
    expect(usesZones(hearer({ premium: false }))).toBe(false);
    expect(usesZones(hearer())).toBe(true);
  });

  it("fait entendre la météo d'une zone seulement dedans, et atténue celle de la scène", () => {
    const rain = { ...defaultEffect("rain"), intensity: 1 };
    const courtyard = { ...defaultEffect("wind", "taverne"), intensity: 0.5, options: { lightning: 0.4 } };
    const inside = heardAt(hearer({ weather: [rain, courtyard] }), { x: 500, y: 500 });
    expect(inside.weather.rain.intensity).toBe(1);
    expect(inside.weather.rain.presence).toBeCloseTo(COVERED_WEATHER);
    expect(inside.weather.wind).toEqual({ intensity: 0.5, presence: 1 });
    expect(inside.lightning).toBe(0.4);
    const outside = heardAt(hearer({ weather: [rain, courtyard] }), { x: 3000, y: 500 });
    expect(outside.weather.rain.presence).toBe(1);
    expect(outside.weather.wind.presence).toBe(0);
    const locked = heardAt(hearer({ weather: [rain, courtyard], premium: false }), { x: 500, y: 500 });
    expect(locked.weather.wind).toBeUndefined();
    expect(locked.lightning).toBe(0);
  });

  it("garde l'effet le plus audible quand une météo est à la fois dans la scène et dans la zone", () => {
    const light = { ...defaultEffect("rain"), intensity: 0.2 };
    const heavy = { ...defaultEffect("rain", "taverne"), intensity: 1 };
    expect(heardAt(hearer({ ambiences: [], weather: [light, heavy] }), { x: 500, y: 500 }).weather.rain).toEqual({ intensity: 1, presence: 1 });
    expect(heardAt(hearer({ ambiences: [], weather: [light, heavy] }), { x: 3000, y: 500 }).weather.rain).toEqual({ intensity: 0.2, presence: 1 });
  });
});

describe("ambiances de zone dans l'état du son", () => {
  it("lit la zone et le choix d'effacer la scène, avec leurs valeurs de départ", () => {
    const read = parseSound({ ambiences: [{ set: "foret" }, { set: "taverne", zone: "taverne", cover: false }] });
    expect(read.ambiences[0]).toMatchObject({ zone: SCENE_ZONE, cover: true });
    expect(read.ambiences[1]).toMatchObject({ zone: "taverne", cover: false });
  });
});

describe("ce qui déborde d'une zone", () => {
  const wall = (ax: number, ay: number, bx: number, by: number) => ({ ax, ay, bx, by, oneSided: false });
  /** Mur le long du bord droit de la taverne (x = 1000), avec ou sans porte entre y = 450 et 550. */
  const closed = [wall(1000, -500, 1000, 1500)];
  const door = [wall(1000, -500, 1000, 450), wall(1000, 550, 1000, 1500)];

  it("s'entend dehors, de moins en moins, et plus du tout au-delà", () => {
    const near = heardAt(hearer(), { x: 1150, y: 500 }).ambiences.get("auberge")!;
    const far = heardAt(hearer(), { x: 1350, y: 500 }).ambiences.get("auberge")!;
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
    expect(heardAt(hearer(), { x: 1500, y: 500 }).ambiences.get("auberge")).toBe(0);
    // Ce qui déborde n'efface pas la scène.
    expect(heardAt(hearer(), { x: 1150, y: 500 }).ambiences.get("foret")).toBe(1);
  });

  it("s'assourdit derrière un mur, et passe par une porte ouverte", () => {
    const at = { x: 1150, y: 400 };
    const open = heardAt(hearer(), at).ambiences.get("auberge")!;
    const behind = heardAt(hearer({ walls: closed }), at).ambiences.get("auberge")!;
    const throughDoor = heardAt(hearer({ walls: door }), at);
    expect(behind).toBeLessThan(open * 0.5);
    expect(throughDoor.ambiences.get("auberge")!).toBeGreaterThan(behind);
    expect(throughDoor.traces.get("auberge")!.kind).not.toBe("wall");
  });

  it("ne déborde pas à 0 case", () => {
    const quiet = { ...inn(), spill: 0 };
    expect(heardAt(hearer({ ambiences: [forest(), quiet] }), { x: 1150, y: 500 }).ambiences.get("auberge")).toBe(0);
  });
});
