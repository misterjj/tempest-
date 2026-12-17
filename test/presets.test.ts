import { describe, expect, it } from "vitest";
import { BUILTIN_PRESETS, applyPreset, capturePreset, matchesZone, parseCustomPresets, restoreZone, snapshotZone } from "../src/presets";
import { DICTIONARIES } from "../src/i18n";
import { SCENE_ZONE, defaultEffect, defaultLook, defaultState, parseState } from "../src/state";

const preset = (id: string) => BUILTIN_PRESETS.find((candidate) => candidate.id === id)!;

describe("ambiances", () => {
  it("ont toutes un nom dans chaque langue, et des données valides", () => {
    for (const candidate of BUILTIN_PRESETS) {
      for (const dictionary of Object.values(DICTIONARIES)) expect((dictionary as Record<string, string>)[`preset.${candidate.id}`]).toBeTruthy();
      // Relues comme un état de scène, elles ne perdent rien.
      const state = defaultState();
      applyPreset(state, SCENE_ZONE, candidate, 12);
      expect(parseState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    }
  });

  it("remplacent la météo, l'heure et les filtres de la zone, et seulement d'elle", () => {
    const state = defaultState();
    state.weather.push(defaultEffect("snow", SCENE_ZONE), defaultEffect("fog", "z1"));
    applyPreset(state, SCENE_ZONE, preset("stormNight"), 6);
    expect(state.weather.filter((effect) => effect.zone === SCENE_ZONE).map((effect) => effect.kind)).toEqual(["rain", "wind", "clouds"]);
    expect(state.weather.filter((effect) => effect.zone === "z1").map((effect) => effect.kind)).toEqual(["fog"]);
    expect(state.looks[0]).toMatchObject({ zone: SCENE_ZONE, time: { enabled: true, hour: 23 } });
    // Chaque application crée de nouveaux effets.
    const ids = state.weather.map((effect) => effect.id);
    applyPreset(state, SCENE_ZONE, preset("stormNight"), 6);
    expect(state.weather.some((effect) => effect.zone === SCENE_ZONE && ids.includes(effect.id))).toBe(false);
  });

  it("laissent une zone suivre la scène quand elles ne touchent ni à l'heure ni aux filtres", () => {
    const state = defaultState();
    state.looks.push({ ...defaultLook("z1"), time: { ...defaultLook().time, enabled: true } });
    applyPreset(state, "z1", { id: "x", weather: [defaultEffect("rain")], look: defaultLook() }, 6);
    expect(state.looks.map((look) => look.zone)).toEqual([SCENE_ZONE]);
    applyPreset(state, "z1", preset("memory"), 6);
    expect(state.looks.map((look) => look.zone)).toEqual([SCENE_ZONE, "z1"]);
  });

  it("respectent la limite d'effets par zone", () => {
    const state = defaultState();
    expect(applyPreset(state, SCENE_ZONE, preset("blizzard"), 2)).toBe(1);
    expect(state.weather).toHaveLength(2);
  });

  it("s'annulent : la zone retrouve exactement son état", () => {
    const state = defaultState();
    state.weather.push(defaultEffect("snow", "z1"));
    const before = structuredClone(state);
    const snapshot = snapshotZone(state, "z1");
    applyPreset(state, "z1", preset("forge"), 6);
    restoreZone(state, snapshot);
    expect(state).toEqual(before);
  });

  it("du MJ : capturées puis relues depuis le navigateur", () => {
    const state = defaultState();
    state.weather.push(defaultEffect("leaves", "z1"));
    const saved = capturePreset(state, "z1", "  Ma forêt  ");
    expect(saved.name).toBe("Ma forêt");
    expect(saved.weather[0].zone).toBe(SCENE_ZONE);
    expect(parseCustomPresets(JSON.stringify([saved, { id: 3 }, "x"]))).toEqual([saved]);
    expect(parseCustomPresets("pas du json")).toEqual([]);
    expect(parseCustomPresets(null)).toEqual([]);
  });
});

describe("ambiance appliquée", () => {
  it("est reconnue dans sa zone, et elle seule", () => {
    const state = defaultState();
    applyPreset(state, "z1", preset("forge"), 6);
    applyPreset(state, SCENE_ZONE, preset("stormNight"), 6);
    const inZone = matchesZone(state, "z1", 6);
    expect(BUILTIN_PRESETS.filter(inZone).map((candidate) => candidate.id)).toEqual(["forge"]);
    expect(BUILTIN_PRESETS.filter(matchesZone(state, SCENE_ZONE, 6)).map((candidate) => candidate.id)).toEqual(["stormNight"]);
  });

  it("est reconnue après un passage par la scène, et dans une zone qui suit la scène", () => {
    const state = defaultState();
    applyPreset(state, "z1", preset("toxicMist"), 6);
    applyPreset(state, "z2", { id: "pluie", weather: [defaultEffect("rain")], look: defaultLook() }, 6);
    const stored = parseState(JSON.parse(JSON.stringify(state)));
    expect(matchesZone(stored, "z1", 6)(preset("toxicMist"))).toBe(true);
    expect(matchesZone(stored, "z2", 6)({ id: "pluie", weather: [defaultEffect("rain")], look: defaultLook() })).toBe(true);
  });

  it("ne l'est plus quand le MJ change ou masque un effet, en ajoute un, change l'heure ou un filtre", () => {
    const applied = () => {
      const state = defaultState();
      applyPreset(state, SCENE_ZONE, preset("dusk"), 6);
      return state;
    };
    const moreIntense = applied();
    moreIntense.weather[0].intensity = 0.9;
    const later = applied();
    later.looks[0].time.hour = 20;
    const withEffect = applied();
    withEffect.weather.push(defaultEffect("rain"));
    const hidden = applied();
    hidden.weather[0].enabled = false;
    const filtered = applied();
    filtered.looks[0].filters[0].enabled = !filtered.looks[0].filters[0].enabled;
    for (const state of [moreIntense, later, withEffect, hidden, filtered]) expect(matchesZone(state, SCENE_ZONE, 6)(preset("dusk"))).toBe(false);
  });

  it("tient compte de la limite d'effets : l'ambiance tronquée reste reconnue", () => {
    const state = defaultState();
    applyPreset(state, SCENE_ZONE, preset("blizzard"), 2);
    expect(matchesZone(state, SCENE_ZONE, 2)(preset("blizzard"))).toBe(true);
  });

  it("n'est pas reconnue dans une zone vide", () => {
    expect(BUILTIN_PRESETS.filter(matchesZone(defaultState(), SCENE_ZONE, 6))).toEqual([]);
  });
});

describe("moods et son", () => {
  it("enregistre les ambiances sonores de la zone, et les relit", async () => {
    const { capturePreset, parseCustomPresets } = await import("../src/presets");
    const { defaultState } = await import("../src/state");
    const { newAmbience } = await import("../src/sound/state");
    const ambiences = [{ ...newAmbience("taverne"), zone: "z1", mix: 1.2 }, { ...newAmbience("foret") }];
    const preset = capturePreset(defaultState(), "z1", "Taverne", ambiences);
    expect(preset.sounds).toHaveLength(1);
    expect(preset.sounds![0]).toMatchObject({ set: "taverne", mix: 1.2 });
    expect(preset.sounds![0]).not.toHaveProperty("zone");
    const [read] = parseCustomPresets(JSON.stringify([preset]));
    expect(read.sounds).toEqual(preset.sounds);
    expect(capturePreset(defaultState(), "z2", "Vide", ambiences).sounds).toBeUndefined();
    // Un mood d'avant les sons ne touche pas au son.
    expect(parseCustomPresets(JSON.stringify([{ ...preset, sounds: undefined }]))[0].sounds).toBeUndefined();
  });

  it("donne une ambiance aux moods fournis qui en ont une", async () => {
    const { BUILTIN_PRESETS } = await import("../src/presets");
    const { setById } = await import("../src/sound/sets");
    const withSound = BUILTIN_PRESETS.filter((preset) => preset.sounds);
    expect(withSound.map((preset) => preset.id)).toContain("stormNight");
    for (const preset of withSound) for (const entry of preset.sounds!) expect(setById(entry.set)).toBeDefined();
  });
});
