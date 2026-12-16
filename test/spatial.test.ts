import { describe, expect, it } from "vitest";
import { hearing, wallsBetween } from "../src/sound/spatial";
import { parseSound } from "../src/sound/state";

const at = (x: number, y = 0) => ({ x, y });
const wall = (x: number) => ({ ax: x, ay: -100, bx: x, by: 100, oneSided: true });

describe("son dans l'espace", () => {
  it("s'entend à plein tout près, puis de moins en moins, et plus du tout hors de portée", () => {
    const near = hearing(at(0), at(10), 1000, []), mid = hearing(at(0), at(500), 1000, []), far = hearing(at(0), at(1000), 1000, []);
    expect(near.gain).toBe(1);
    expect(mid.gain).toBeLessThan(near.gain);
    expect(mid.gain).toBeGreaterThan(0);
    expect(mid.lowpass).toBeLessThan(near.lowpass);
    expect(far.gain).toBe(0);
  });

  it("vient du côté de la source, et de partout quand on est dessus", () => {
    expect(hearing(at(0), at(400), 1000, []).pan).toBeGreaterThan(0.3);
    expect(hearing(at(0), at(-400), 1000, []).pan).toBeLessThan(-0.3);
    expect(Math.abs(hearing(at(0), at(5), 1000, []).pan)).toBeLessThan(0.05);
  });

  it("s'assourdit derrière chaque mur, des deux côtés", () => {
    const open = hearing(at(0), at(300), 1000, []);
    const one = hearing(at(0), at(300), 1000, [wall(150)]);
    const back = hearing(at(300), at(0), 1000, [wall(150)]);
    const two = hearing(at(0), at(300), 1000, [wall(100), wall(200)]);
    expect(one.gain).toBeCloseTo(open.gain * 0.4);
    expect(back.gain).toBeCloseTo(one.gain);
    expect(one.lowpass).toBeLessThan(open.lowpass);
    expect(two.gain).toBeLessThan(one.gain);
    expect(wallsBetween(at(0), at(100), [wall(150)])).toBe(0);
  });

  it("garde les sources valides de la scène, bornées", () => {
    const state = parseSound({ sources: [{ id: "a", item: "i", sound: "feu", radius: 99, volume: -1 }, { item: "j", sound: "inconnu" }, { sound: "feu" }] });
    expect(state.sources).toEqual([{ id: "a", item: "i", sound: "feu", enabled: true, radius: 40, volume: 0 }]);
  });
});
