import { describe, expect, it } from "vitest";
import { compact, jsonBytes, shortId } from "../src/compact";
import { addFluid, addRock, addShape, addStroke, emptyFluids, fluidStroke, newFluid, parseFluids } from "../src/fluids";
import { BUILTIN_PRESETS, applyPreset } from "../src/presets";
import { defaultEffect, defaultLook, defaultState, newLamp, parseState } from "../src/state";
import { brushShape, emptyZones, newZone, parseZones } from "../src/zones";

/** Trait à main levée, un point tous les 8 px. */
const wobbly = (x0: number, y0: number, length: number, angle: number) =>
  Array.from({ length: Math.round(length / 8) }, (_, i) => ({
    x: x0 + Math.cos(angle) * i * 8 + Math.sin(i * 0.7) * 30,
    y: y0 + Math.sin(angle) * i * 8 + Math.cos(i * 0.5) * 30,
  }));

/** Une scène bien remplie : météo, ambiances par zone, lumières réglées. */
function busyState() {
  const state = defaultState();
  for (const kind of ["rain", "fog", "wind", "leaves"] as const) state.weather.push(defaultEffect(kind));
  state.weather[0] = { ...state.weather[0], intensity: 0.8, color: "#aabbcc", options: { ...state.weather[0].options, lightning: 0.4 } };
  state.looks[0].time.enabled = true;
  state.looks[0].filters[3] = { kind: "vignette", enabled: true, amount: 0.7 };
  for (const [i, preset] of BUILTIN_PRESETS.slice(0, 3).entries()) {
    state.looks.push(defaultLook(`zone${i}`));
    applyPreset(state, `zone${i}`, preset, 12);
  }
  state.lamps.push(newLamp("item-a"), { ...newLamp("item-b", "hooded"), aim: 45, walls: false, enabled: false, marker: true });
  state.rev = shortId();
  return state;
}

function busyFluids() {
  const data = emptyFluids();
  const river = newFluid("water", "Rivière");
  for (let i = 0; i < 3; i++) addStroke(river, fluidStroke(wobbly(1000 + i * 900, 2000, 500, 0.3), 120)!);
  addRock(river, { x: 1500, y: 2100, r: 80 });
  const pool = newFluid("pool", "Bassin");
  addShape(pool, { t: "c", x: 2600, y: 3200, r: 300 });
  const lava = { ...newFluid("lava", "Lave"), opacity: 0.8 };
  addStroke(lava, fluidStroke(wobbly(4000, 1000, 500, 1.2), 90)!);
  for (const fluid of [river, pool, lava]) addFluid(data, fluid);
  data.rev = shortId();
  return data;
}

function busyZones() {
  const data = emptyZones();
  const zone = newZone("Marais", []);
  zone.shapes.push(brushShape(wobbly(500, 500, 400, 0.5), 70), { t: "r", x: 0, y: 0, w: 300, h: 200 });
  data.zones.push(zone, newZone("Grotte", [zone]));
  return data;
}

describe("écriture compacte", () => {
  for (const [name, make, parse] of [
    ["état", busyState, parseState],
    ["fluides", busyFluids, parseFluids],
    ["zones", busyZones, parseZones],
  ] as const) {
    it(`relit ${name} à l'identique, en plus léger`, () => {
      const value = make();
      const small = compact(value, parse);
      expect(parse(small)).toEqual(parse(value));
      expect(jsonBytes(small)).toBeLessThan(jsonBytes(value));
      console.info(`${name} : ${jsonBytes(value)} → ${jsonBytes(small)} octets`);
    });
  }

  it("relit l'état par défaut, presque vide", () => {
    const small = compact(defaultState(), parseState);
    expect(parseState(small)).toEqual(defaultState());
    expect(jsonBytes(small)).toBeLessThan(60);
  });

  it("garde les tracés tels quels", () => {
    const data = busyFluids();
    const small = compact(data, parseFluids) as typeof data;
    expect(small.fluids[0].strokes).toEqual(data.fluids[0].strokes);
  });

  it("reste rapide sur une scène chargée", () => {
    const state = busyState();
    const start = performance.now();
    for (let i = 0; i < 10; i++) compact(state, parseState);
    expect((performance.now() - start) / 10).toBeLessThan(30);
  });

  it("donne des identifiants courts et distincts", () => {
    const ids = new Set(Array.from({ length: 1000 }, shortId));
    expect(ids.size).toBe(1000);
    expect([...ids].every((id) => /^[0-9a-z]{8}$/.test(id))).toBe(true);
  });
});
