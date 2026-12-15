import { compact, jsonBytes } from "../src/compact";
import { describe, expect, it } from "vitest";
import { DICTIONARIES } from "../src/i18n";
import {
  HARD_EFFECTS_PER_ZONE,
  TooManyEffectsError,
  addEffect,
  SCENE_ZONE,
  WEATHER_KINDS,
  defaultEffect,
  newLamp,
  defaultLook,
  defaultState,
  forgetZone,
  zoneIsUsed,
  lookOf,
  parseState,
} from "../src/state";

describe("état de la scène", () => {
  it("revient à l'état par défaut si rien n'est stocké, ou une autre version", () => {
    expect(parseState(undefined)).toEqual(defaultState());
    expect(parseState({ v: 99, paused: true })).toEqual(defaultState());
  });

  it("ramène les valeurs dans leurs bornes et ignore ce qui est inconnu", () => {
    const state = parseState({
      v: 1,
      weather: [
        { id: "a", kind: "rain", zone: "z1", enabled: false, direction: 720, speed: 9, intensity: 2, scale: 10, color: "#FF0000", opacity: 0.4 },
        { id: "b", kind: "laser" },
      ],
      looks: [
        { zone: "z1", time: { enabled: true, hour: 30 }, filters: [{ kind: "sepia", enabled: true, amount: 0.8 }, { kind: "inconnu" }] },
      ],
    });
    expect(state.weather).toEqual([
      {
        id: "a", kind: "rain", zone: "z1", enabled: false, direction: 359, speed: 3, intensity: 1, scale: 4, color: "#ff0000", opacity: 0.4,
        turbulence: 0.15, gusts: 0.25, variety: 0.3, patches: 0.2, options: { splashes: 0, lightning: 0, veil: 0 },
      },
    ]);
    // L'ambiance de la scène est toujours là, en premier.
    expect(state.looks.map((look) => look.zone)).toEqual([SCENE_ZONE, "z1"]);
    expect(state.looks[1].time.hour).toBe(24);
    expect(state.looks[1].filters.find((filter) => filter.kind === "sepia")).toEqual({ kind: "sepia", enabled: true, amount: 0.8 });
  });

  it("garde la forme des feuilles, et seulement pour elles", () => {
    const state = parseState({
      v: 1,
      weather: [
        { id: "a", kind: "leaves", shape: "coin" },
        { id: "b", kind: "leaves", shape: "dragon" },
        { id: "c", kind: "leaves" },
        { id: "d", kind: "rain", shape: "coin" },
      ],
    });
    expect(state.weather.map((effect) => effect.shape)).toEqual(["coin", "leaf", "leaf", undefined]);
  });

  it("ne coupe à la lecture qu'au-delà de la plus haute limite réglable", () => {
    const weather = Array.from({ length: HARD_EFFECTS_PER_ZONE + 3 }, (_, index) => defaultEffect("rain", SCENE_ZONE, `e${index}`));
    expect(parseState({ v: 1, weather }).weather).toHaveLength(HARD_EFFECTS_PER_ZONE);
  });

  it("refuse un effet de plus que la limite de la salle dans une zone", () => {
    const state = defaultState();
    addEffect(state, defaultEffect("rain"), 2);
    addEffect(state, defaultEffect("fog"), 2);
    addEffect(state, defaultEffect("snow", "z1"), 2);
    expect(() => addEffect(state, defaultEffect("sand"), 2)).toThrow(TooManyEffectsError);
  });

  it("prend les réglages de la scène pour une zone qui n'a pas les siens", () => {
    const state = defaultState();
    state.looks.push({ ...defaultLook("z1"), time: { ...defaultLook().time, hour: 22 } });
    expect(lookOf(state, "z1").time.hour).toBe(22);
    expect(lookOf(state, "z2")).toBe(state.looks[0]);
  });

  it("oublie les effets et réglages d'une zone supprimée", () => {
    const state = defaultState();
    state.weather.push(defaultEffect("rain", "z1"), defaultEffect("fog"));
    state.looks.push(defaultLook("z1"));
    forgetZone(state, "z1");
    expect(state.weather.map((effect) => effect.zone)).toEqual([SCENE_ZONE]);
    expect(state.looks.map((look) => look.zone)).toEqual([SCENE_ZONE]);
  });

  it("garde les lumières d'une zone supprimée, qui éclairent de nouveau partout", () => {
    const state = defaultState();
    state.lamps.push({ ...newLamp("i", "torch", "dedans"), zone: "z1" }, { ...newLamp("i", "torch", "ailleurs"), zone: "z2" });
    forgetZone(state, "z1");
    expect(state.lamps.map((lamp) => [lamp.id, lamp.zone])).toEqual([
      ["dedans", SCENE_ZONE],
      ["ailleurs", "z2"],
    ]);
  });

  it("se relit à l'identique une fois compacté, même avec les limites au maximum (40 zones de 12 effets)", () => {
    const state = defaultState();
    for (let z = 0; z <= 40; z++) {
      const zone = z ? crypto.randomUUID() : SCENE_ZONE;
      for (let e = 0; e < HARD_EFFECTS_PER_ZONE; e++) state.weather.push({ ...defaultEffect(WEATHER_KINDS[e % WEATHER_KINDS.length], zone), color: "#aabbcc" });
      if (z) state.looks.push(defaultLook(zone));
    }
    const small = compact(state, parseState);
    console.info(`réglages au maximum : ${jsonBytes(state)} → ${jsonBytes(small)} octets`);
    expect(parseState(small)).toEqual(parseState(state));
  });
});

describe("traductions", () => {
  it("ont les mêmes textes en français et en anglais", () => {
    expect(Object.keys(DICTIONARIES.en).sort()).toEqual(Object.keys(DICTIONARIES.fr).sort());
  });
});

describe("options des météos", () => {
  it("ne garde que les options du type, bornées", () => {
    const state = parseState({
      v: 1,
      weather: [
        { id: "a", kind: "embers", options: { crackle: 2, glow: 0.3, splashes: 1 } },
        { id: "b", kind: "sunrays" },
      ],
    });
    expect(state.weather[0].options).toEqual({ crackle: 1, glow: 0.3 });
    expect(state.weather[1].options).toEqual({ motes: 0.4 });
  });
});

describe("lumières", () => {
  it("lit prudemment les lumières, bornées", async () => {
    const { HARD_LAMPS: MAX_LAMPS, parseState, defaultState } = await import("../src/state");
    const lamps = Array.from({ length: MAX_LAMPS + 3 }, (_, i) => ({ id: `l${i}`, item: `i${i}`, radius: 99, color: "#ABCDEF", intensity: 2, flicker: -1 }));
    const state = parseState({ ...defaultState(), lamps: [{ id: "p", item: "", x: 120.5, y: "?" }, ...lamps, { id: "x" }] });
    expect(state.lamps).toHaveLength(MAX_LAMPS);
    expect(state.lamps[0]).toMatchObject({ id: "p", item: "", x: 120.5, y: 0 });
    expect(state.lamps[1]).toEqual({ id: "l0", item: "i0", x: 0, y: 0, radius: 40, bright: 20, color: "#abcdef", intensity: 1, animation: "flicker", flicker: 0, speed: 1, day: false, shape: "circle", spread: 60, aim: 0, zone: "scene", walls: true, enabled: true });
  });

  it("arrête aux murs les lumières d'avant, et garde celles qu'on en a libérées", async () => {
    const { parseState, defaultState } = await import("../src/state");
    const wallsOf = (walls: unknown) => parseState({ ...defaultState(), lamps: [{ id: "l", item: "i", walls }] }).lamps[0].walls;
    expect(wallsOf(undefined)).toBe(true);
    expect(wallsOf(true)).toBe(true);
    expect(wallsOf(false)).toBe(false);
    expect(wallsOf("non")).toBe(true);
  });

  it("allume les lumières d'avant, et garde éteintes celles qu'on a éteintes", async () => {
    const { parseState, defaultState } = await import("../src/state");
    const enabledOf = (enabled: unknown) => parseState({ ...defaultState(), lamps: [{ id: "l", item: "i", enabled }] }).lamps[0].enabled;
    expect(enabledOf(undefined)).toBe(true);
    expect(enabledOf(false)).toBe(false);
    expect(enabledOf("non")).toBe(true);
  });

  it("garde la zone d'une lumière, toute la scène sinon", async () => {
    const { parseState, defaultState } = await import("../src/state");
    const zoneOf = (zone: unknown) => parseState({ ...defaultState(), lamps: [{ id: "l", item: "i", zone }] }).lamps[0].zone;
    expect(zoneOf("taverne")).toBe("taverne");
    expect(zoneOf(undefined)).toBe("scene");
    expect(zoneOf(42)).toBe("scene");
    expect(zoneOf("")).toBe("scene");
  });

  it("garde le rayon vif sous la portée, l'animation connue et la lumière de jour", async () => {
    const { parseState, defaultState } = await import("../src/state");
    const raw = { id: "l", item: "i", radius: 6, bright: 9, animation: "breathe", speed: 9, day: true };
    expect(parseState({ ...defaultState(), lamps: [raw] }).lamps[0]).toMatchObject({ radius: 6, bright: 6, animation: "breathe", speed: 3, day: true });
    const odd = { ...raw, bright: -1, animation: "danse", day: "oui" };
    expect(parseState({ ...defaultState(), lamps: [odd] }).lamps[0]).toMatchObject({ bright: 0, animation: "flicker", day: false });
    const cone = { ...raw, shape: "cone", spread: 500, aim: -200 };
    expect(parseState({ ...defaultState(), lamps: [cone] }).lamps[0]).toMatchObject({ shape: "cone", spread: 180, aim: -180 });
    expect(parseState({ ...defaultState(), lamps: [{ ...raw, shape: "étoile" }] }).lamps[0].shape).toBe("circle");
  });
});

describe("heure qui avance", () => {
  it("avance au rythme choisi, et se fige avant un changement", async () => {
    const { hourNow, settleHour, defaultLook } = await import("../src/state");
    const time = { ...defaultLook().time, hour: 23, pace: 10, since: 1_000_000 };
    // 30 minutes réelles à 10 min/h : 3 heures de jeu, et minuit est passé.
    expect(hourNow(time, 1_000_000 + 30 * 60000)).toBeCloseTo(2);
    settleHour(time, 1_000_000 + 30 * 60000);
    expect(time.hour).toBeCloseTo(2);
    expect(hourNow({ ...time, pace: 0 }, 9e9)).toBeCloseTo(2);
  });
});

describe("zone visée", () => {
  it("dit si un effet ou un réglage vise la zone", () => {
    const state = defaultState();
    expect(zoneIsUsed(state, "z1")).toBe(false);
    state.weather.push(defaultEffect("rain", "z1"));
    expect(zoneIsUsed(state, "z1")).toBe(true);
    expect(zoneIsUsed({ ...defaultState(), looks: [defaultLook(), defaultLook("z2")] }, "z2")).toBe(true);
  });

  it("dit si une lumière reste dans la zone", () => {
    expect(zoneIsUsed({ ...defaultState(), lamps: [{ ...newLamp("i"), zone: "z3" }] }, "z3")).toBe(true);
  });
});

describe("révision des écritures", () => {
  it("garde la révision de l'état et des fluides, bornée", async () => {
    const { parseFluids, emptyFluids } = await import("../src/fluids");
    expect(parseState({ ...defaultState(), rev: "abc" }).rev).toBe("abc");
    expect(parseState({ ...defaultState(), rev: 3 }).rev).toBe("");
    expect(parseFluids({ ...emptyFluids(), rev: "x".repeat(99) }).rev).toHaveLength(64);
  });
});

describe("préréglages de lumière", () => {
  it("propose des préréglages pour chaque forme, la torche d'abord autour", async () => {
    const { LAMP_SHAPES, presetsOfShape } = await import("../src/state");
    for (const shape of LAMP_SHAPES) expect(presetsOfShape(shape).length).toBeGreaterThan(0);
    expect(presetsOfShape("circle")[0]).toBe("torch");
    expect(presetsOfShape("circle")).toEqual(expect.arrayContaining(["window", "glow", "embers"]));
  });

  it("donne une fenêtre à une lumière ajoutée à une forme dessinée, une torche ailleurs", async () => {
    const { firstPresetFor } = await import("../src/state");
    expect(firstPresetFor({ type: "SHAPE" })).toBe("window");
    expect(firstPresetFor({ type: "IMAGE" })).toBe("torch");
    expect(firstPresetFor({ type: "CURVE" })).toBe("torch");
  });
});
